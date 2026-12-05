// Meal tools that change data: profile and rules, weigh-ins, targets,
// ingredients and recipes. Chat only. Each change is stored in ai_actions with
// a row snapshot, so the chat's Undo button puts things back.
import { z } from "zod";
import { MEAL_SLOTS, mealRules } from "../../../shared/meals";
import { action, recordAction, type ActionContext, type ActionResult } from "../ai-actions";
import { localToday } from "../life/store";
import { toGrams } from "./macros";
import {
	addBodyMetric,
	createIngredient,
	createRecipe,
	findIngredient,
	findRecipe,
	getProfile,
	getRecipe,
	searchIngredients,
	selectRows,
	setTarget,
	snapshotRecipe,
	updateProfile,
	updateRecipe,
	type RecipeInput,
	type RowSnapshot,
} from "./store";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const list = z.array(z.string().min(1).max(80)).max(40);

const snap = (s: Omit<RowSnapshot, "kind">): RowSnapshot => ({ kind: "rows", ...s });

async function done(ctx: ActionContext, tool: string, summary: string, before: RowSnapshot, extra: Record<string, unknown> = {}): Promise<ActionResult> {
	const id = await recordAction(ctx, tool, summary, before);
	return { ok: true, action_id: id, summary, ...extra };
}

/** Add/remove helpers for the list fields, so the model can change one item without resending all. */
const listChange = z
	.object({
		set: list.optional().describe("Replace the whole list"),
		add: list.optional(),
		remove: list.optional(),
	})
	.optional();

function applyList(cur: string[], ch: z.infer<typeof listChange>): string[] | undefined {
	if (!ch) return undefined;
	let out = ch.set ?? cur;
	if (ch.add) out = [...out, ...ch.add];
	if (ch.remove) {
		const rm = new Set(ch.remove.map((s) => s.toLowerCase()));
		out = out.filter((s) => !rm.has(s.toLowerCase()));
	}
	return out;
}

// Every rule optional, and nullable so the model can reset one to its default.
const ruleFields = mealRules.shape;
const rulesPatch = z
	.object(Object.fromEntries(Object.entries(ruleFields).map(([k, v]) => [k, (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType)).nullable().optional()])))
	.partial();

/** Ingredient lines as the model writes them: a name or id, and grams or an amount in pieces. */
const lineInput = z.object({
	ingredient: z.string().min(1).describe("Ingredient id from search_ingredients (preferred) or its name"),
	grams: z.number().positive().max(20000).optional().describe("Raw weight in grams (or ml)"),
	pieces: z.number().positive().max(200).optional().describe("Instead of grams, for counted foods (eggs, onions) whose grams_per_unit is known"),
	display_qty: z.string().max(40).optional().describe("As shown in the recipe, e.g. '2 cloves', '1 tbsp'"),
	note: z.string().max(100).optional(),
	optional: z.boolean().optional(),
});

async function resolveLines(db: D1Database, lines: z.infer<typeof lineInput>[]): Promise<{ lines: RecipeInput["ingredients"] } | { error: string }> {
	const out: RecipeInput["ingredients"] = [];
	const problems: string[] = [];
	for (const l of lines) {
		const ing = await findIngredient(db, l.ingredient);
		if (!ing) {
			const near = await searchIngredients(db, l.ingredient.split(/\s+/)[0] ?? l.ingredient, 3);
			problems.push(`"${l.ingredient}" not found${near.length ? ` (close: ${near.map((n) => `${n.name} [${n.id}]`).join(", ")})` : ""}`);
			continue;
		}
		const grams = l.grams ?? (l.pieces ? toGrams(ing, l.pieces, "piece") : null);
		if (!grams) {
			problems.push(`"${ing.name}" needs grams${l.pieces ? " (no weight per piece known; give grams)" : ""}`);
			continue;
		}
		out.push({ ingredient_id: ing.id, grams: Math.round(grams * 10) / 10, display_qty: l.display_qty ?? null, note: l.note ?? null, optional: l.optional });
	}
	return problems.length ? { error: `Fix these ingredients and try again: ${problems.join("; ")}. Use search_ingredients, or add_ingredient for foods not in the database.` } : { lines: out };
}

