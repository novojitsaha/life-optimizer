// The pantry: what's at home, where, and until when. Cooking takes the
// recipe's ingredients out; groceries and receipts put them in. The forecast
// compares stock with the planned meals still to come.
import type { Forecast, MealRules, PantryItem, PantryStatus } from "@life-optimizer/shared/meals";

export type { Forecast, PantryItem, PantryStatus };
import { addDays } from "../life/dates";
import { newId } from "../life/store";
import { toGrams } from "./macros";
import { groceryNeeds, type PlanRecipe } from "./planner";
import { getPlan, planRecipes, toWeekStart } from "./plans";
import { getRecipe } from "./store";

const now = () => new Date().toISOString();


export async function listPantry(db: D1Database): Promise<PantryItem[]> {
	const { results } = await db.prepare("SELECT * FROM pantry_items WHERE quantity > 0 ORDER BY location, coalesce(use_by, '9999'), name").all<PantryItem>();
	return results;
}

/** Where fresh food goes, from its food group or store aisle. */
export function locationFor(text: string | null | undefined): PantryItem["location"] {
	if (!text) return "pantry";
	if (/diepvries|frozen|bevroren/i.test(text)) return "freezer";
	if (/vlees|meat|kip|chicken|beef|rund|pork|varken|lamb|turkey|kalkoen|gehakt|mince|poultry|vis\b|fish|zalm|salmon|tuna|tonijn|shrimp|garnalen|zuivel|dairy|milk|melk|kaas|cheese|\bei\b|eieren|egg|yoghurt|yogurt|kwark|groente|vegetable|broccoli|spinach|spinazie|lettuce|sla\b|fruit|berries|salade|salad|tofu|tempeh|vers\b/i.test(text)) return "fridge";
	return "pantry";
}

/** Rough shelf life for fresh food in days, when nothing better is known. */
export function shelfDays(text: string | null | undefined, location: PantryItem["location"]): number | null {
	if (location === "freezer") return 90;
	if (location !== "fridge" || !text) return null;
	if (/\bvis\b|fish|zalm|salmon|gehakt|mince/i.test(text)) return 2;
	if (/vlees|meat|kip|chicken|beef|pork|turkey|poultry/i.test(text)) return 3;
	if (/groente|vegetable|broccoli|spinach|lettuce|fruit|salade|salad/i.test(text)) return 6;
	if (/zuivel|dairy|melk|milk|yoghurt/i.test(text)) return 7;
	return 10;
}

export interface StockInput {
	ingredient_id: string | null;
	product_id?: string | null;
	name: string;
	quantity: number;
	unit: PantryItem["unit"];
	location?: PantryItem["location"];
	use_by?: string | null;
	source: PantryItem["source"];
}

