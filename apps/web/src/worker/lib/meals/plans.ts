// Weekly plans in D1: the plan and its slots, the view the chat and the Plan
// page read (totals vs targets, rule checks, calendar hints), and the grocery
// list a confirmed plan produces.
import type { GroceryItem, GroceryList, Macros, MealPlan, MealSlot, MealSlotRow, PlanView } from "@life-optimizer/shared/meals";

export type { GroceryItem, GroceryList, MealPlan, MealSlotRow, PlanView };
import { addDays, weekStart as mondayOf } from "../life/dates";
import { listOccurrences } from "../life/events";
import { getSettings, newId } from "../life/store";
import { toGrams } from "./macros";
import { targetFor } from "./nutrition";
import { SLOT_ORDER, calendarHints, checkPlan, dayWarnings, groceryNeeds, officeDays, plannedTotals, weekDates, type PlanRecipe, type PlanSlot } from "./planner";
import { getProfile, listTargets, loadRecipes, selectRows, type RecipeRow } from "./store";

const now = () => new Date().toISOString();

export const toWeekStart = (date: string) => mondayOf(date);

export async function getPlan(db: D1Database, weekStart: string): Promise<{ plan: MealPlan; slots: MealSlotRow[] } | null> {
	const plan = await db.prepare("SELECT * FROM meal_plans WHERE week_start = ?").bind(weekStart).first<MealPlan>();
	if (!plan) return null;
	const { results } = await db.prepare("SELECT * FROM meal_slots WHERE plan_id = ?").bind(plan.id).all<MealSlotRow>();
	return { plan, slots: sortSlots(results) };
}

export const sortSlots = <T extends { date: string; slot: MealSlot; sort_order?: number }>(s: T[]) =>
	[...s].sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot] || (a.sort_order ?? 0) - (b.sort_order ?? 0));

/** Recipes in planner form (per-portion macros, ingredient grams and units). */
export async function planRecipes(db: D1Database, ids: string[]): Promise<Map<string, PlanRecipe>> {
	const rows = (await selectRows(db, "recipes", "id", [...new Set(ids)])) as unknown as RecipeRow[];
	const recipes = await loadRecipes(db, rows);
	const ingIds = recipes.flatMap((r) => r.ingredients.map((i) => i.ingredient_id));
	const ings = new Map(((await selectRows(db, "ingredients", "id", [...new Set(ingIds)])) as { id: string; unit: "g" | "ml" | "piece"; grams_per_unit: number | null; food_group: string | null }[]).map((i) => [i.id, i]));
	return new Map(
		recipes.map((r) => [
			r.id,
			{
				id: r.id,
				title: r.title,
				servings: r.servings,
				total_minutes: r.total_minutes,
				lunchbox_friendly: r.lunchbox_friendly,
				freezer_friendly: r.freezer_friendly,
				fridge_days: r.fridge_days,
				per_portion: r.macros.per_portion,
				ingredient_names: r.ingredients.map((i) => i.name),
				ingredients: r.ingredients.map((i) => {
					const ing = ings.get(i.ingredient_id);
					return { ingredient_id: i.ingredient_id, name: i.name, grams: i.grams, optional: i.optional, unit: ing?.unit ?? "g", grams_per_unit: ing?.grams_per_unit ?? null, food_group: ing?.food_group ?? null };
				}),
			} satisfies PlanRecipe,
		]),
	);
}

/** Batches' per-portion macros, for slots that eat from a cooked batch. */
async function batchMacros(db: D1Database, ids: string[]): Promise<Map<string, Macros>> {
	const rows = (await selectRows(db, "batches", "id", [...new Set(ids)])) as { id: string; kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null; fiber_g: number | null }[];
	return new Map(rows.map((b) => [b.id, { kcal: b.kcal ?? 0, protein_g: b.protein_g ?? 0, carbs_g: b.carbs_g ?? 0, fat_g: b.fat_g ?? 0, fiber_g: b.fiber_g ?? 0 }]));
}

