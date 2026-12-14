// Meal planning API: profile and rules, weigh-ins, targets, ingredients and
// recipes. Plans, grocery lists, batches and the meal log come in later routes.
import { Hono, type Context } from "hono";
import { z } from "zod";
import { MEAL_SLOTS, mealRules } from "@life-optimizer/shared/meals";
import { isoDate } from "@life-optimizer/shared/life";
import { localToday } from "../lib/life/store";
import { extractReceipt } from "../lib/ai";
import { apifyConfig } from "../lib/meals/ah";
import { mealBrief, scheduleGroceryRun, weeklyReview } from "../lib/meals/review";
import { load, type Data } from "../lib/data";
import { addStock, locationFor, pantryStatus } from "../lib/meals/pantry";
import { deleteReceipt, getReceipt, listReceipts, saveReceipt } from "../lib/meals/receipts";
import { imageType, isPdf } from "./statements";
import { dayStatus, deleteLog, draftSessions, getSession, listBatches, listSessions, logMeal, recordBatch, saveSessions } from "../lib/meals/cooking";
import { getPlan } from "../lib/meals/plans";
import { groceryDecorator } from "../lib/meals/grocery";
import { plannedIngredients, refreshIngredients, refreshState, searchLive, searchProducts } from "../lib/meals/products";
import { targetFor } from "../lib/meals/nutrition";
import { confirmPlan, listForWeek, planView, setSlot, toWeekStart } from "../lib/meals/plans";
import { addBodyMetric, bodyMetrics, getProfile, getRecipe, latestWeight, listTargets, searchIngredients, searchRecipes, setTarget, setupGaps, updateProfile, updateRecipe } from "../lib/meals/store";

type Env = { Bindings: Cloudflare.Env };
export const meals = new Hono<Env>();

async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S> | Response> {
	const raw = await c.req.json().catch(() => null);
	const r = schema.safeParse(raw);
	if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
	return r.data;
}

const list = z.array(z.string().trim().min(1).max(80)).max(40);
const profilePatch = z
	.object({
		height_cm: z.number().min(100).max(250).nullable(),
		birth_year: z.number().int().min(1920).max(2015).nullable(),
		sex: z.enum(["male", "female"]).nullable(),
		activity: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).nullable(),
		diet: list,
		allergies: list,
		dislikes: list,
		grocery_budget_week: z.number().min(0).max(1000).nullable(),
		rules: mealRules.partial(),
	})
	.partial();

meals.get("/meals/profile", async (c) => {
	const db = c.env.DB;
	const today = await localToday(db);
	const [profile, weight, targets] = await Promise.all([getProfile(db), latestWeight(db), listTargets(db)]);
	return c.json({
		today,
		profile,
		weight,
		targets: { today: targetFor(today, targets), training: targets.some((t) => t.day_type === "training") ? targetFor(today, targets, "training") : null, all: targets },
		setup_missing: setupGaps(profile, weight?.weight_kg ?? null),
	});
});

meals.patch("/meals/profile", async (c) => {
	const b = await body(c, profilePatch);
	if (b instanceof Response) return b;
	return c.json(await updateProfile(c.env.DB, b));
});

meals.get("/meals/weights", async (c) => c.json(await bodyMetrics(c.env.DB, c.req.query("from"))));

meals.post("/meals/weights", async (c) => {
	const b = await body(c, z.object({ date: isoDate.optional(), weight_kg: z.number().min(30).max(250), body_fat_pct: z.number().min(3).max(60).nullish(), waist_cm: z.number().min(40).max(200).nullish(), note: z.string().max(200).nullish() }));
	if (b instanceof Response) return b;
	const id = await addBodyMetric(c.env.DB, { date: b.date ?? (await localToday(c.env.DB)), weight_kg: b.weight_kg, body_fat_pct: b.body_fat_pct ?? null, waist_cm: b.waist_cm ?? null, note: b.note ?? null, source: "user" });
	return c.json({ id }, 201);
});

meals.delete("/meals/weights/:id", async (c) => {
	await c.env.DB.prepare("DELETE FROM body_metrics WHERE id = ?").bind(Number(c.req.param("id"))).run();
	return c.json({ ok: true });
});

meals.post("/meals/targets", async (c) => {
	const b = await body(
		c,
		z.object({
			valid_from: isoDate.optional(),
			day_type: z.enum(["default", "training"]).default("default"),
			kcal: z.number().min(1000).max(6000),
			protein_g: z.number().min(20).max(400),
			carbs_g: z.number().min(0).max(900),
			fat_g: z.number().min(10).max(300),
			fiber_g: z.number().min(0).max(100).nullish(),
			reasoning: z.string().max(400).nullish(),
		}),
	);
	if (b instanceof Response) return b;
	const { id } = await setTarget(c.env.DB, { ...b, valid_from: b.valid_from ?? (await localToday(c.env.DB)), fiber_g: b.fiber_g ?? null, reasoning: b.reasoning ?? null, source: "user" });
	return c.json({ id }, 201);
});

