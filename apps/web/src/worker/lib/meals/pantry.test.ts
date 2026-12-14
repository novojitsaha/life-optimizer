import { describe, expect, it } from "vitest";
import { forecast, locationFor, shelfDays, takenFrom } from "./pantry";
import { lineAmount, matchLine } from "./receipts";
import type { PlanRecipe } from "./planner";

const cand = (id: string, name: string, name_nl: string, unit: "g" | "piece" = "g", gpu: number | null = null) => ({ id, name, name_nl, unit, grams_per_unit: gpu, food_group: null });
const candidates = [cand("chicken", "Chicken breast raw", "Kipfilet rauw"), cand("egg", "Egg chicken raw", "Ei kippen- rauw", "piece", 55), cand("rice", "Rice white raw", "Rijst witte ongekookt"), cand("lettuce", "Lettuce romaine", "Sla romaine")];
const products = [
	{ id: "p1", name: "AH Kipfilet", ingredient_id: null, pack_grams: 500, pack_pieces: null, category: "Vlees" },
	{ id: "p2", name: "AH Scharrel eieren", ingredient_id: "egg", pack_grams: null, pack_pieces: 10, category: "Zuivel, eieren" },
];

describe("receipt lines", () => {
	it("matches through products and ingredient names", () => {
		expect(matchLine({ name: "AH KIPFILET" }, products, candidates)).toMatchObject({ product: { id: "p1" }, ingredient: { id: "chicken" } });
		expect(matchLine({ name: "AH SCHARREL EIEREN" }, products, candidates)).toMatchObject({ product: { id: "p2" }, ingredient: { id: "egg" } });
		expect(matchLine({ name: "AH PANDAN RIJST" }, products, candidates).ingredient?.id).toBe("rice");
		expect(matchLine({ name: "ROMEINSE SLA" }, products, candidates).ingredient?.id).toBe("lettuce");
		expect(matchLine({ name: "TANDPASTA" }, products, candidates)).toEqual({ product: null, ingredient: null });
	});

	it("works out amounts", () => {
		expect(lineAmount({ quantity: 2, weight_grams: null }, products[0], candidates[0])).toEqual({ quantity: 1000, unit: "g" });
		expect(lineAmount({ quantity: 1, weight_grams: 512 }, null, candidates[2])).toEqual({ quantity: 512, unit: "g" });
		expect(lineAmount({ quantity: 1, weight_grams: null }, products[1], candidates[1])).toEqual({ quantity: 10, unit: "piece" });
		expect(lineAmount({ quantity: 1, weight_grams: null }, null, candidates[2])).toBeNull();
		expect(lineAmount({ quantity: 1, weight_grams: null }, null, candidates[2], { grams_needed: 750, packs: null })).toEqual({ quantity: 750, unit: "g" });
	});
});

describe("pantry", () => {
	it("places and dates fresh food", () => {
		expect(locationFor("Vlees, kip, vis")).toBe("fridge");
		expect(locationFor("Diepvries")).toBe("freezer");
		expect(locationFor("Pasta, rijst")).toBe("pantry");
		expect(locationFor("Chicken breast raw")).toBe("fridge");
		expect(locationFor("Rice white raw")).toBe("pantry");
		expect(locationFor("Oat flakes")).toBe("pantry");
		expect(shelfDays("Vlees", "fridge")).toBe(3);
		expect(shelfDays("Pasta", "pantry")).toBeNull();
	});

	it("subtracts what was missing", () => expect(takenFrom([{ ingredient_id: "a", grams: 300 }, { ingredient_id: "b", grams: 50 }], [{ ingredient_id: "b", grams: 50 }])).toEqual([{ ingredient_id: "a", grams: 300 }]));

	it("forecasts the day stock runs out", () => {
		const r: PlanRecipe = {
			id: "r",
			title: "Rice bowl",
			servings: 1,
			total_minutes: 10,
			lunchbox_friendly: true,
			freezer_friendly: false,
			fridge_days: 2,
			per_portion: { kcal: 500, protein_g: 30, carbs_g: 60, fat_g: 10, fiber_g: 3 },
			ingredient_names: ["Rice"],
			ingredients: [{ ingredient_id: "rice", name: "Rice", grams: 100, optional: false, unit: "g", grams_per_unit: null, food_group: null }],
		};
		const slots = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-15"].map((date) => ({ date, kind: "recipe", recipe_id: "r", portions: 1 }));
		const f = forecast([{ ingredient_id: "rice", name: "Rice", grams: 250, use_by: null }], slots, new Map([["r", r]]), "2026-12-07");
		expect(f).toEqual([{ ingredient_id: "rice", name: "Rice", have_grams: 250, need_grams: 300, runs_out_on: "2026-12-09", use_by: null }]);
		expect(forecast([{ ingredient_id: "rice", name: "Rice", grams: 1000, use_by: null }], slots, new Map([["r", r]]), "2026-12-07")[0].runs_out_on).toBeNull();
	});
});
