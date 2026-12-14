// Weekly meal planning rules as pure functions: which slots the calendar
// already fills (dinner out, trips), office lunches, planned totals per day,
// plan checks against the user's rules, and the grocery needs of a plan.
import type { CalendarHint, Macros, MealRules, MealSlot, NutritionTarget, PlanSlot, PlanWarning } from "@life-optimizer/shared/meals";

export type { CalendarHint, PlanSlot, PlanWarning };
import { addDays, utcToWall, weekdayIndex } from "../life/dates";
import { ZERO, addMacros, roundMacros, scaleMacros } from "./macros";

export const SLOT_ORDER: Record<MealSlot, number> = { breakfast: 0, lunch: 1, snack: 2, dinner: 3 };

/** Local time windows (HH:MM) in which an event means the meal is eaten elsewhere. */
const WINDOWS: Record<Exclude<MealSlot, "snack">, [string, string]> = {
	breakfast: ["06:00", "10:30"],
	lunch: ["11:30", "14:30"],
	dinner: ["17:30", "22:00"],
};

const NAMED = {
	breakfast: /\b(breakfast|ontbijt|brunch)\b/i,
	lunch: /\b(lunch|brunch)\b/i,
	dinner: /\b(dinner|diner|avondeten|etentje)\b/i,
};
const MEAL_WORDS = /\b(dinner|diner|lunch|brunch|breakfast|ontbijt|restaurant|eten|etentje|bbq|barbecue|drinks|borrel|party|feest|birthday|verjaardag|date)\b/i;
const AWAY_WORDS = /\b(trip|travel|flight|vlucht|vacation|holiday|vakantie|weekend in|weekend away|away|conference|festival)\b/i;

export const weekDates = (weekStart: string) => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

interface Occ {
	title: string;
	all_day: boolean;
	start: string;
	end: string;
}

/**
 * Meals the calendar suggests won't be eaten at home: a meal-like event that
 * overlaps a meal window, or an all-day trip (every slot of each day).
 */
export function calendarHints(occurrences: Occ[], dates: string[], tz: string): CalendarHint[] {
	const out = new Map<string, CalendarHint>();
	const put = (h: CalendarHint) => {
		const k = `${h.date}|${h.slot}`;
		if (!out.has(k)) out.set(k, h);
	};
	for (const o of occurrences) {
		if (o.all_day) {
			if (!AWAY_WORDS.test(o.title)) continue;
			for (const d of dates) if (d >= o.start && d < o.end) for (const s of ["breakfast", "lunch", "dinner"] as const) put({ date: d, slot: s, reason: o.title, kind: "away" });
			continue;
		}
		const start = utcToWall(o.start, tz);
		const end = utcToWall(o.end, tz);
		const day = start.slice(0, 10);
		if (!dates.includes(day)) continue;
		const away = AWAY_WORDS.test(o.title);
		if (!away && !MEAL_WORDS.test(o.title)) continue;
		const from = start.slice(11, 16);
		const to = end.slice(0, 10) > day ? "23:59" : end.slice(11, 16);
		// A named meal ("Dinner with Sam") counts for that meal; other meal-like
		// events (restaurant, drinks, party) and trips count for every window they overlap.
		const named = (Object.keys(NAMED) as (keyof typeof NAMED)[]).filter((k) => NAMED[k].test(o.title));
		for (const [slot, [ws, we]] of Object.entries(WINDOWS) as [Exclude<MealSlot, "snack">, [string, string]][]) {
			const overlaps = from < we && to > ws;
			const hit = !away && named.length ? named.includes(slot) : overlaps;
			if (hit) put({ date: day, slot, reason: o.title, kind: away ? "away" : "out" });
		}
	}
	return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
}

/** Lunch at the office on these dates (rules.office_lunch_days: 0 = Monday). */
export const officeDays = (dates: string[], rules: Pick<MealRules, "office_lunch_days">) => dates.filter((d) => rules.office_lunch_days.includes(weekdayIndex(d)));

// ---------------------------------------------------------------------------
// Plan totals and checks

