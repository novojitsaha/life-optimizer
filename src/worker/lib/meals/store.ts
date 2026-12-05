// D1 access for meal planning: profile, body metrics, targets, ingredients and
// recipes. Plans, batches, logs and the pantry live in their own modules.
import type { Ingredient, MealRules, NutritionTargetRow } from "../../../shared/meals";
import { parseMealRules } from "../../../shared/meals";
import { newId } from "../life/store";
import { recipeMacros, type RecipeMacros } from "./macros";

const now = () => new Date().toISOString();
const parseList = (json: string | null): string[] => {
	try {
		const v = JSON.parse(json ?? "[]");
		return Array.isArray(v) ? v.map(String) : [];
	} catch {
		return [];
	}
};

// ---------------------------------------------------------------------------
// Row snapshots, for undoing the chat's changes

/** Tables the undo log may restore, with their primary key. */
export const UNDO_TABLES = {
	meal_profile: "id",
	body_metrics: "id",
	nutrition_targets: "id",
	ingredients: "id",
	recipes: "id",
	recipe_ingredients: "id",
	meal_plans: "id",
	meal_slots: "id",
	batches: "id",
	meal_logs: "id",
	pantry_items: "id",
	grocery_lists: "id",
	grocery_items: "id",
	events: "id",
} as const;
export type UndoTable = keyof typeof UNDO_TABLES;

/**
 * What undo needs: rows to put back as they were, rows to delete (created by
 * the change), and optionally rows to clear first (e.g. a recipe's lines).
 */
export interface RowSnapshot {
	kind: "rows";
	restore: { table: UndoTable; rows: Record<string, unknown>[] }[];
	remove: { table: UndoTable; ids: (string | number)[] }[];
	clear?: { table: UndoTable; column: string; value: string }[];
}

export async function selectRows(db: D1Database, table: UndoTable, column: string, values: (string | number)[]): Promise<Record<string, unknown>[]> {
	if (!values.length) return [];
	const { results } = await db.prepare(`SELECT * FROM ${table} WHERE ${column} IN (${values.map(() => "?").join(",")})`).bind(...values).all();
	return results;
}

/** Put a snapshot back: clear, delete created rows, then upsert the old rows (no REPLACE, so no cascades). */
export async function restoreRows(db: D1Database, s: RowSnapshot): Promise<void> {
	const stmts: D1PreparedStatement[] = [];
	for (const c of s.clear ?? []) {
		if (!(c.table in UNDO_TABLES) || !/^[a-z_]+$/.test(c.column)) continue;
		stmts.push(db.prepare(`DELETE FROM ${c.table} WHERE ${c.column} = ?`).bind(c.value));
	}
	for (const r of s.remove) {
		if (!(r.table in UNDO_TABLES) || !r.ids.length) continue;
		stmts.push(db.prepare(`DELETE FROM ${r.table} WHERE ${UNDO_TABLES[r.table]} IN (${r.ids.map(() => "?").join(",")})`).bind(...r.ids));
	}
	for (const t of s.restore) {
		if (!(t.table in UNDO_TABLES)) continue;
		const pk = UNDO_TABLES[t.table];
		for (const row of t.rows) {
			const cols = Object.keys(row).filter((k) => /^[a-z_0-9]+$/.test(k));
			const updates = cols.filter((c) => c !== pk).map((c) => `${c} = excluded.${c}`);
			stmts.push(
				db
					.prepare(`INSERT INTO ${t.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")}) ON CONFLICT (${pk}) DO ${updates.length ? `UPDATE SET ${updates.join(", ")}` : "NOTHING"}`)
					.bind(...cols.map((c) => row[c] ?? null)),
			);
		}
	}
	if (stmts.length) await db.batch(stmts);
}

// ---------------------------------------------------------------------------
// Profile

export interface MealProfile {
	height_cm: number | null;
	birth_year: number | null;
	sex: "male" | "female" | null;
	activity: "sedentary" | "light" | "moderate" | "active" | "very_active" | null;
	diet: string[];
	allergies: string[];
	dislikes: string[];
	rules: MealRules;
	grocery_budget_week: number | null;
	updated_at: string | null;
}