meals.get("/ingredients", async (c) => {
	const q = c.req.query("q") ?? "";
	return c.json(q.trim().length < 2 ? [] : await searchIngredients(c.env.DB, q, Math.min(Number(c.req.query("limit") ?? 20) || 20, 50)));
});

meals.get("/recipes", async (c) => {
	const mt = c.req.query("meal_type");
	const max = Number(c.req.query("max_minutes"));
	return c.json(
		await searchRecipes(c.env.DB, {
			query: c.req.query("q") || undefined,
			meal_type: mt && (MEAL_SLOTS as readonly string[]).includes(mt) ? mt : undefined,
			max_minutes: Number.isFinite(max) && max > 0 ? max : undefined,
			include_archived: c.req.query("archived") === "1",
			limit: 200,
		}),
	);
});

meals.get("/recipes/:id", async (c) => {
	const r = await getRecipe(c.env.DB, c.req.param("id"));
	return r ? c.json(r) : c.json({ error: "Not found." }, 404);
});

meals.patch("/recipes/:id", async (c) => {
	const b = await body(c, z.object({ rating: z.number().int().min(1).max(5).nullable(), notes: z.string().max(500).nullable(), archived: z.boolean(), title: z.string().trim().min(1).max(120) }).partial());
	if (b instanceof Response) return b;
	const ok = await updateRecipe(c.env.DB, c.req.param("id"), b);
	return ok ? c.json(await getRecipe(c.env.DB, c.req.param("id"))) : c.json({ error: "Not found." }, 404);
});

// --- Weekly plans and grocery lists --------------------------------------------

const weekOf = async (c: Context<Env>) => {
	const w = c.req.query("week");
	return toWeekStart(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : await localToday(c.env.DB));
};

meals.get("/meal-plans", async (c) => c.json(await planView(c.env.DB, await weekOf(c))));

meals.put("/meal-plans/slots", async (c) => {
	const b = await body(
		c,
		z.object({
			date: isoDate,
			slot: z.enum(MEAL_SLOTS),
			kind: z.enum(["recipe", "out", "free"]),
			recipe_id: z.string().nullish(),
			portions: z.number().positive().max(4).default(1),
			location: z.enum(["home", "office"]).default("home"),
			kcal_est: z.number().min(0).max(4000).nullish(),
			note: z.string().max(200).nullish(),
		}),
	);
	if (b instanceof Response) return b;
	if (b.kind === "recipe" && !(b.recipe_id && (await getRecipe(c.env.DB, b.recipe_id)))) return c.json({ error: "Pick a recipe." }, 400);
	await setSlot(c.env.DB, toWeekStart(b.date), b);
	return c.json(await planView(c.env.DB, toWeekStart(b.date)));
});

meals.post("/meal-plans/confirm", async (c) => {
	const ws = await weekOf(c);
	const r = await confirmPlan(c.env.DB, ws, await groceryDecorator(c.env.DB, apifyConfig(c.env)));
	if (!r) return c.json({ error: "No plan for that week." }, 404);
	const run = await scheduleGroceryRun(c.env.DB, ws, await localToday(c.env.DB));
	return c.json({ ...r, grocery_run: run.date });
});

meals.get("/grocery-lists", async (c) => c.json(await listForWeek(c.env.DB, await weekOf(c))));

