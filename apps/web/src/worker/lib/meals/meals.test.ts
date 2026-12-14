import { describe, expect, it } from "vitest";
import { parseMealRules } from "@life-optimizer/shared/meals";
import { progress } from "../life/goals";
import { atwaterKcal, macrosFor, portionPlan, portionsForBudget, recipeMacros, toGrams } from "./macros";
import { columnIndex, detectDelimiter, nevoSql, parseNevo, parseNumber, processedHint, splitLine } from "./nevo";
import { dayTotals, nutritionValue, onTarget, remaining, targetFor } from "./nutrition";

const chicken = { name: "Chicken thigh, raw", kcal_100g: 160, protein_100g: 19, carbs_100g: 0, fat_100g: 9, fiber_100g: 0 };
const rice = { name: "Rice, raw", kcal_100g: 350, protein_100g: 7, carbs_100g: 78, fat_100g: 0.6, fiber_100g: 1.4 };
const broccoli = { name: "Broccoli", kcal_100g: 34, protein_100g: 2.8, carbs_100g: 4, fat_100g: 0.4, fiber_100g: 2.6 };

describe("macros", () => {
	it("scales per-100 g values", () => {
		expect(macrosFor(chicken, 250)).toMatchObject({ kcal: 400, protein_g: 47.5, fat_g: 22.5, complete: true });
	});
	it("derives kcal from macros when it is missing", () => {
		const m = macrosFor({ ...chicken, kcal_100g: null }, 100);
		expect(m.kcal).toBe(atwaterKcal(19, 0, 9));
		expect(m.complete).toBe(true);
	});
	it("flags foods without full data", () => {
		const m = macrosFor({ ...chicken, kcal_100g: null, fat_100g: null }, 100);
		expect(m.complete).toBe(false);
		expect(m.kcal).toBe(0);
	});
	it("converts pieces to grams", () => {
		expect(toGrams({ unit: "piece", grams_per_unit: 60 }, 2)).toBe(120);
		expect(toGrams({ unit: "piece", grams_per_unit: null }, 2)).toBeNull();
		expect(toGrams({ unit: "g", grams_per_unit: null }, 150)).toBe(150);
	});
	it("totals a recipe and splits it per portion, skipping optional lines", () => {
		const r = recipeMacros(
			[
				{ grams: 600, ingredient: chicken },
				{ grams: 300, ingredient: rice },
				{ grams: 400, ingredient: broccoli },
				{ grams: 50, optional: true, ingredient: { ...rice, name: "Extra" } },
			],
			4,
		);
		expect(r.total.kcal).toBe(960 + 1050 + 136);
		expect(r.per_portion.kcal).toBe(Math.round(2146 / 4));
		expect(r.per_portion.protein_g).toBe(Math.round(((114 + 21 + 11.2) / 4) * 10) / 10);
		expect(r.total_grams).toBe(1300);
		expect(r.incomplete).toEqual([]);
	});
	it("portions by cooked weight when weighed", () => {
		const total = { kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 60, fiber_g: 20 };
		expect(portionPlan(total, 1300, 4, 1680)).toMatchObject({ portions: 4, grams_per_portion: 420, weighed: true, per_portion: { kcal: 500 } });
		expect(portionPlan(total, 1300, 4)).toMatchObject({ grams_per_portion: 325, weighed: false });
	});
	it("picks a portion count for a per-meal budget", () => {
		expect(portionsForBudget(2146, 550)).toBe(4);
		expect(portionsForBudget(300, 550, 1)).toBe(1);
	});
});

describe("meal rules", () => {
	it("fills defaults and keeps valid fields when others are invalid", () => {
		expect(parseMealRules(null)).toMatchObject({ batch_max_minutes: 60, quick_max_minutes: 20, cook_sessions_per_week: 2, prefer_fresh: true });
		const r = parseMealRules(JSON.stringify({ cook_sessions_per_week: 3, batch_max_minutes: "lots", office_lunch_days: [0, 2] }));
		expect(r.cook_sessions_per_week).toBe(3);
		expect(r.batch_max_minutes).toBe(60);
		expect(r.office_lunch_days).toEqual([0, 2]);
		expect(parseMealRules("{not json")).toMatchObject({ batch_repeat_max: 4 });
	});
});