interface ProfileRow {
	height_cm: number | null;
	birth_year: number | null;
	sex: MealProfile["sex"];
	activity: MealProfile["activity"];
	diet: string;
	allergies: string;
	dislikes: string;
	rules: string;
	grocery_budget_week: number | null;
	updated_at: string;
}

export async function getProfile(db: D1Database): Promise<MealProfile> {
	const r = await db.prepare("SELECT * FROM meal_profile WHERE id = 1").first<ProfileRow>();
	return {
		height_cm: r?.height_cm ?? null,
		birth_year: r?.birth_year ?? null,
		sex: r?.sex ?? null,
		activity: r?.activity ?? null,
		diet: parseList(r?.diet ?? null),
		allergies: parseList(r?.allergies ?? null),
		dislikes: parseList(r?.dislikes ?? null),
		rules: parseMealRules(r?.rules),
		grocery_budget_week: r?.grocery_budget_week ?? null,
		updated_at: r?.updated_at ?? null,
	};
}

export interface ProfilePatch {
	height_cm?: number | null;
	birth_year?: number | null;
	sex?: MealProfile["sex"];
	activity?: MealProfile["activity"];
	diet?: string[];
	allergies?: string[];
	dislikes?: string[];
	/** Merged into the stored rules; a null value resets that rule to its default. */
	rules?: Partial<Record<keyof MealRules, unknown>>;
	grocery_budget_week?: number | null;
}

export async function updateProfile(db: D1Database, patch: ProfilePatch): Promise<MealProfile> {
	const cur = await db.prepare("SELECT rules FROM meal_profile WHERE id = 1").first<{ rules: string }>();
	const cols: Record<string, unknown> = {};
	for (const k of ["height_cm", "birth_year", "sex", "activity", "grocery_budget_week"] as const) if (patch[k] !== undefined) cols[k] = patch[k];
	for (const k of ["diet", "allergies", "dislikes"] as const) if (patch[k] !== undefined) cols[k] = JSON.stringify([...new Set(patch[k]!.map((s) => s.trim()).filter(Boolean))]);
	if (patch.rules) {
		let stored: Record<string, unknown> = {};
		try {
			stored = JSON.parse(cur?.rules ?? "{}");
		} catch {
			stored = {};
		}
		for (const [k, v] of Object.entries(patch.rules)) {
			if (v === null) delete stored[k];
			else stored[k] = v;
		}
		// Store only valid values: parse with defaults, keep what was asked.
		const valid = parseMealRules(JSON.stringify(stored));
		cols.rules = JSON.stringify(Object.fromEntries(Object.keys(stored).filter((k) => k in valid).map((k) => [k, valid[k as keyof MealRules]])));
	}
	cols.updated_at = now();
	const keys = Object.keys(cols);
	await db
		.prepare(`INSERT INTO meal_profile (id, ${keys.join(", ")}) VALUES (1, ${keys.map(() => "?").join(", ")}) ON CONFLICT (id) DO UPDATE SET ${keys.map((k) => `${k} = excluded.${k}`).join(", ")}`)
		.bind(...Object.values(cols))
		.run();
	return getProfile(db);
}

/** Fields still missing for target calculation and planning. */
export function setupGaps(p: MealProfile, weight: number | null): string[] {
	const gaps: string[] = [];
	if (!p.height_cm) gaps.push("height");
	if (!weight) gaps.push("current weight");
	if (!p.birth_year) gaps.push("age (birth year)");
	if (!p.sex) gaps.push("sex (for the energy formula)");
	if (!p.activity) gaps.push("activity level");
	if (!p.updated_at) gaps.push("dietary rules, allergies and dislikes (ask once)");
	return gaps;
}

// ---------------------------------------------------------------------------
// Body metrics