meals.patch("/grocery-items/:id", async (c) => {
	const b = await body(c, z.object({ checked: z.boolean() }));
	if (b instanceof Response) return b;
	const r = await c.env.DB.prepare("UPDATE grocery_items SET checked = ? WHERE id = ?").bind(b.checked ? 1 : 0, c.req.param("id")).run();
	return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

// --- Store products (rules.grocery_store) ------------------------------------

const groceryStore = async (db: D1Database) => (await getProfile(db)).rules.grocery_store;

meals.get("/products", async (c) => {
	const q = c.req.query("q") ?? "";
	const store = await groceryStore(c.env.DB);
	const [products, state] = await Promise.all([searchProducts(c.env.DB, q, 25, store), refreshState(c.env.DB)]);
	return c.json({ store, products, last_refresh: state, live: !!apifyConfig(c.env) });
});

/** Live store search through Apify; results are stored in the catalogue. */
meals.post("/products/search", async (c) => {
	const cfg = apifyConfig(c.env);
	if (!cfg) return c.json({ error: "Set the APIFY_TOKEN secret first." }, 400);
	const b = await body(c, z.object({ q: z.string().min(2).max(80) }));
	if (b instanceof Response) return b;
	return c.json({ products: await searchLive(c.env.DB, cfg, b.q, 10, await groceryStore(c.env.DB)) });
});

/** Look up store products now for the planned meals' ingredients that have none from the last week. */
meals.post("/products/refresh", async (c) => {
	const cfg = apifyConfig(c.env);
	if (!cfg) return c.json({ error: "Set the APIFY_TOKEN secret first." }, 400);
	return c.json(await refreshIngredients(c.env.DB, cfg, await plannedIngredients(c.env.DB, await localToday(c.env.DB)), { supermarket: await groceryStore(c.env.DB) }));
});

// --- Cooking and the meal log ----------------------------------------------

const dateParam = async (c: Context<Env>) => {
	const d = c.req.query("date");
	return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : await localToday(c.env.DB);
};

meals.get("/meals/day", async (c) => {
	const d = await dateParam(c);
	const [day, brief] = await Promise.all([dayStatus(c.env.DB, d), mealBrief(c.env.DB, d)]);
	return c.json({ ...day, brief });
});

/** The week's review: eating vs targets, eating out, groceries vs budget, waste. */
meals.get("/meals/review", async (c) => {
	let p: Promise<Data> | null = null;
	return c.json(await weeklyReview(c.env.DB, await weekOf(c), await localToday(c.env.DB), () => (p ??= load(c.env.DB))));
});

/** One-tap log: a planned meal eaten or skipped (or an off-plan one with macros). */
meals.post("/meal-logs", async (c) => {
	const b = await body(
		c,
		z.object({
			date: isoDate,
			slot: z.enum(MEAL_SLOTS),
			status: z.enum(["eaten", "skipped"]).default("eaten"),
			portions: z.number().min(0.25).max(5).optional(),
			description: z.string().max(200).nullish(),
			kcal: z.number().min(0).max(5000).nullish(),
		}),
	);
	if (b instanceof Response) return b;
	const r = await logMeal(c.env.DB, { ...b, macros: b.kcal != null ? { kcal: b.kcal } : null, accuracy: b.kcal != null ? "user" : undefined });
	if ("error" in r) return c.json({ error: r.error }, 400);
	return c.json(await dayStatus(c.env.DB, b.date));
});

meals.delete("/meal-logs/:id", async (c) => {
	const l = await c.env.DB.prepare("SELECT date FROM meal_logs WHERE id = ?").bind(c.req.param("id")).first<{ date: string }>();
	if (!l || !(await deleteLog(c.env.DB, c.req.param("id")))) return c.json({ error: "Not found." }, 404);
	return c.json(await dayStatus(c.env.DB, l.date));
});

meals.get("/cook-sessions", async (c) => {
	const found = await getPlan(c.env.DB, await weekOf(c));
	return c.json(found ? await listSessions(c.env.DB, found.plan.id) : []);
});

/** A session with its recipes, for cooking mode. */
meals.get("/cook-sessions/:id", async (c) => {
	const s = await getSession(c.env.DB, c.req.param("id"));
	if (!s) return c.json({ error: "Not found." }, 404);
	const recipes = (await Promise.all(s.items.map((i) => getRecipe(c.env.DB, i.recipe_id)))).filter(Boolean);
	return c.json({ ...s, recipes });
});

/** Schedule (or reschedule) the week's cook sessions with the default rules. */
meals.post("/cook-sessions", async (c) => {
	const ws = await weekOf(c);
	const d = await draftSessions(c.env.DB, ws);
	if (!d) return c.json({ error: "No plan for that week." }, 404);
	return c.json((await saveSessions(c.env.DB, d.planId, d.drafts)).sessions);
});

meals.get("/batches", async (c) => c.json(await listBatches(c.env.DB, { inStock: c.req.query("all") !== "1" })));

meals.post("/batches", async (c) => {
	const b = await body(
		c,
		z.object({ recipe_id: z.string().min(1), cooked_on: isoDate, portions: z.number().int().min(1).max(30).optional(), freeze: z.number().int().min(0).max(30).optional(), cooked_grams: z.number().min(50).max(20000).nullish() }),
	);
	if (b instanceof Response) return b;
	const r = await recordBatch(c.env.DB, b);
	return "error" in r ? c.json({ error: r.error }, 400) : c.json(r);
});

// --- Pantry and receipts ----------------------------------------------------

meals.get("/pantry", async (c) => {
	const today = await localToday(c.env.DB);
	return c.json({ today, ...(await pantryStatus(c.env.DB, today, (await getProfile(c.env.DB)).rules)) });
});

meals.post("/pantry", async (c) => {
	const b = await body(
		c,
		z.object({ ingredient_id: z.string().min(1), quantity: z.number().min(0.01).max(100000), unit: z.enum(["g", "ml", "piece"]).optional(), location: z.enum(["pantry", "fridge", "freezer"]).optional(), use_by: isoDate.nullish() }),
	);
	if (b instanceof Response) return b;
	const ing = await c.env.DB.prepare("SELECT id, name, unit, food_group FROM ingredients WHERE id = ?").bind(b.ingredient_id).first<{ id: string; name: string; unit: "g" | "ml" | "piece"; food_group: string | null }>();
	if (!ing) return c.json({ error: "No such ingredient." }, 400);
	const [id] = await addStock(c.env.DB, [{ ingredient_id: ing.id, name: ing.name, quantity: b.quantity, unit: b.unit ?? ing.unit, location: b.location ?? locationFor(`${ing.food_group ?? ""} ${ing.name}`), use_by: b.use_by ?? null, source: "user" }]);
	return c.json({ id });
});

meals.patch("/pantry/:id", async (c) => {
	const b = await body(c, z.object({ quantity: z.number().min(0).max(100000).optional(), location: z.enum(["pantry", "fridge", "freezer"]).optional(), use_by: isoDate.nullish() }));
	if (b instanceof Response) return b;
	const id = c.req.param("id");
	if (b.quantity === 0) {
		const r = await c.env.DB.prepare("DELETE FROM pantry_items WHERE id = ?").bind(id).run();
		return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
	}
	const set: string[] = [];
	const binds: unknown[] = [];
	for (const [k, v] of Object.entries(b)) {
		if (v === undefined) continue;
		set.push(`${k} = ?`);
		binds.push(v);
	}
	if (!set.length) return c.json({ ok: true });
	const r = await c.env.DB.prepare(`UPDATE pantry_items SET ${set.join(", ")}, updated_at = ? WHERE id = ?`).bind(...binds, new Date().toISOString(), id).run();
	return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

meals.delete("/pantry/:id", async (c) => {
	const r = await c.env.DB.prepare("DELETE FROM pantry_items WHERE id = ?").bind(c.req.param("id")).run();
	return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

meals.get("/receipts", async (c) => c.json(await listReceipts(c.env.DB, 30)));

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

/** Upload a receipt (photo as JPEG/PNG, or the AH app's PDF): read it, stock the pantry, tick the list, link the payment. */
meals.post("/receipts", async (c) => {
	const form = await c.req.formData().catch(() => null);
	const file = form?.get("file");
	if (!(file instanceof File) || !file.size) return c.json({ error: "Attach the receipt photo or PDF as 'file'." }, 400);
	if (file.size > MAX_RECEIPT_BYTES) return c.json({ error: "The file is too large (max 10 MB)." }, 413);
	const bytes = await file.arrayBuffer();
	const img = imageType(new Uint8Array(bytes, 0, Math.min(8, bytes.byteLength)));
	const pdf = !img && isPdf(bytes);
	if (!img && !pdf) return c.json({ error: "Upload a JPEG or PNG photo, or a PDF." }, 415);
	const id = crypto.randomUUID();
	const key = `receipts/${id}.${img === "image/png" ? "png" : img ? "jpg" : "pdf"}`;
	await c.env.STATEMENTS.put(key, bytes, { httpMetadata: { contentType: img ?? "application/pdf" } });
	const ctx = { ai: c.env.AI, db: c.env.DB };
	try {
		let input: Parameters<typeof extractReceipt>[1];
		if (img) input = { image: bytes, mime: img };
		else {
			const md = await c.env.AI.toMarkdown({ name: file.name || "receipt.pdf", blob: new Blob([bytes], { type: "application/pdf" }) });
			if (md.format === "error" || md.data.replace(/\s+/g, "").length < 40) return c.json({ error: "This PDF has no readable text; upload a photo of the receipt instead." }, 422);
			input = { text: md.data };
		}
		const x = await extractReceipt(ctx, input).catch(() => extractReceipt(ctx, input, 2));
		if (!x.lines.length) return c.json({ error: "No products found on this receipt." }, 422);
		return c.json(await saveReceipt(c.env.DB, x, { today: await localToday(c.env.DB), r2_key: key }));
	} catch (e) {
		await c.env.STATEMENTS.delete(key);
		console.error("receipt", e);
		return c.json({ error: `Couldn't read the receipt: ${(e as Error).message}` }, 502);
	}
});

meals.get("/receipts/:id", async (c) => {
	const r = await getReceipt(c.env.DB, c.req.param("id"));
	return r ? c.json(r) : c.json({ error: "Not found." }, 404);
});

meals.delete("/receipts/:id", async (c) => {
	const r = await getReceipt(c.env.DB, c.req.param("id"));
	if (!r || !(await deleteReceipt(c.env.DB, r.id))) return c.json({ error: "Not found." }, 404);
	if (r.r2_key) await c.env.STATEMENTS.delete(r.r2_key);
	return c.json({ ok: true });
});
