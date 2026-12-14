import { describe, expect, it } from "vitest";
import { parseMealRules } from "@life-optimizer/shared/meals";
import { calendarHints, checkPlan, dayWarnings, groceryNeeds, officeDays, plannedTotals, weekDates, type PlanRecipe, type PlanSlot } from "./planner";

const tz = "Europe/Amsterdam";
const week = weekDates("2026-12-07");
const rules = parseMealRules(JSON.stringify({ office_lunch_days: [1, 3] }));

const bowl: PlanRecipe = {
	id: "bowl",
	title: "Chicken bowls",
	servings: 4,
	total_minutes: 40,
	lunchbox_friendly: true,
	freezer_friendly: false,
	fridge_days: 4,
	per_portion: { kcal: 520, protein_g: 50, carbs_g: 60, fat_g: 8, fiber_g: 5 },
	ingredient_names: ["Chicken breast raw", "Rice white raw", "Onion raw"],
	ingredients: [
		{ ingredient_id: "chicken", name: "Chicken breast raw", grams: 700, optional: false, unit: "g", grams_per_unit: null, food_group: "Meat" },
		{ ingredient_id: "rice", name: "Rice white raw", grams: 300, optional: false, unit: "g", grams_per_unit: null, food_group: "Cereals" },
		{ ingredient_id: "onion", name: "Onion raw", grams: 220, optional: false, unit: "piece", grams_per_unit: 110, food_group: "Vegetables" },
		{ ingredient_id: "chili", name: "Chili flakes", grams: 2, optional: true, unit: "g", grams_per_unit: null, food_group: null },
	],
};
const pasta: PlanRecipe = { ...bowl, id: "pasta", title: "Mushroom pasta", total_minutes: 75, lunchbox_friendly: false, ingredient_names: ["Pasta", "Mushrooms"], ingredients: [], per_portion: { kcal: 700, protein_g: 25, carbs_g: 90, fat_g: 20, fiber_g: 6 } };
const recipes = new Map([
	["bowl", bowl],
	["pasta", pasta],
]);
const slot = (date: string, s: PlanSlot["slot"], extra: Partial<PlanSlot> = {}): PlanSlot => ({ date, slot: s, kind: "recipe", recipe_id: "bowl", portions: 1, location: "home", kcal_est: null, ...extra });

describe("calendar hints", () => {
	it("finds dinners out, other meal-like events and trips", () => {
		const hints = calendarHints(
			[
				{ title: "Dinner with Sam", all_day: false, start: "2026-12-11T18:30:00.000Z", end: "2026-12-11T21:00:00.000Z" },
				{ title: "Team drinks", all_day: false, start: "2026-12-09T16:30:00.000Z", end: "2026-12-09T19:00:00.000Z" },
				{ title: "Gym", all_day: false, start: "2026-12-08T17:00:00.000Z", end: "2026-12-08T18:00:00.000Z" },
				{ title: "Weekend in Ghent", all_day: true, start: "2026-12-12", end: "2026-12-14" },
			],
			week,
			tz,
		);
		expect(hints.map((h) => `${h.date} ${h.slot} ${h.kind}`)).toEqual([
			"2026-12-09 dinner out",
			"2026-12-11 dinner out",
			"2026-12-12 breakfast away",
			"2026-12-12 lunch away",
			"2026-12-12 dinner away",
			"2026-12-13 breakfast away",
			"2026-12-13 lunch away",
			"2026-12-13 dinner away",
		]);
	});
	it("marks office lunch days", () => {
		expect(officeDays(week, rules)).toEqual(["2026-12-08", "2026-12-10"]);
	});
});