describe("nutrition", () => {
	const targets = [
		{ valid_from: "2026-11-01", day_type: "default" as const, kcal: 2200, protein_g: 150, carbs_g: 220, fat_g: 70, fiber_g: 30 },
		{ valid_from: "2026-12-01", day_type: "default" as const, kcal: 2000, protein_g: 160, carbs_g: 180, fat_g: 65, fiber_g: 30 },
		{ valid_from: "2026-12-01", day_type: "training" as const, kcal: 2300, protein_g: 160, carbs_g: 250, fat_g: 65, fiber_g: 30 },
	];
	const log = (date: string, kcal: number, protein: number, status: "eaten" | "skipped" = "eaten") => ({ date, status, kcal, protein_g: protein, carbs_g: 0, fat_g: 0, fiber_g: 0 });

	it("picks the target valid on a date, with training overrides", () => {
		expect(targetFor("2026-11-15", targets)?.kcal).toBe(2200);
		expect(targetFor("2026-12-03", targets)?.kcal).toBe(2000);
		expect(targetFor("2026-12-03", targets, "training")?.kcal).toBe(2300);
		expect(targetFor("2026-11-15", targets, "training")?.kcal).toBe(2200);
		expect(targetFor("2026-10-01", targets)).toBeNull();
	});
	it("totals eaten meals per day", () => {
		const d = dayTotals([log("2026-12-01", 500, 40), log("2026-12-01", 700, 50), log("2026-12-01", 900, 60, "skipped")]);
		expect(d.get("2026-12-01")).toMatchObject({ kcal: 1200, protein_g: 90 });
	});
	it("judges a day on target and what remains", () => {
		const t = targetFor("2026-12-03", targets)!;
		expect(onTarget({ kcal: 2150, protein_g: 150, carbs_g: 0, fat_g: 0, fiber_g: 0 }, t)).toBe(true);
		expect(onTarget({ kcal: 2300, protein_g: 170, carbs_g: 0, fat_g: 0, fiber_g: 0 }, t)).toBe(false);
		expect(onTarget({ kcal: 2000, protein_g: 120, carbs_g: 0, fat_g: 0, fiber_g: 0 }, t)).toBe(false);
		expect(remaining({ kcal: 1500, protein_g: 100, carbs_g: 150, fat_g: 40, fiber_g: 10 }, t)).toMatchObject({ kcal: 500, protein_g: 60 });
	});

	const logs = [
		// week of Nov 30: two days on target, one over
		log("2026-11-30", 2200, 150),
		log("2026-12-01", 2000, 160),
		log("2026-12-02", 2600, 160),
		// week of Dec 7: one day on target
		log("2026-12-07", 1950, 155),
	];
	const goal = { start_date: "2026-11-30", target_date: null };

	it("counts days on target per week", () => {
		const v = nutritionValue(goal, { measure: "days_on_target", per: "week", tolerance: 0.1 }, logs, targets, "2026-12-08");
		expect(v.weeks).toEqual([
			{ week: "2026-11-30", value: 2 },
			{ week: "2026-12-07", value: 1 },
		]);
		expect(v.value).toBe(1);
		expect(v.as_of).toBe("2026-12-08");
	});
	it("averages over the goal period and ignores days after today", () => {
		const v = nutritionValue(goal, { measure: "avg_protein", per: "goal_period", tolerance: 0.1 }, logs, targets, "2026-12-02");
		expect(v.value).toBe(Math.round(((150 + 160 + 160) / 3) * 10) / 10);
		expect(v.as_of).toBe("2026-12-02");
	});
	it("returns no value before any meal is logged", () => {
		expect(nutritionValue(goal, { measure: "avg_kcal", per: "week", tolerance: 0.1 }, [], targets, "2026-12-08")).toEqual({ value: null, as_of: null, weeks: [] });
	});
	it("judges weekly nutrition goals against the target directly", () => {
		const g = {
			metric: "nutrition" as const,
			direction: "at_least" as const,
			baseline_value: 0,
			target_value: 5,
			aggregate: "latest" as const,
			start_date: "2026-11-30",
			target_date: "2027-03-01",
			status: "active" as const,
			finance_rule: null,
			nutrition_rule: JSON.stringify({ measure: "days_on_target", per: "week" }),
		};
		expect(progress(g, 5, "2026-12-06", "2026-12-06")).toMatchObject({ pace: "on_track", fraction: 1, expected: null });
		expect(progress(g, 2, "2026-12-06", "2026-12-06").pace).toBe("behind");
	});
});

