import { describe, expect, it } from "vitest";
import { bmr, rateFor, suggestTargets } from "./energy";

const me = { weight_kg: 82, height_cm: 180, age: 30, sex: "male" as const, activity: "moderate" as const };

describe("energy", () => {
	it("computes BMR with Mifflin-St Jeor", () => {
		expect(bmr(me)).toBe(10 * 82 + 6.25 * 180 - 5 * 30 + 5);
		expect(bmr({ ...me, sex: "female" })).toBe(10 * 82 + 6.25 * 180 - 5 * 30 - 161);
	});
	it("sets a deficit for weight loss with high protein", () => {
		const s = suggestTargets({ ...me, rate_kg_per_week: -0.5 });
		const tdee = bmr(me) * 1.55;
		expect(s.tdee).toBe(Math.round(tdee));
		expect(s.kcal).toBe(Math.round((tdee - 550) / 50) * 50);
		expect(s.protein_g).toBe(165); // 2.0 g/kg, rounded to 5
		expect(s.rate_kg_per_week).toBe(-0.5);
		// Macros add up to roughly the calories
		expect(Math.abs(s.protein_g * 4 + s.carbs_g * 4 + s.fat_g * 9 - s.kcal)).toBeLessThan(40);
		expect(s.notes).toEqual([]);
	});
	it("caps aggressive deficits and surpluses", () => {
		const fast = suggestTargets({ ...me, rate_kg_per_week: -1.5 });
		expect(fast.kcal).toBeGreaterThanOrEqual(Math.round((fast.tdee * 0.75) / 50) * 50 - 50);
		expect(fast.rate_kg_per_week).toBeGreaterThan(-1.5);
		expect(fast.notes[0]).toMatch(/Capped the deficit/);
		const bulk = suggestTargets({ ...me, rate_kg_per_week: 1 });
		expect(bulk.kcal - bulk.tdee).toBeLessThanOrEqual(525);
		expect(bulk.notes[0]).toMatch(/surplus/);
	});
	it("adds a training-day target as carbs", () => {
		const s = suggestTargets({ ...me, rate_kg_per_week: 0, training_extra_kcal: 300 });
		expect(s.training).toEqual({ kcal: s.kcal + 300, carbs_g: s.carbs_g + 75 });
		expect(s.protein_g).toBe(130); // 1.6 g/kg when keeping weight
	});
	it("works out a weekly rate from a target weight and date", () => {
		expect(rateFor(82, 78, 56)).toBe(-0.5);
		expect(rateFor(82, 82, 0)).toBe(0);
	});
});