describe("plan totals and checks", () => {
	it("sums planned macros, counting eating out as an estimate", () => {
		const t = plannedTotals([slot("2026-12-07", "lunch"), slot("2026-12-07", "dinner", { portions: 1.5 }), slot("2026-12-08", "dinner", { kind: "out", recipe_id: null, kcal_est: 900 })], recipes);
		expect(t.get("2026-12-07")).toMatchObject({ kcal: 1300, protein_g: 125, estimated: false });
		expect(t.get("2026-12-08")).toMatchObject({ kcal: 900, estimated: true });
	});
	it("warns about repeats, prep time, fridge life, office lunches, allergies, dislikes and recent use", () => {
		const slots = [
			slot("2026-12-07", "lunch"),
			slot("2026-12-08", "lunch", { location: "office" }),
			slot("2026-12-09", "lunch"),
			slot("2026-12-10", "lunch"),
			slot("2026-12-11", "lunch"),
			slot("2026-12-08", "dinner", { recipe_id: "pasta", location: "office" }),
		];
		const w = checkPlan({ slots, recipes, rules, targets: new Map(), allergies: ["onion"], dislikes: ["mushroom"], lastPlanned: new Map([["pasta", "2026-12-01"]]), weekStart: "2026-12-07" }).map((x) => x.message);
		expect(w).toContain('"Chicken bowls" is planned 5 times; one batch covers at most 4 meals, so it needs 2 cook sessions (or swap some meals).');
		expect(w.some((m) => m.includes("spans"))).toBe(false); // already split by the repeat warning
		expect(w).toContain('"Mushroom pasta" takes 75 min; the batch limit is 60.');
		expect(w).toContain('"Mushroom pasta" is for an office lunch but isn\'t marked lunchbox-friendly.');
		expect(w.some((m) => m.includes("onion") && m.includes("allergy"))).toBe(true);
		expect(w.some((m) => m.includes("contains mushroom") && m.includes("dislikes"))).toBe(true);
		expect(w).toContain('"Mushroom pasta" was planned on 2026-12-01, within 14 days.');
	});
	it("checks fridge life of a batch and treats single portions as fresh meals", () => {
		const oats: PlanRecipe = { ...bowl, id: "oats", title: "Oats", servings: 1, total_minutes: 5 };
		const rs = new Map([...recipes, ["oats", oats]]);
		const slots = ["2026-12-07", "2026-12-08", "2026-12-11"].map((d) => slot(d, "dinner")).concat(["07", "08", "09", "10", "11", "12"].map((d) => slot(`2026-12-${d}`, "breakfast", { recipe_id: "oats" })));
		const w = checkPlan({ slots, recipes: rs, rules, targets: new Map(), allergies: [], dislikes: [], weekStart: "2026-12-07" }).map((x) => x.message);
		expect(w).toEqual(['"Chicken bowls" spans 5 days but keeps 4 in the fridge and doesn\'t freeze well: cook it twice or swap a day.']);
	});
	it("exempts favourites from the repeat rule", () => {
		const w = checkPlan({ slots: [slot("2026-12-07", "dinner", { recipe_id: "pasta" })], recipes, rules, targets: new Map(), allergies: [], dislikes: [], lastPlanned: new Map([["pasta", "2026-12-01"]]), favourites: new Set(["pasta"]), weekStart: "2026-12-07" });
		expect(w.some((x) => x.message.includes("within"))).toBe(false);
	});
	it("flags days off target", () => {
		const target = { kcal: 2300, protein_g: 165, carbs_g: 250, fat_g: 65, fiber_g: 30 };
		const totals = plannedTotals([slot("2026-12-07", "lunch"), slot("2026-12-07", "dinner")], recipes);
		const w = dayWarnings(totals, new Map([["2026-12-07", target], ["2026-12-08", target]]));
		expect(w.map((x) => `${x.date}: ${x.message}`)).toEqual(["2026-12-07: 1040 kcal planned vs 2300 target (-1260).", "2026-12-07: 100 g protein planned vs 165 g target.", "2026-12-08: Nothing planned."]);
	});
});

describe("grocery needs", () => {
	it("scales recipes by portions, skips optional items, rounds pieces and subtracts the pantry", () => {
		const slots = [slot("2026-12-07", "lunch"), slot("2026-12-08", "lunch"), slot("2026-12-09", "lunch"), slot("2026-12-10", "lunch", { portions: 2 }), slot("2026-12-11", "dinner", { kind: "out", recipe_id: null })];
		const needs = groceryNeeds(slots, recipes, new Map([["rice", 500]]));
		// 5 portions of a 4-serving recipe: ×1.25
		expect(needs.find((n) => n.ingredient_id === "chicken")).toMatchObject({ grams: 875, from_pantry: 0, section: "Meat" });
		expect(needs.find((n) => n.ingredient_id === "onion")).toMatchObject({ grams: 275, pieces: 3 });
		expect(needs.find((n) => n.ingredient_id === "rice")).toBeUndefined(); // 375 g needed, 500 g at home
		expect(needs.find((n) => n.ingredient_id === "chili")).toBeUndefined();
	});
});
