// Calories and macros, always computed from ingredient amounts and per-100 g
// values (NEVO, Open Food Facts or user data), never taken from a model's guess.
import type { Ingredient, Macros } from "../../../shared/meals";

export const ZERO: Macros = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };

const r1 = (n: number) => Math.round(n * 10) / 10;

export const roundMacros = (m: Macros): Macros => ({
	kcal: Math.round(m.kcal),
	protein_g: r1(m.protein_g),
	carbs_g: r1(m.carbs_g),
	fat_g: r1(m.fat_g),
	fiber_g: r1(m.fiber_g),
});

export const addMacros = (a: Macros, b: Macros): Macros => ({
	kcal: a.kcal + b.kcal,
	protein_g: a.protein_g + b.protein_g,
	carbs_g: a.carbs_g + b.carbs_g,
	fat_g: a.fat_g + b.fat_g,
	fiber_g: a.fiber_g + b.fiber_g,
});

export const scaleMacros = (m: Macros, f: number): Macros => ({
	kcal: m.kcal * f,
	protein_g: m.protein_g * f,
	carbs_g: m.carbs_g * f,
	fat_g: m.fat_g * f,
	fiber_g: m.fiber_g * f,
});

/** Energy from macros with the EU factors: 4 kcal/g protein and carbs, 9 fat, 2 fibre. */
export const atwaterKcal = (protein: number, carbs: number, fat: number, fiber = 0) => 4 * protein + 4 * carbs + 9 * fat + 2 * fiber;

type Per100 = Pick<Ingredient, "kcal_100g" | "protein_100g" | "carbs_100g" | "fat_100g" | "fiber_100g">;

/**
 * Macros for `grams` of a food. Missing macros count as 0 and set `complete`
 * false; missing kcal is derived from the macros when they are all known.
 */
export function macrosFor(food: Per100, grams: number): Macros & { complete: boolean } {
	const { protein_100g: p, carbs_100g: c, fat_100g: f, fiber_100g: fib } = food;
	const macrosKnown = p != null && c != null && f != null;
	const kcal100 = food.kcal_100g ?? (macrosKnown ? atwaterKcal(p, c, f, fib ?? 0) : null);
	const k = grams / 100;
	return {
		kcal: (kcal100 ?? 0) * k,
		protein_g: (p ?? 0) * k,
		carbs_g: (c ?? 0) * k,
		fat_g: (f ?? 0) * k,
		fiber_g: (fib ?? 0) * k,
		complete: kcal100 != null && macrosKnown,
	};
}

/** Grams for an amount in the ingredient's own unit (pieces use grams_per_unit; ml counts as g). */
export function toGrams(food: Pick<Ingredient, "unit" | "grams_per_unit">, amount: number, unit: "g" | "ml" | "piece" = food.unit): number | null {
	if (unit === "g" || unit === "ml") return amount;
	return food.grams_per_unit ? amount * food.grams_per_unit : null;
}

export interface RecipeLine {
	grams: number;
	optional?: boolean | number;
	ingredient: Per100 & Pick<Ingredient, "name">;
}

export interface RecipeMacros {
	total: Macros;
	per_portion: Macros;
	/** Raw weight of all ingredients. */
	total_grams: number;
	/** Ingredients without full nutrition data (counted as 0 where unknown). */
	incomplete: string[];
}

/** Totals and per-portion macros for a recipe. Optional ingredients are left out. */
export function recipeMacros(lines: RecipeLine[], servings: number): RecipeMacros {
	let total = ZERO;
	let grams = 0;
	const incomplete: string[] = [];
	for (const l of lines) {
		if (l.optional) continue;
		const m = macrosFor(l.ingredient, l.grams);
		if (!m.complete) incomplete.push(l.ingredient.name);
		total = addMacros(total, m);
		grams += l.grams;
	}
	const n = servings > 0 ? servings : 1;
	return { total: roundMacros(total), per_portion: roundMacros(scaleMacros(total, 1 / n)), total_grams: Math.round(grams), incomplete };
}

/**
 * Split a cooked batch into equal portions. With the cooked weight (pot
 * weighed after cooking, minus the pot) the portion weight is what goes in
 * each box; without it, the raw ingredient weight is used.
 */
export function portionPlan(total: Macros, rawGrams: number, portions: number, cookedGrams?: number | null) {
	const n = Math.max(1, Math.round(portions));
	const weight = cookedGrams && cookedGrams > 0 ? cookedGrams : rawGrams;
	return {
		portions: n,
		grams_per_portion: Math.round(weight / n),
		weighed: !!(cookedGrams && cookedGrams > 0),
		per_portion: roundMacros(scaleMacros(total, 1 / n)),
	};
}

/**
 * How many portions a recipe should make so each fits a calorie budget per
 * meal: never fewer than `min`, rounded to whole portions.
 */
export function portionsForBudget(totalKcal: number, kcalPerMeal: number, min = 1): number {
	if (kcalPerMeal <= 0) return min;
	return Math.max(min, Math.round(totalKcal / kcalPerMeal));
}