export interface BodyMetric {
	id: number;
	date: string;
	weight_kg: number | null;
	body_fat_pct: number | null;
	waist_cm: number | null;
	note: string | null;
	source: "user" | "ai" | "import";
}

export async function addBodyMetric(db: D1Database, m: Omit<BodyMetric, "id">): Promise<number> {
	const r = await db
		.prepare("INSERT INTO body_metrics (date, weight_kg, body_fat_pct, waist_cm, note, source) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
		.bind(m.date, m.weight_kg, m.body_fat_pct, m.waist_cm, m.note, m.source)
		.first<{ id: number }>();
	return r!.id;
}

export async function bodyMetrics(db: D1Database, from?: string): Promise<BodyMetric[]> {
	const { results } = await db.prepare(`SELECT * FROM body_metrics ${from ? "WHERE date >= ?" : ""} ORDER BY date, id`).bind(...(from ? [from] : [])).all<BodyMetric>();
	return results;
}

export async function latestWeight(db: D1Database): Promise<{ date: string; weight_kg: number } | null> {
	return db.prepare("SELECT date, weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1").first<{ date: string; weight_kg: number }>();
}

// ---------------------------------------------------------------------------
// Targets

export async function listTargets(db: D1Database): Promise<NutritionTargetRow[]> {
	const { results } = await db.prepare("SELECT * FROM nutrition_targets ORDER BY valid_from, day_type").all<NutritionTargetRow>();
	return results;
}

export async function setTarget(db: D1Database, t: Omit<NutritionTargetRow, "id">): Promise<{ id: number; replaced: NutritionTargetRow | null }> {
	const replaced = await db.prepare("SELECT * FROM nutrition_targets WHERE valid_from = ? AND day_type = ?").bind(t.valid_from, t.day_type).first<NutritionTargetRow>();
	const r = await db
		.prepare(
			`INSERT INTO nutrition_targets (valid_from, day_type, kcal, protein_g, carbs_g, fat_g, fiber_g, reasoning, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (valid_from, day_type) DO UPDATE SET kcal = excluded.kcal, protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g, fiber_g = excluded.fiber_g, reasoning = excluded.reasoning, source = excluded.source
			 RETURNING id`,
		)
		.bind(t.valid_from, t.day_type, t.kcal, t.protein_g, t.carbs_g, t.fat_g, t.fiber_g, t.reasoning, t.source)
		.first<{ id: number }>();
	return { id: r!.id, replaced };
}

// ---------------------------------------------------------------------------
// Ingredients

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * Ingredients matching every word of the query (English or Dutch name).
 * Ranked: exact name, then fresh before processed, then shorter names.
 */
export async function searchIngredients(db: D1Database, query: string, limit = 10): Promise<Ingredient[]> {
	const words = norm(query).split(" ").filter((w) => w.length > 1).slice(0, 5);
	if (!words.length) return [];
	const where = words.map(() => "(lower(name) LIKE ? OR lower(coalesce(name_nl, '')) LIKE ?)").join(" AND ");
	const binds = words.flatMap((w) => [`%${w}%`, `%${w}%`]);
	const { results } = await db.prepare(`SELECT * FROM ingredients WHERE archived_at IS NULL AND ${where} LIMIT 200`).bind(...binds).all<Ingredient>();
	const q = norm(query);
	const score = (i: Ingredient) => {
		const n = norm(i.name);
		const nl = norm(i.name_nl ?? "");
		let s = 0;
		if (n === q || nl === q) s -= 1000;
		else if (n.startsWith(q) || nl.startsWith(q)) s -= 200;
		if (/\braw\b|\brauw\b/.test(n + " " + nl)) s -= 50;
		if (i.processed === 1) s += 100;
		if (i.processed === 0) s -= 20;
		return s + n.length;
	};
	return results.sort((a, b) => score(a) - score(b)).slice(0, limit);
}

export async function getIngredients(db: D1Database, ids: string[]): Promise<Ingredient[]> {
	return (await selectRows(db, "ingredients", "id", [...new Set(ids)])) as unknown as Ingredient[];
}

/** By id, or the best name match; null when nothing matches. */
export async function findIngredient(db: D1Database, ref: string): Promise<Ingredient | null> {
	const byId = await db.prepare("SELECT * FROM ingredients WHERE id = ?").bind(ref).first<Ingredient>();
	if (byId) return byId;
	return (await searchIngredients(db, ref, 1))[0] ?? null;
}

export interface IngredientInput {
	name: string;
	name_nl?: string | null;
	source: "user" | "ai" | "off";
	source_ref?: string | null;
	food_group?: string | null;
	processed?: 0 | 1 | null;
	kcal_100g: number | null;
	protein_100g: number | null;
	carbs_100g: number | null;
	fat_100g: number | null;
	fiber_100g?: number | null;
	sugar_100g?: number | null;
	unit?: "g" | "ml" | "piece";
	grams_per_unit?: number | null;
}

export async function createIngredient(db: D1Database, i: IngredientInput): Promise<string> {
	const id = newId();
	await db
		.prepare(
			"INSERT INTO ingredients (id, name, name_nl, source, source_ref, food_group, processed, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, sugar_100g, unit, grams_per_unit) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		)
		.bind(id, i.name, i.name_nl ?? null, i.source, i.source_ref ?? null, i.food_group ?? null, i.processed ?? null, i.kcal_100g, i.protein_100g, i.carbs_100g, i.fat_100g, i.fiber_100g ?? null, i.sugar_100g ?? null, i.unit ?? "g", i.grams_per_unit ?? null)
		.run();
	return id;
}

/** Our own unit data on any ingredient (NEVO values themselves are never changed). */
export async function setIngredientUnit(db: D1Database, id: string, unit: "g" | "ml" | "piece", gramsPerUnit: number | null, processed?: 0 | 1 | null) {
	await db
		.prepare(`UPDATE ingredients SET unit = ?, grams_per_unit = ?${processed !== undefined ? ", processed = ?" : ""}, updated_at = ? WHERE id = ?`)
		.bind(unit, gramsPerUnit, ...(processed !== undefined ? [processed] : []), now(), id)
		.run();
}

// ---------------------------------------------------------------------------
// Recipes

export interface RecipeStep {
	text: string;
	minutes?: number;
}

export interface RecipeRow {
	id: string;
	title: string;
	description: string | null;
	servings: number;
	prep_minutes: number | null;
	cook_minutes: number | null;
	steps: string;
	tags: string;
	meal_types: string;
	equipment: string;
	freezer_friendly: number;
	lunchbox_friendly: number;
	fridge_days: number | null;
	source: "ai" | "user";
	rating: number | null;
	notes: string | null;
	archived_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface RecipeLineRow {
	id: number;
	recipe_id: string;
	ingredient_id: string;
	grams: number;
	display_qty: string | null;
	note: string | null;
	optional: number;
	sort_order: number;
}

export interface Recipe {
	id: string;
	title: string;
	description: string | null;
	servings: number;
	prep_minutes: number | null;
	cook_minutes: number | null;
	total_minutes: number | null;
	steps: RecipeStep[];
	tags: string[];
	meal_types: string[];
	equipment: string[];
	freezer_friendly: boolean;
	lunchbox_friendly: boolean;
	fridge_days: number | null;
	source: "ai" | "user";
	rating: number | null;
	notes: string | null;
	archived: boolean;
	ingredients: {
		ingredient_id: string;
		name: string;
		grams: number;
		display_qty: string | null;
		note: string | null;
		optional: boolean;
		source: Ingredient["source"];
		processed: Ingredient["processed"];
	}[];
	macros: RecipeMacros;
	/** NEVO credit when any ingredient's values come from NEVO (RIVM's terms). */
	nutrition_source: string | null;
	created_at: string;
	updated_at: string;
}

export const NEVO_CREDIT = "Based on data from NEVO online version 2025/9.0, RIVM, Bilthoven and other data sources";

export function toRecipe(r: RecipeRow, lines: RecipeLineRow[], ingredients: Map<string, Ingredient>): Recipe {
	const ls = lines.filter((l) => l.recipe_id === r.id).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
	const known = ls.flatMap((l) => {
		const ing = ingredients.get(l.ingredient_id);
		return ing ? [{ l, ing }] : [];
	});
	const macros = recipeMacros(
		known.map(({ l, ing }) => ({ grams: l.grams, optional: l.optional, ingredient: ing })),
		r.servings,
	);
	let steps: RecipeStep[] = [];
	try {
		steps = JSON.parse(r.steps);
	} catch {
		steps = [];
	}
	return {
		id: r.id,
		title: r.title,
		description: r.description,
		servings: r.servings,
		prep_minutes: r.prep_minutes,
		cook_minutes: r.cook_minutes,
		total_minutes: r.prep_minutes == null && r.cook_minutes == null ? null : (r.prep_minutes ?? 0) + (r.cook_minutes ?? 0),
		steps,
		tags: parseList(r.tags),
		meal_types: parseList(r.meal_types),
		equipment: parseList(r.equipment),
		freezer_friendly: !!r.freezer_friendly,
		lunchbox_friendly: !!r.lunchbox_friendly,
		fridge_days: r.fridge_days,
		source: r.source,
		rating: r.rating,
		notes: r.notes,
		archived: !!r.archived_at,
		ingredients: known.map(({ l, ing }) => ({ ingredient_id: ing.id, name: ing.name, grams: l.grams, display_qty: l.display_qty, note: l.note, optional: !!l.optional, source: ing.source, processed: ing.processed })),
		macros,
		nutrition_source: known.some(({ ing }) => ing.source === "nevo") ? NEVO_CREDIT : null,
		created_at: r.created_at,
		updated_at: r.updated_at,
	};
}

/** Recipes with their ingredients and macros. */
export async function loadRecipes(db: D1Database, rows: RecipeRow[]): Promise<Recipe[]> {
	if (!rows.length) return [];
	const lines = (await selectRows(db, "recipe_ingredients", "recipe_id", rows.map((r) => r.id))) as unknown as RecipeLineRow[];
	const ings = await getIngredients(db, lines.map((l) => l.ingredient_id));
	const map = new Map(ings.map((i) => [i.id, i]));
	return rows.map((r) => toRecipe(r, lines, map));
}

export async function getRecipe(db: D1Database, id: string): Promise<Recipe | null> {
	const r = await db.prepare("SELECT * FROM recipes WHERE id = ?").bind(id).first<RecipeRow>();
	return r ? (await loadRecipes(db, [r]))[0] : null;
}

export async function findRecipe(db: D1Database, ref: string): Promise<Recipe | null> {
	const byId = await getRecipe(db, ref);
	if (byId) return byId;
	const q = norm(ref);
	const { results } = await db.prepare("SELECT * FROM recipes ORDER BY archived_at IS NOT NULL, updated_at DESC").all<RecipeRow>();
	const hit = results.find((r) => norm(r.title) === q) ?? results.find((r) => norm(r.title).includes(q) || q.includes(norm(r.title)));
	return hit ? (await loadRecipes(db, [hit]))[0] : null;
}

export interface RecipeQuery {
	query?: string;
	meal_type?: string;
	max_minutes?: number;
	tags?: string[];
	freezer_friendly?: boolean;
	lunchbox_friendly?: boolean;
	include_archived?: boolean;
	limit?: number;
}

export async function searchRecipes(db: D1Database, q: RecipeQuery = {}): Promise<Recipe[]> {
	const where: string[] = [];
	const binds: unknown[] = [];
	if (!q.include_archived) where.push("archived_at IS NULL");
	if (q.query) {
		where.push("(lower(title) LIKE ? OR lower(coalesce(description, '')) LIKE ? OR lower(tags) LIKE ?)");
		const like = `%${q.query.toLowerCase()}%`;
		binds.push(like, like, like);
	}
	if (q.meal_type) {
		where.push("meal_types LIKE ?");
		binds.push(`%"${q.meal_type}"%`);
	}
	if (q.max_minutes) {
		where.push("coalesce(prep_minutes, 0) + coalesce(cook_minutes, 0) <= ?");
		binds.push(q.max_minutes);
	}
	for (const t of q.tags ?? []) {
		where.push("lower(tags) LIKE ?");
		binds.push(`%"${t.toLowerCase()}"%`);
	}
	if (q.freezer_friendly) where.push("freezer_friendly = 1");
	if (q.lunchbox_friendly) where.push("lunchbox_friendly = 1");
	const { results } = await db
		.prepare(`SELECT * FROM recipes ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY coalesce(rating, 3) DESC, updated_at DESC LIMIT ?`)
		.bind(...binds, q.limit ?? 30)
		.all<RecipeRow>();
	return loadRecipes(db, results);
}

export interface RecipeInput {
	title: string;
	description?: string | null;
	servings: number;
	prep_minutes?: number | null;
	cook_minutes?: number | null;
	steps: RecipeStep[];
	tags?: string[];
	meal_types?: string[];
	equipment?: string[];
	freezer_friendly?: boolean;
	lunchbox_friendly?: boolean;
	fridge_days?: number | null;
	source?: "ai" | "user";
	notes?: string | null;
	/** Ingredient ids with grams. */
	ingredients: { ingredient_id: string; grams: number; display_qty?: string | null; note?: string | null; optional?: boolean }[];
}

function recipeCols(r: Partial<RecipeInput>) {
	const cols: Record<string, unknown> = {};
	for (const k of ["title", "description", "servings", "prep_minutes", "cook_minutes", "fridge_days", "source", "notes"] as const) if (r[k] !== undefined) cols[k] = r[k];
	for (const k of ["steps", "tags", "meal_types", "equipment"] as const) if (r[k] !== undefined) cols[k] = JSON.stringify(r[k]);
	for (const k of ["freezer_friendly", "lunchbox_friendly"] as const) if (r[k] !== undefined) cols[k] = r[k] ? 1 : 0;
	return cols;
}

function lineStmts(db: D1Database, recipeId: string, lines: RecipeInput["ingredients"]) {
	return lines.map((l, i) =>
		db
			.prepare("INSERT INTO recipe_ingredients (recipe_id, ingredient_id, grams, display_qty, note, optional, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)")
			.bind(recipeId, l.ingredient_id, l.grams, l.display_qty ?? null, l.note ?? null, l.optional ? 1 : 0, i),
	);
}

export async function createRecipe(db: D1Database, r: RecipeInput): Promise<string> {
	const id = newId();
	const cols = { id, ...recipeCols(r) };
	const keys = Object.keys(cols);
	await db.batch([db.prepare(`INSERT INTO recipes (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...Object.values(cols)), ...lineStmts(db, id, r.ingredients)]);
	return id;
}

/** Update fields; when `ingredients` is given, the lines are replaced. */
export async function updateRecipe(db: D1Database, id: string, r: Partial<RecipeInput> & { rating?: number | null; archived?: boolean }): Promise<boolean> {
	const cols: Record<string, unknown> = recipeCols(r);
	if (r.rating !== undefined) cols.rating = r.rating;
	if (r.archived !== undefined) cols.archived_at = r.archived ? now() : null;
	cols.updated_at = now();
	const keys = Object.keys(cols);
	const stmts = [db.prepare(`UPDATE recipes SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(cols), id)];
	if (r.ingredients) stmts.push(db.prepare("DELETE FROM recipe_ingredients WHERE recipe_id = ?").bind(id), ...lineStmts(db, id, r.ingredients));
	const [res] = await db.batch(stmts);
	return res.meta.changes > 0;
}

/** A recipe's rows, for the undo log. */
export async function snapshotRecipe(db: D1Database, id: string) {
	return {
		recipes: await selectRows(db, "recipes", "id", [id]),
		lines: await selectRows(db, "recipe_ingredients", "recipe_id", [id]),
	};
}
