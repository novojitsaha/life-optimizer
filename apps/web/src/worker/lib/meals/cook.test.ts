import { describe, expect, it } from "vitest";
import { batchItems, placeSession, planSessions, sessionMinutes, sessionNotes, timeline } from "./cook";
import type { PlanRecipe, PlanSlot } from "./planner";

const recipe = (id: string, over: Partial<PlanRecipe> = {}): PlanRecipe => ({
	id,
	title: id,
	servings: 4,
	total_minutes: 40,
	lunchbox_friendly: true,
	freezer_friendly: true,
	fridge_days: 4,
	per_portion: { kcal: 600, protein_g: 40, carbs_g: 60, fat_g: 20, fiber_g: 8 },
	ingredient_names: [],
	ingredients: [],
	...over,
});
const slot = (date: string, recipe_id: string, s: PlanSlot["slot"] = "dinner"): PlanSlot => ({ date, slot: s, kind: "recipe", recipe_id, portions: 1, location: "home", kcal_est: null });

// Week of Monday 2026-12-07.
const W = "2026-12-07";
const recipes = new Map([
	["chili", recipe("chili", { total_minutes: 60 })],
	["curry", recipe("curry", { total_minutes: 45 })],
	["oats", recipe("oats", { servings: 1, total_minutes: 5 })],
	["salad", recipe("salad", { servings: 2, freezer_friendly: false, fridge_days: 2 })],
]);
const slots = [
	slot("2026-12-07", "chili"),
	slot("2026-12-08", "chili"),
	slot("2026-12-09", "chili"),
	slot("2026-12-08", "chili", "lunch"),
	slot("2026-12-10", "curry"),
	slot("2026-12-11", "curry"),
	slot("2026-12-13", "curry"),
	slot("2026-12-07", "oats", "breakfast"),
];

describe("cook sessions", () => {
	it("picks batch recipes, not single-serving ones planned once", () => {
		const items = batchItems(slots, recipes);
		expect(items.map((i) => [i.recipe_id, i.portions, i.first_use, i.last_use])).toEqual([
			["chili", 4, "2026-12-07", "2026-12-09"],
			["curry", 3, "2026-12-10", "2026-12-13"],
		]);
	});

	it("overlaps recipes in a session", () => {
		expect(sessionMinutes([{ minutes: 60 }, { minutes: 40 }])).toBe(105);
		expect(sessionMinutes([])).toBe(0);
	});

	it("splits the week over two sessions, the day before each part", () => {
		const s = planSessions(W, batchItems(slots, recipes), recipes, slots, { cook_sessions_per_week: 2, fridge_days_max: 4 });
		expect(s.map((x) => [x.date, x.start_time, x.items.map((i) => i.recipe_id)])).toEqual([
			["2026-12-06", "15:00", ["chili"]],
			["2026-12-09", "18:30", ["curry"]],
		]);
	});

	it("freezes portions eaten after the fridge limit", () => {
		const s = planSessions(W, batchItems(slots, recipes), recipes, slots, { cook_sessions_per_week: 1, fridge_days_max: 4 });
		expect(s).toHaveLength(1);
		const curry = s[0].items.find((i) => i.recipe_id === "curry")!;
		// Cooked Sunday 6th, fridge until the 10th: the 11th and 13th are frozen.
		expect(curry.freeze).toBe(2);
		expect(sessionNotes(s[0])).toContain("freeze 2");
	});

	it("cooks a whole-week recipe again in the later session instead of freezing", () => {
		const sl = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"].map((d) => slot(d, "chili"));
		const s = planSessions(W, batchItems(sl, recipes), recipes, sl, { cook_sessions_per_week: 2, fridge_days_max: 4 });
		expect(s.map((x) => [x.date, x.items[0].portions, x.items[0].freeze, x.items[0].first_use])).toEqual([
			["2026-12-06", 4, 0, "2026-12-07"],
			["2026-12-09", 3, 0, "2026-12-11"],
		]);
	});

	it("flags late portions of a recipe that doesn't freeze", () => {
		const sl = [slot("2026-12-07", "salad"), slot("2026-12-10", "salad")];
		const s = planSessions(W, batchItems(sl, recipes), recipes, sl, { cook_sessions_per_week: 1, fridge_days_max: 4 });
		expect(s[0].items[0].freeze).toBe(0);
		expect(s[0].notes[0]).toMatch(/doesn't freeze/);
	});

	it("moves a session off a day away and past busy blocks", () => {
		const s = planSessions(W, batchItems(slots, recipes), recipes, slots, { cook_sessions_per_week: 2, fridge_days_max: 4 }, {
			away: new Set(["2026-12-06"]),
			busy: [{ date: "2026-12-09", from: "18:00", to: "19:10", title: "Gym" }],
		});
		expect(s[0].date).toBe("2026-12-05");
		expect(s[1].start_time).toBe("19:15");
	});

	it("uses sessions the user chose", () => {
		const s = planSessions(W, batchItems(slots, recipes), recipes, slots, { cook_sessions_per_week: 2, fridge_days_max: 4 }, { sessions: [{ date: "2026-12-06", start_time: "11:00", recipe_ids: ["curry"] }] });
		expect(s).toHaveLength(1);
		expect(s[0].start_time).toBe("11:00");
		expect(s[0].items.map((i) => i.recipe_id).sort()).toEqual(["chili", "curry"]);
	});

	it("returns null when the evening is full", () => expect(placeSession("2026-12-08", 120, [{ date: "2026-12-08", from: "17:00", to: "20:30", title: "x" }])).toBeNull());

	it("staggers the timeline so all finish before boxing up", () => {
		const t = timeline(
			[
				{ recipe_id: "a", title: "a", portions: 4, freeze: 0, minutes: 60, start_offset: 0, first_use: "", last_use: "" },
				{ recipe_id: "b", title: "b", portions: 4, freeze: 0, minutes: 40, start_offset: 0, first_use: "", last_use: "" },
			],
			105,
		);
		expect(t.map((i) => [i.recipe_id, i.start_offset])).toEqual([
			["a", 0],
			["b", 30],
		]);
		expect(t.every((i) => i.start_offset + i.minutes <= 90)).toBe(true);
	});
});