/** Grams of each ingredient in the pantry (pieces converted where the weight is known). */
export async function pantryGrams(db: D1Database): Promise<Map<string, number>> {
	const { results } = await db
		.prepare("SELECT p.ingredient_id, p.quantity, p.unit, i.grams_per_unit FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.ingredient_id IS NOT NULL AND p.quantity > 0")
		.all<{ ingredient_id: string; quantity: number; unit: "g" | "ml" | "piece"; grams_per_unit: number | null }>();
	const out = new Map<string, number>();
	for (const r of results) {
		const g = toGrams({ unit: r.unit, grams_per_unit: r.grams_per_unit }, r.quantity, r.unit) ?? 0;
		out.set(r.ingredient_id, (out.get(r.ingredient_id) ?? 0) + g);
	}
	return out;
}

/** Recipe id → the latest date it was planned before `before`. */
async function lastPlanned(db: D1Database, before: string): Promise<Map<string, string>> {
	const { results } = await db
		.prepare("SELECT recipe_id, max(date) AS last FROM meal_slots WHERE recipe_id IS NOT NULL AND date < ? AND date >= ? GROUP BY recipe_id")
		.bind(before, addDays(before, -90))
		.all<{ recipe_id: string; last: string }>();
	return new Map(results.map((r) => [r.recipe_id, r.last]));
}

/** Everything about one week's plan, checked against the rules and targets. */
export async function planView(db: D1Database, weekStart: string): Promise<PlanView> {
	const dates = weekDates(weekStart);
	const [found, profile, targets, { timezone }] = await Promise.all([getPlan(db, weekStart), getProfile(db), listTargets(db), getSettings(db)]);
	const slots = found?.slots ?? [];
	const recipes = await planRecipes(db, slots.flatMap((s) => (s.recipe_id ? [s.recipe_id] : [])));
	const batches = await batchMacros(db, slots.flatMap((s) => (s.batch_id ? [s.batch_id] : [])));
	const totals = plannedTotals(slots, recipes, batches);
	const targetByDate = new Map(dates.map((d) => [d, targetFor(d, targets)] as const));
	const occ = await listOccurrences(db, dates[0], dates[6], timezone);
	const offices = new Set(officeDays(dates, profile.rules));
	const ratings = await db.prepare("SELECT id FROM recipes WHERE rating = 5").all<{ id: string }>();
	const calendar = calendarHints(occ, dates, timezone);
	const away = new Set(dates.filter((d) => calendar.filter((h) => h.date === d && h.kind === "away").length >= 3));
	const warnings = found
		? [
				...checkPlan({
					slots,
					recipes,
					rules: profile.rules,
					targets: targetByDate,
					allergies: profile.allergies,
					dislikes: profile.dislikes,
					lastPlanned: await lastPlanned(db, weekStart),
					favourites: new Set(ratings.results.map((r) => r.id)),
					weekStart,
				}),
				...dayWarnings(totals, new Map([...targetByDate].filter(([d]) => !away.has(d)))),
			]
		: [];
	return {
		week_start: weekStart,
		plan: found?.plan ?? null,
		slots: slots.map((s) => {
			const r = s.recipe_id ? recipes.get(s.recipe_id) : undefined;
			return { ...s, recipe_title: r?.title ?? null, per_portion: r?.per_portion ?? (s.batch_id ? (batches.get(s.batch_id) ?? null) : null), total_minutes: r?.total_minutes ?? null };
		}),
		days: dates.map((d) => ({ date: d, target: targetByDate.get(d) ?? null, planned: totals.get(d) ?? null, office_lunch: offices.has(d) })),
		calendar,
		warnings,
		budget: found?.plan.budget ?? profile.grocery_budget_week,
	};
}

export interface SlotInput {
	date: string;
	slot: MealSlot;
	kind: "recipe" | "batch" | "out" | "free";
	recipe_id?: string | null;
	batch_id?: string | null;
	portions?: number;
	location?: "home" | "office" | "out";
	kcal_est?: number | null;
	note?: string | null;
}