describe("NEVO import", () => {
	const header = "Voedingsmiddelgroep|Food group|NEVO-code|Voedingsmiddelnaam/Dutch food name|Engelse naam/Food name|Hoeveelheid/Quantity|ENERCJ (kJ)|ENERCC (kcal)|PROT (g)|FAT (g)|CHO (g)|SUGAR (g)|FIBT (g)";
	const file = [
		header,
		"Groente|Vegetables|123|Broccoli rauw|Broccoli raw|per 100g|142|34|2,8|0,4|4|1,5|2,6",
		'Vleeswaren|Meat products|456|"Ham, gekookt"|"Ham, boiled"|per 100g|460|110|19|3,5|sp||0',
		"|Unknown|789||Mystery|per 100g||||||",
	].join("\n");

	it("detects the delimiter and splits quoted cells", () => {
		expect(detectDelimiter(header)).toBe("|");
		expect(splitLine('a;"b;c";"d ""q"""', ";")).toEqual(["a", "b;c", 'd "q"']);
	});
	it("parses numbers with decimal commas, traces and blanks", () => {
		expect(parseNumber("2,8")).toBe(2.8);
		expect(parseNumber("sp")).toBe(0);
		expect(parseNumber("")).toBeNull();
		expect(parseNumber("-")).toBeNull();
	});
	it("maps the NEVO headers", () => {
		const c = columnIndex(header.split("|"));
		expect(c).toMatchObject({ code: 2, name_nl: 3, name: 4, food_group: 1, kcal_100g: 7, protein_100g: 8, fat_100g: 9, carbs_100g: 10, sugar_100g: 11, fiber_100g: 12 });
	});
	it("parses foods", () => {
		const foods = parseNevo(file);
		expect(foods).toHaveLength(3);
		expect(foods[0]).toEqual({ code: "123", name: "Broccoli raw", name_nl: "Broccoli rauw", food_group: "Vegetables", kcal_100g: 34, protein_100g: 2.8, carbs_100g: 4, fat_100g: 0.4, fiber_100g: 2.6, sugar_100g: 1.5 });
		expect(foods[1]).toMatchObject({ name: "Ham, boiled", carbs_100g: 0, sugar_100g: null });
		expect(foods[2]).toMatchObject({ name: "Mystery", kcal_100g: null });
	});
	it("fails clearly on a file without the needed columns", () => {
		expect(() => parseNevo("a,b,c\n1,2,3")).toThrow(/missing columns/);
	});
	it("hints whether a food group is processed", () => {
		expect(processedHint("Vegetables")).toBe(0);
		expect(processedHint("Meat products")).toBe(1);
		expect(processedHint("Meat and poultry")).toBe(0);
		expect(processedHint("Prepared meals")).toBe(1);
		expect(processedHint(null)).toBeNull();
	});
	it("writes upserts with stable ids and escaped quotes", () => {
		const sql = nevoSql([{ code: "9", name: "Kid's yoghurt", name_nl: null, food_group: null, kcal_100g: 80, protein_100g: 3, carbs_100g: null, fat_100g: 2, fiber_100g: null, sugar_100g: null }], "2025/9.0");
		expect(sql).toContain("'nevo-9', 'Kid''s yoghurt', NULL, 'nevo', '9', '2025/9.0'");
		expect(sql).toContain("ON CONFLICT (id) DO UPDATE");
	});
});