export interface PlanRecipe {
	id: string;
	title: string;
	servings: number;
	total_minutes: number | null;
	lunchbox_friendly: boolean;
	freezer_friendly: boolean;
	fridge_days: number | null;
	per_portion: Macros;
	ingredient_names: string[];
	/** Ingredients with grams for the whole recipe (servings). */
	ingredients: { ingredient_id: string; name: string; grams: number; optional: boolean; unit: "g" | "ml" | "piece"; grams_per_unit: number | null; food_group: string | null }[];
}

/** Planned macros per date. Out-of-home meals count their kcal estimate (macros unknown). */
export function plannedTotals(slots: PlanSlot[], recipes: Map<string, PlanRecipe>, batches: Map<string, Macros> = new Map()): Map<string, Macros & { estimated: boolean }> {
	const out = new Map<string, Macros & { estimated: boolean }>();
	for (const s of slots) {
		const cur = out.get(s.date) ?? { ...ZERO, estimated: false };
		let add: Macros = ZERO;
		let est = false;
		if (s.kind === "recipe" && s.recipe_id && recipes.has(s.recipe_id)) add = scaleMacros(recipes.get(s.recipe_id)!.per_portion, s.portions);
		else if (s.kind === "batch" && s.batch_id && batches.has(s.batch_id)) add = scaleMacros(batches.get(s.batch_id)!, s.portions);
		else if (s.kind === "out" && s.kcal_est) {
			add = { ...ZERO, kcal: s.kcal_est };
			est = true;
		}
		out.set(s.date, { ...addMacros(cur, add), estimated: cur.estimated || est });
	}
	for (const [d, m] of out) out.set(d, { ...roundMacros(m), estimated: m.estimated });
	return out;
}

export interface CheckInput {
	slots: PlanSlot[];
	recipes: Map<string, PlanRecipe>;
	rules: MealRules;
	/** Target per date. */
	targets: Map<string, NutritionTarget | null>;
	allergies: string[];
	dislikes: string[];
	/** Recipe id → last date it was planned before this week. */
	lastPlanned?: Map<string, string>;
	/** Recipe ids the user rated 5 (exempt from the repeat rule). */
	favourites?: Set<string>;
	weekStart: string;
}

const mentions = (names: string[], words: string[]) => words.filter((w) => w.trim() && names.some((n) => n.toLowerCase().includes(w.toLowerCase().trim())));

/** Checks a plan against the rules. Warnings, not errors: the user decides. */
export function checkPlan(p: CheckInput): PlanWarning[] {
	const w: PlanWarning[] = [];
	const portions = new Map<string, { dates: string[]; count: number }>();
	for (const s of p.slots) {
		if (s.kind !== "recipe" || !s.recipe_id) continue;
		const r = p.recipes.get(s.recipe_id);
		if (!r) {
			w.push({ date: s.date, slot: s.slot, message: "Unknown recipe." });
			continue;
		}
		const e = portions.get(r.id) ?? { dates: [], count: 0 };
		e.dates.push(s.date);
		e.count += s.portions;
		portions.set(r.id, e);
		if (s.location === "office" && !r.lunchbox_friendly) w.push({ date: s.date, slot: s.slot, recipe: r.title, message: `"${r.title}" is for an office lunch but isn't marked lunchbox-friendly.` });
		const bad = mentions(r.ingredient_names, p.allergies);
		if (bad.length) w.push({ date: s.date, slot: s.slot, recipe: r.title, message: `"${r.title}" contains ${bad.join(", ")} (allergy).` });
		const meh = mentions(r.ingredient_names, p.dislikes);
		if (meh.length) w.push({ date: s.date, slot: s.slot, recipe: r.title, message: `"${r.title}" contains ${meh.join(", ")}, which the user dislikes.` });
	}
	for (const [id, e] of portions) {
		const r = p.recipes.get(id)!;
		const meals = e.dates.length;
		// A recipe that makes several portions is a batch (cooked once, eaten over
		// days); a single-portion recipe is made fresh each time.
		const batch = r.servings > 1;
		const limit = batch ? p.rules.batch_max_minutes : p.rules.quick_max_minutes;
		if (r.total_minutes != null && r.total_minutes > limit) w.push({ recipe: r.title, message: `"${r.title}" takes ${r.total_minutes} min; the ${batch ? "batch" : "quick meal"} limit is ${limit}.` });
		if (batch && meals > p.rules.batch_repeat_max) w.push({ recipe: r.title, message: `"${r.title}" is planned ${meals} times; one batch covers at most ${p.rules.batch_repeat_max} meals, so it needs ${Math.ceil(meals / p.rules.batch_repeat_max)} cook sessions (or swap some meals).` });
		const sorted = [...e.dates].sort();
		const span = (Date.parse(sorted[sorted.length - 1]) - Date.parse(sorted[0])) / 86_400_000;
		const fridge = Math.min(r.fridge_days ?? p.rules.fridge_days_max, p.rules.fridge_days_max);
		if (batch && meals <= p.rules.batch_repeat_max && span >= fridge && !r.freezer_friendly) w.push({ recipe: r.title, message: `"${r.title}" spans ${span + 1} days but keeps ${fridge} in the fridge and doesn't freeze well: cook it twice or swap a day.` });
		const last = p.lastPlanned?.get(id);
		if (last && !p.favourites?.has(id) && (Date.parse(p.weekStart) - Date.parse(last)) / 86_400_000 < p.rules.recipe_repeat_days) w.push({ recipe: r.title, message: `"${r.title}" was planned on ${last}, within ${p.rules.recipe_repeat_days} days.` });
	}
	return w;
}