const slotStmt = (db: D1Database, planId: string, s: SlotInput, i: number, id = newId()) =>
	db
		.prepare("INSERT INTO meal_slots (id, plan_id, date, slot, kind, recipe_id, batch_id, portions, location, kcal_est, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
		.bind(id, planId, s.date, s.slot, s.kind, s.kind === "recipe" ? (s.recipe_id ?? null) : null, s.kind === "batch" ? (s.batch_id ?? null) : null, s.portions ?? 1, s.kind === "out" ? "out" : (s.location ?? "home"), s.kcal_est ?? null, s.note ?? null, i);

/**
 * Create the week's plan, or replace its slots (all of them, or only the
 * dates given when `onlyDates` is set). A confirmed plan goes back to draft.
 */
export async function savePlan(db: D1Database, weekStart: string, slots: SlotInput[], opts: { notes?: string | null; budget?: number | null; goal_ids?: string[]; onlyDates?: string[]; by?: "user" | "ai" } = {}): Promise<string> {
	const found = await getPlan(db, weekStart);
	const id = found?.plan.id ?? newId();
	const stmts: D1PreparedStatement[] = [];
	if (!found) {
		stmts.push(
			db
				.prepare("INSERT INTO meal_plans (id, week_start, status, budget, goal_ids, notes, created_by) VALUES (?, ?, 'draft', ?, ?, ?, ?)")
				.bind(id, weekStart, opts.budget ?? null, JSON.stringify(opts.goal_ids ?? []), opts.notes ?? null, opts.by ?? "ai"),
		);
	} else {
		const set: string[] = ["status = 'draft'", "updated_at = ?"];
		const binds: unknown[] = [now()];
		const add = (col: string, v: unknown) => {
			set.push(`${col} = ?`);
			binds.push(v);
		};
		if (opts.notes !== undefined) add("notes", opts.notes);
		if (opts.budget !== undefined) add("budget", opts.budget);
		if (opts.goal_ids) add("goal_ids", JSON.stringify(opts.goal_ids));
		stmts.push(db.prepare(`UPDATE meal_plans SET ${set.join(", ")} WHERE id = ?`).bind(...binds, id));
		if (opts.onlyDates) {
			if (opts.onlyDates.length) stmts.push(db.prepare(`DELETE FROM meal_slots WHERE plan_id = ? AND date IN (${opts.onlyDates.map(() => "?").join(",")})`).bind(id, ...opts.onlyDates));
		} else stmts.push(db.prepare("DELETE FROM meal_slots WHERE plan_id = ?").bind(id));
	}
	slots.forEach((s, i) => stmts.push(slotStmt(db, id, s, i)));
	await db.batch(stmts);
	return id;
}

/** Set one slot (date + meal): replaces what was there. */
export async function setSlot(db: D1Database, weekStart: string, s: SlotInput): Promise<void> {
	const found = await getPlan(db, weekStart);
	const planId = found?.plan.id ?? (await savePlan(db, weekStart, []));
	await db.batch([db.prepare("DELETE FROM meal_slots WHERE plan_id = ? AND date = ? AND slot = ?").bind(planId, s.date, s.slot), slotStmt(db, planId, s, 0), db.prepare("UPDATE meal_plans SET updated_at = ? WHERE id = ?").bind(now(), planId)]);
}

// ---------------------------------------------------------------------------
// Grocery lists

export type ListItemDraft = Omit<GroceryItem, "id" | "list_id" | "checked" | "sort_order">;
/** Adds store products, pack counts and prices to list items (see grocery.ts). */
export type Decorate = (items: ListItemDraft[]) => Promise<ListItemDraft[]>;

/**
 * (Re)build the grocery list for a plan from its recipe slots minus the
 * pantry. Ticked items of an earlier list for the same plan stay ticked.
 * `decorate` lets the store layer (supermarket products) add packs and prices.
 * The list is priced at the store in rules.grocery_store.
 */
export async function buildGroceryList(
	db: D1Database,
	planId: string,
	slots: PlanSlot[],
	opts: { budget: number | null; decorate?: Decorate } = { budget: null },
): Promise<string> {
	const recipes = await planRecipes(db, slots.flatMap((s) => (s.recipe_id ? [s.recipe_id] : [])));
	const needs = groceryNeeds(slots, recipes, await pantryGrams(db));
	let items: ListItemDraft[] = needs.map((n) => ({
		ingredient_id: n.ingredient_id,
		product_id: null,
		name: n.name,
		grams_needed: n.grams,
		packs: n.pieces,
		section: n.section,
		est_price: null,
		note: n.from_pantry ? `${n.from_pantry} g already at home` : null,
	}));
	if (opts.decorate) items = await opts.decorate(items);
	const old = await db.prepare("SELECT * FROM grocery_lists WHERE plan_id = ? ORDER BY created_at DESC LIMIT 1").bind(planId).first<GroceryList>();
	const ticked = new Set(
		old ? ((await db.prepare("SELECT ingredient_id FROM grocery_items WHERE list_id = ? AND checked = 1").bind(old.id).all<{ ingredient_id: string }>()).results.map((r) => r.ingredient_id)) : [],
	);
	const id = old?.id ?? newId();
	const priced = items.filter((i) => i.est_price != null);
	const total = priced.length ? Math.round(priced.reduce((s, i) => s + (i.est_price ?? 0), 0) * 100) / 100 : null;
	const supermarket = (await getProfile(db)).rules.grocery_store;
	const stmts: D1PreparedStatement[] = [];
	if (old) {
		stmts.push(
			db.prepare("DELETE FROM grocery_items WHERE list_id = ?").bind(id),
			db.prepare("UPDATE grocery_lists SET budget = ?, estimated_total = ?, supermarket = ?, status = 'open', completed_at = NULL WHERE id = ?").bind(opts.budget, total, supermarket, id),
		);
	} else {
		stmts.push(db.prepare("INSERT INTO grocery_lists (id, plan_id, budget, estimated_total, supermarket) VALUES (?, ?, ?, ?, ?)").bind(id, planId, opts.budget, total, supermarket));
	}
	items.forEach((it, i) =>
		stmts.push(
			db
				.prepare("INSERT INTO grocery_items (id, list_id, ingredient_id, product_id, name, grams_needed, packs, section, est_price, checked, note, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
				.bind(newId(), id, it.ingredient_id, it.product_id, it.name, it.grams_needed, it.packs, it.section, it.est_price, it.ingredient_id && ticked.has(it.ingredient_id) ? 1 : 0, it.note, i),
		),
	);
	await db.batch(stmts);
	return id;
}

export async function getGroceryList(db: D1Database, id: string): Promise<(GroceryList & { items: GroceryItem[]; week_start: string | null }) | null> {
	const list = await db.prepare("SELECT l.*, p.week_start FROM grocery_lists l LEFT JOIN meal_plans p ON p.id = l.plan_id WHERE l.id = ?").bind(id).first<GroceryList & { week_start: string | null }>();
	if (!list) return null;
	const { results } = await db.prepare("SELECT * FROM grocery_items WHERE list_id = ? ORDER BY sort_order").bind(id).all<GroceryItem>();
	return { ...list, items: results };
}

export async function listForWeek(db: D1Database, weekStart: string) {
	const r = await db.prepare("SELECT l.id FROM grocery_lists l JOIN meal_plans p ON p.id = l.plan_id WHERE p.week_start = ? ORDER BY l.created_at DESC LIMIT 1").bind(weekStart).first<{ id: string }>();
	return r ? getGroceryList(db, r.id) : null;
}

/** Confirm a plan: status confirmed and a fresh grocery list. */
export async function confirmPlan(db: D1Database, weekStart: string, decorate?: Decorate): Promise<{ plan_id: string; list_id: string } | null> {
	const found = await getPlan(db, weekStart);
	if (!found) return null;
	const profile = await getProfile(db);
	await db.prepare("UPDATE meal_plans SET status = 'confirmed', confirmed_at = ?, updated_at = ? WHERE id = ?").bind(now(), now(), found.plan.id).run();
	const list_id = await buildGroceryList(db, found.plan.id, found.slots, { budget: found.plan.budget ?? profile.grocery_budget_week, decorate });
	return { plan_id: found.plan.id, list_id };
}