const recipeFields = {
	title: z.string().min(1).max(120),
	description: z.string().max(500).optional(),
	servings: z.number().positive().max(40).describe("Portions the amounts make"),
	prep_minutes: z.number().int().min(0).max(600).optional().describe("Hands-on time"),
	cook_minutes: z.number().int().min(0).max(1440).optional().describe("Cooking/oven time"),
	steps: z.array(z.object({ text: z.string().min(1).max(600), minutes: z.number().int().min(0).max(600).optional() })).min(1).max(40),
	ingredients: z.array(lineInput).min(1).max(40),
	meal_types: z.array(z.enum(MEAL_SLOTS)).optional(),
	tags: z.array(z.string().max(40)).max(15).optional().describe("e.g. 'high-protein', 'indian', 'one-pot'"),
	equipment: z.array(z.string().max(40)).max(10).optional(),
	freezer_friendly: z.boolean().optional(),
	lunchbox_friendly: z.boolean().optional().describe("Travels well and is fine cold or microwaved (office lunch)"),
	fridge_days: z.number().int().min(1).max(7).optional(),
	notes: z.string().max(500).optional(),
};

export const MEAL_ACTIONS = [
	action({
		name: "update_meal_profile",
		description:
			"Save the user's meal setup when they tell you about it: height, birth year, sex, activity level, dietary rules (e.g. 'halal', 'no pork'), allergies, dislikes, weekly grocery budget (EUR), and planning rules. Rules are soft defaults you can change any time: batch_max_minutes, quick_max_minutes, cook_sessions_per_week, batch_repeat_max, fridge_days_max, office_lunch_days (0 = Monday), prefer_fresh, freezer_buffer_portions, recipe_repeat_days, notes. Only send what changed; null resets a rule.",
		inputSchema: z.object({
			height_cm: z.number().min(100).max(250).optional(),
			birth_year: z.number().int().min(1920).max(2015).optional(),
			sex: z.enum(["male", "female"]).optional(),
			activity: z.enum(["sedentary", "light", "moderate", "active", "very_active"]).optional().describe("sedentary: desk job, no exercise; light: 1-3 workouts/week; moderate: 3-5; active: 6-7; very_active: physical job plus training"),
			diet: listChange,
			allergies: listChange,
			dislikes: listChange,
			grocery_budget_week: z.number().min(0).max(1000).nullable().optional(),
			rules: rulesPatch.optional(),
		}),
		async execute(q, ctx) {
			const before = await selectRows(ctx.db, "meal_profile", "id", [1]);
			const cur = await getProfile(ctx.db);
			const p = await updateProfile(ctx.db, {
				height_cm: q.height_cm,
				birth_year: q.birth_year,
				sex: q.sex,
				activity: q.activity,
				diet: applyList(cur.diet, q.diet),
				allergies: applyList(cur.allergies, q.allergies),
				dislikes: applyList(cur.dislikes, q.dislikes),
				grocery_budget_week: q.grocery_budget_week,
				rules: q.rules as never,
			});
			const changed = Object.keys(q).filter((k) => q[k as keyof typeof q] !== undefined);
			const summary = `Updated meal profile: ${changed.map((k) => (k === "rules" ? `rules (${Object.keys(q.rules ?? {}).join(", ")})` : k.replace(/_/g, " "))).join(", ")}`;
			return done(ctx, "update_meal_profile", summary, snap({ restore: [{ table: "meal_profile", rows: before }], remove: before.length ? [] : [{ table: "meal_profile", ids: [1] }] }), { profile: p });
		},
	}),
	action({
		name: "log_weight",
		description: "Record a weigh-in (and optionally body fat % or waist) when the user tells you their weight.",
		inputSchema: z.object({
			weight_kg: z.number().min(30).max(250),
			date: date.optional().describe("Default today"),
			body_fat_pct: z.number().min(3).max(60).optional(),
			waist_cm: z.number().min(40).max(200).optional(),
			note: z.string().max(200).optional(),
		}),
		async execute(q, ctx) {
			const today = await localToday(ctx.db);
			const day = q.date ?? today;
			if (day > today) return { ok: false, error: "Can't log a weight for a future day." };
			const id = await addBodyMetric(ctx.db, { date: day, weight_kg: q.weight_kg, body_fat_pct: q.body_fat_pct ?? null, waist_cm: q.waist_cm ?? null, note: q.note ?? null, source: "ai" });
			return done(ctx, "log_weight", `Logged ${q.weight_kg} kg on ${day}`, snap({ restore: [], remove: [{ table: "body_metrics", ids: [id] }] }));
		},
	}),
	action({
		name: "set_nutrition_targets",
		description:
			"Save daily targets (kcal, protein, carbs, fat, optional fibre) from a date on, usually the numbers from suggest_targets after the user agrees. day_type 'training' sets a separate target for training days. Include a one-line reasoning.",
		inputSchema: z.object({
			kcal: z.number().min(1000).max(6000),
			protein_g: z.number().min(20).max(400),
			carbs_g: z.number().min(0).max(900),
			fat_g: z.number().min(10).max(300),
			fiber_g: z.number().min(0).max(100).optional(),
			day_type: z.enum(["default", "training"]).optional(),
			valid_from: date.optional().describe("Default today"),
			reasoning: z.string().max(400).optional(),
		}),
		async execute(q, ctx) {
			const from = q.valid_from ?? (await localToday(ctx.db));
			const dayType = q.day_type ?? "default";
			const { id, replaced } = await setTarget(ctx.db, { valid_from: from, day_type: dayType, kcal: q.kcal, protein_g: q.protein_g, carbs_g: q.carbs_g, fat_g: q.fat_g, fiber_g: q.fiber_g ?? null, reasoning: q.reasoning ?? null, source: "ai" });
			const summary = `${dayType === "training" ? "Training-day targets" : "Daily targets"} from ${from}: ${q.kcal} kcal, ${q.protein_g} g protein, ${q.carbs_g} g carbs, ${q.fat_g} g fat`;
			const before = replaced ? snap({ restore: [{ table: "nutrition_targets", rows: [replaced as unknown as Record<string, unknown>] }], remove: [] }) : snap({ restore: [], remove: [{ table: "nutrition_targets", ids: [id] }] });
			return done(ctx, "set_nutrition_targets", summary, before);
		},
	}),
	action({
		name: "add_ingredient",
		description:
			"Add a food that search_ingredients can't find (e.g. a specific packaged product), with values per 100 g from its label or a reliable reference. Never invent values: if unsure, use the closest NEVO food instead.",
		inputSchema: z.object({
			name: z.string().min(2).max(120),
			name_nl: z.string().max(120).optional(),
			kcal_100g: z.number().min(0).max(900),
			protein_100g: z.number().min(0).max(100),
			carbs_100g: z.number().min(0).max(100),
			fat_100g: z.number().min(0).max(100),
			fiber_100g: z.number().min(0).max(100).optional(),
			sugar_100g: z.number().min(0).max(100).optional(),
			processed: z.boolean().optional(),
			unit: z.enum(["g", "ml", "piece"]).optional(),
			grams_per_unit: z.number().positive().max(5000).optional().describe("Weight of one piece, for unit 'piece'"),
		}),
		async execute(q, ctx) {
			const id = await createIngredient(ctx.db, { ...q, source: "ai", processed: q.processed === undefined ? null : q.processed ? 1 : 0 });
			return done(ctx, "add_ingredient", `Added ingredient "${q.name}" (${q.kcal_100g} kcal/100 g)`, snap({ restore: [], remove: [{ table: "ingredients", ids: [id] }] }), { ingredient_id: id });
		},
	}),
	action({
		name: "save_recipe",
		description:
			"Save a new recipe, or replace an existing one when recipe_id is given. Ingredients must be real database foods (ids from search_ingredients) with raw grams; kcal and macros are then computed from them, never estimated. Respect the user's allergies, dislikes and dietary rules, prefer fresh ingredients, and keep times within the planning rules. Returns the per-portion macros.",
		inputSchema: z.object({ recipe_id: z.string().optional().describe("Replace this recipe instead of creating one"), ...recipeFields }),
		async execute(q, ctx) {
			const resolved = await resolveLines(ctx.db, q.ingredients);
			if ("error" in resolved) return { ok: false, error: resolved.error };
			const input: RecipeInput = {
				title: q.title,
				description: q.description ?? null,
				servings: q.servings,
				prep_minutes: q.prep_minutes ?? null,
				cook_minutes: q.cook_minutes ?? null,
				steps: q.steps,
				tags: q.tags ?? [],
				meal_types: q.meal_types ?? [],
				equipment: q.equipment ?? [],
				freezer_friendly: q.freezer_friendly ?? false,
				lunchbox_friendly: q.lunchbox_friendly ?? false,
				fridge_days: q.fridge_days ?? null,
				notes: q.notes ?? null,
				source: "ai",
				ingredients: resolved.lines,
			};
			let id: string;
			let before: RowSnapshot;
			if (q.recipe_id) {
				const old = await snapshotRecipe(ctx.db, q.recipe_id);
				if (!old.recipes.length) return { ok: false, error: "No recipe with that id." };
				await updateRecipe(ctx.db, q.recipe_id, input);
				id = q.recipe_id;
				before = snap({ clear: [{ table: "recipe_ingredients", column: "recipe_id", value: id }], restore: [{ table: "recipes", rows: old.recipes }, { table: "recipe_ingredients", rows: old.lines }], remove: [] });
			} else {
				id = await createRecipe(ctx.db, input);
				before = snap({ restore: [], remove: [{ table: "recipes", ids: [id] }] });
			}
			const r = (await getRecipe(ctx.db, id))!;
			const pp = r.macros.per_portion;
			const summary = `${q.recipe_id ? "Updated" : "Saved"} recipe "${r.title}": ${r.servings} portions, ${pp.kcal} kcal and ${pp.protein_g} g protein each`;
			return done(ctx, "save_recipe", summary, before, {
				recipe_id: id,
				per_portion: pp,
				total_minutes: r.total_minutes,
				incomplete_nutrition: r.macros.incomplete.length ? r.macros.incomplete : undefined,
			});
		},
	}),
	action({
		name: "rate_recipe",
		description: "Rate a recipe 1-5 after the user ate it, add a note ('less salt'), or archive it when they don't want it suggested again.",
		inputSchema: z.object({
			recipe: z.string().describe("Recipe id or title"),
			rating: z.number().int().min(1).max(5).optional(),
			notes: z.string().max(500).optional(),
			archived: z.boolean().optional().describe("true: stop suggesting it"),
		}),
		async execute(q, ctx) {
			const r = await findRecipe(ctx.db, q.recipe);
			if (!r) return { ok: false, error: `No recipe matches "${q.recipe}".` };
			const old = await selectRows(ctx.db, "recipes", "id", [r.id]);
			await updateRecipe(ctx.db, r.id, { rating: q.rating, notes: q.notes, archived: q.archived });
			const parts = [q.rating ? `rated ${q.rating}/5` : null, q.notes ? "note added" : null, q.archived === true ? "archived" : q.archived === false ? "restored" : null].filter(Boolean);
			return done(ctx, "rate_recipe", `"${r.title}": ${parts.join(", ") || "no change"}`, snap({ restore: [{ table: "recipes", rows: old }], remove: [] }));
		},
	}),
];

export const MEAL_ACTION_NAMES = MEAL_ACTIONS.map((a) => a.name);