/** Days whose planned kcal or protein is off target by more than `tolerance`. */
export function dayWarnings(totals: Map<string, Macros & { estimated: boolean }>, targets: Map<string, NutritionTarget | null>, tolerance = 0.1): PlanWarning[] {
	const w: PlanWarning[] = [];
	for (const [date, t] of targets) {
		if (!t) continue;
		const m = totals.get(date);
		if (!m) {
			w.push({ date, message: "Nothing planned." });
			continue;
		}
		const diff = m.kcal - t.kcal;
		if (Math.abs(diff) > t.kcal * tolerance) w.push({ date, message: `${Math.round(m.kcal)} kcal planned vs ${t.kcal} target (${diff > 0 ? "+" : ""}${Math.round(diff)})${m.estimated ? ", including an estimate for eating out" : ""}.` });
		if (!m.estimated && m.protein_g < t.protein_g * (1 - tolerance)) w.push({ date, message: `${Math.round(m.protein_g)} g protein planned vs ${t.protein_g} g target.` });
	}
	return w;
}

// ---------------------------------------------------------------------------
// Grocery needs

export interface GroceryNeed {
	ingredient_id: string;
	name: string;
	grams: number;
	/** For counted foods: pieces needed (rounded up). */
	pieces: number | null;
	section: string | null;
	/** Grams already in the pantry and used for this plan. */
	from_pantry: number;
}

/**
 * Everything the plan's recipe slots need, scaled by portions/servings,
 * minus what the pantry already holds. Optional ingredients are left out.
 */
export function groceryNeeds(slots: PlanSlot[], recipes: Map<string, PlanRecipe>, pantryGrams: Map<string, number> = new Map()): GroceryNeed[] {
	const need = new Map<string, Omit<GroceryNeed, "from_pantry" | "pieces"> & { unit: string; gpu: number | null }>();
	for (const s of slots) {
		if (s.kind !== "recipe" || !s.recipe_id) continue;
		const r = recipes.get(s.recipe_id);
		if (!r) continue;
		const f = s.portions / (r.servings || 1);
		for (const i of r.ingredients) {
			if (i.optional) continue;
			const cur = need.get(i.ingredient_id) ?? { ingredient_id: i.ingredient_id, name: i.name, grams: 0, section: i.food_group, unit: i.unit, gpu: i.grams_per_unit };
			cur.grams += i.grams * f;
			need.set(i.ingredient_id, cur);
		}
	}
	const out: GroceryNeed[] = [];
	for (const n of need.values()) {
		const have = Math.min(pantryGrams.get(n.ingredient_id) ?? 0, n.grams);
		const grams = Math.round(n.grams - have);
		if (grams <= 0) continue;
		out.push({ ingredient_id: n.ingredient_id, name: n.name, grams, pieces: n.unit === "piece" && n.gpu ? Math.ceil(grams / n.gpu) : null, section: n.section, from_pantry: Math.round(have) });
	}
	return out.sort((a, b) => (a.section ?? "~").localeCompare(b.section ?? "~") || a.name.localeCompare(b.name));
}