/** Add stock: merges into a row of the same ingredient, place and use-by date. */
export async function addStock(db: D1Database, items: StockInput[]): Promise<string[]> {
	const ids: string[] = [];
	const stmts: D1PreparedStatement[] = [];
	for (const it of items) {
		const location = it.location ?? "pantry";
		const same = it.ingredient_id
			? await db
					.prepare("SELECT id FROM pantry_items WHERE ingredient_id = ? AND location = ? AND unit = ? AND coalesce(use_by, '') = coalesce(?, '') LIMIT 1")
					.bind(it.ingredient_id, location, it.unit, it.use_by ?? null)
					.first<{ id: string }>()
			: null;
		if (same) {
			stmts.push(db.prepare("UPDATE pantry_items SET quantity = quantity + ?, updated_at = ? WHERE id = ?").bind(it.quantity, now(), same.id));
			ids.push(same.id);
		} else {
			const id = newId();
			stmts.push(
				db
					.prepare("INSERT INTO pantry_items (id, ingredient_id, product_id, name, quantity, unit, location, use_by, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
					.bind(id, it.ingredient_id, it.product_id ?? null, it.name, it.quantity, it.unit, location, it.use_by ?? null, it.source),
			);
			ids.push(id);
		}
	}
	if (stmts.length) await db.batch(stmts);
	return ids;
}

/**
 * Take grams of ingredients out of the pantry, soonest use-by first. Pieces
 * convert through the ingredient's weight per piece. Rows that run out are
 * deleted. Returns the rows as they were, for undo, and what was missing.
 */
export async function consume(db: D1Database, needs: { ingredient_id: string; grams: number }[]): Promise<{ before: Record<string, unknown>[]; missing: { ingredient_id: string; grams: number }[] }> {
	const ids = [...new Set(needs.map((n) => n.ingredient_id))];
	if (!ids.length) return { before: [], missing: [] };
	const { results } = await db
		.prepare(
			`SELECT p.*, i.grams_per_unit, i.unit AS ing_unit FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.ingredient_id IN (${ids.map(() => "?").join(",")}) AND p.quantity > 0 ORDER BY coalesce(p.use_by, '9999'), p.created_at`,
		)
		.bind(...ids)
		.all<PantryItem & { grams_per_unit: number | null; ing_unit: PantryItem["unit"] }>();
	const before = results.map((r) => {
		const row: Record<string, unknown> = { ...r };
		delete row.grams_per_unit;
		delete row.ing_unit;
		return row;
	});
	const stmts: D1PreparedStatement[] = [];
	const missing: { ingredient_id: string; grams: number }[] = [];
	for (const n of needs) {
		let left = n.grams;
		for (const r of results.filter((x) => x.ingredient_id === n.ingredient_id && x.quantity > 0)) {
			if (left <= 0) break;
			const per = toGrams({ unit: r.ing_unit, grams_per_unit: r.grams_per_unit }, 1, r.unit);
			if (!per) continue;
			const have = r.quantity * per;
			const take = Math.min(have, left);
			left -= take;
			r.quantity = Math.round(((have - take) / per) * 100) / 100;
			stmts.push(
				r.quantity <= 0.01 ? db.prepare("DELETE FROM pantry_items WHERE id = ?").bind(r.id) : db.prepare("UPDATE pantry_items SET quantity = ?, updated_at = ? WHERE id = ?").bind(r.quantity, now(), r.id),
			);
		}
		if (left > 1) missing.push({ ingredient_id: n.ingredient_id, grams: Math.round(left) });
	}
	if (stmts.length) await db.batch(stmts);
	return { before, missing };
}

/** Put back what a meal took (grams per ingredient), into the soonest-expiring row or a new pantry row. */
export async function restock(db: D1Database, used: { ingredient_id: string; grams: number }[]): Promise<void> {
	for (const u of used) {
		const row = await db
			.prepare("SELECT p.id, p.unit, i.unit AS ing_unit, i.grams_per_unit FROM pantry_items p JOIN ingredients i ON i.id = p.ingredient_id WHERE p.ingredient_id = ? ORDER BY coalesce(p.use_by, '9999') LIMIT 1")
			.bind(u.ingredient_id)
			.first<{ id: string; unit: PantryItem["unit"]; ing_unit: PantryItem["unit"]; grams_per_unit: number | null }>();
		const per = row ? toGrams({ unit: row.ing_unit, grams_per_unit: row.grams_per_unit }, 1, row.unit) : null;
		if (row && per) {
			await db.prepare("UPDATE pantry_items SET quantity = quantity + ?, updated_at = ? WHERE id = ?").bind(Math.round((u.grams / per) * 100) / 100, now(), row.id).run();
			continue;
		}
		const ing = await db.prepare("SELECT name FROM ingredients WHERE id = ?").bind(u.ingredient_id).first<{ name: string }>();
		if (ing) await addStock(db, [{ ingredient_id: u.ingredient_id, name: ing.name, quantity: Math.round(u.grams), unit: "g", source: "user" }]);
	}
}

/** What was actually taken: the needs minus what was missing. */
export const takenFrom = (needs: { ingredient_id: string; grams: number }[], missing: { ingredient_id: string; grams: number }[]) =>
	needs.map((n) => ({ ingredient_id: n.ingredient_id, grams: Math.round(n.grams - (missing.find((m) => m.ingredient_id === n.ingredient_id)?.grams ?? 0)) })).filter((n) => n.grams > 0);

/** Ingredient grams for portions of a recipe. */
export async function recipeNeeds(db: D1Database, recipeId: string, portions: number): Promise<{ ingredient_id: string; grams: number }[]> {
	const r = await getRecipe(db, recipeId);
	if (!r) return [];
	const f = portions / r.servings;
	return r.ingredients.filter((i) => !i.optional).map((i) => ({ ingredient_id: i.ingredient_id, grams: i.grams * f }));
}


/**
 * Stock against the plan's meals from `from` for a week: which ingredients
 * run out, and on which day. Only meals cooked fresh count (batches are
 * already cooked).
 */
export function forecast(
	stock: { ingredient_id: string; name: string; grams: number; use_by: string | null }[],
	slots: { date: string; kind: string; recipe_id: string | null; batch_id?: string | null; portions: number }[],
	recipes: Map<string, PlanRecipe>,
	from: string,
): Forecast[] {
	const have = new Map<string, { name: string; grams: number; use_by: string | null }>();
	for (const s of stock) {
		const cur = have.get(s.ingredient_id);
		have.set(s.ingredient_id, { name: s.name, grams: (cur?.grams ?? 0) + s.grams, use_by: [cur?.use_by, s.use_by].filter(Boolean).sort()[0] ?? null });
	}
	const out = new Map<string, Forecast>();
	const ahead = slots.filter((s) => s.kind === "recipe" && s.recipe_id && !s.batch_id && s.date >= from && s.date < addDays(from, 7)).sort((a, b) => a.date.localeCompare(b.date));
	const used = new Map<string, number>();
	for (const s of ahead) {
		for (const need of groceryNeeds([{ ...s, slot: "dinner", kind: "recipe", recipe_id: s.recipe_id, location: "home", kcal_est: null }], recipes)) {
			const h = have.get(need.ingredient_id);
			if (!h) continue;
			const total = (used.get(need.ingredient_id) ?? 0) + need.grams;
			used.set(need.ingredient_id, total);
			const f = out.get(need.ingredient_id) ?? { ingredient_id: need.ingredient_id, name: h.name, have_grams: Math.round(h.grams), need_grams: 0, runs_out_on: null, use_by: h.use_by };
			f.need_grams = Math.round(total);
			if (!f.runs_out_on && total > h.grams + 1) f.runs_out_on = s.date;
			out.set(need.ingredient_id, f);
		}
	}
	return [...out.values()].sort((a, b) => (a.runs_out_on ?? "9999").localeCompare(b.runs_out_on ?? "9999") || a.name.localeCompare(b.name));
}


/** Stock, what runs out this week, what expires soon, and the freezer buffer. */
export async function pantryStatus(db: D1Database, today: string, rules: Pick<MealRules, "freezer_buffer_portions">): Promise<PantryStatus> {
	const items = await listPantry(db);
	const ings = new Map(
		(
			await db
				.prepare(`SELECT id, unit, grams_per_unit FROM ingredients WHERE id IN (${items.map(() => "?").join(",") || "''"})`)
				.bind(...items.flatMap((i) => (i.ingredient_id ? [i.ingredient_id] : [])))
				.all<{ id: string; unit: PantryItem["unit"]; grams_per_unit: number | null }>()
		).results.map((i) => [i.id, i]),
	);
	const stock = items.flatMap((i) => {
		const ing = i.ingredient_id ? ings.get(i.ingredient_id) : undefined;
		const g = ing ? toGrams(ing, i.quantity, i.unit) : null;
		return i.ingredient_id && g != null ? [{ ingredient_id: i.ingredient_id, name: i.name, grams: g, use_by: i.use_by }] : [];
	});
	const weeks = [toWeekStart(today), toWeekStart(addDays(today, 7))];
	const plans = (await Promise.all(weeks.map((w) => getPlan(db, w)))).filter((p) => !!p);
	const slots = plans.flatMap((p) => p.slots);
	const recipes = await planRecipes(db, slots.flatMap((s) => (s.recipe_id ? [s.recipe_id] : [])));
	const { results: boxes } = await db
		.prepare("SELECT title, portions_left, use_by FROM batches WHERE storage = 'freezer' AND portions_left > 0 ORDER BY use_by")
		.all<{ title: string; portions_left: number; use_by: string | null }>();
	const portions = boxes.reduce((a, b) => a + b.portions_left, 0);
	return {
		items,
		forecast: forecast(stock, slots, recipes, today),
		expiring: items.filter((i) => i.use_by && i.use_by <= addDays(today, 2)),
		freezer: { portions, target: rules.freezer_buffer_portions, short_by: Math.max(0, rules.freezer_buffer_portions - portions), boxes },
	};
}
