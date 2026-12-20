import { describe, expect, it } from "vitest";
import { nextMonth, yearRecap, type MonthEntry, type MonthGoal } from "@life-optimizer/shared/months";

let n = 0;
const goal = (month: string, done: boolean, area: MonthGoal["area"] = "other"): MonthGoal => ({ id: `g${n++}`, month, title: `Goal ${n}`, area, done_at: done ? "2026-01-20T10:00:00Z" : null, note: null, sort_order: n });
const entry = (month: string, goals: MonthGoal[], highlight: string | null = null): MonthEntry => ({ month, goals, highlight });

describe("nextMonth", () => {
	it("rolls over the year", () => {
		expect(nextMonth("2026-11")).toBe("2026-12");
		expect(nextMonth("2026-12")).toBe("2027-01");
	});
});

describe("yearRecap", () => {
	const months = [
		entry("2026-01", [goal("2026-01", true, "fitness"), goal("2026-01", true, "learning")], "First 10K"),
		entry("2026-02", [goal("2026-02", true, "fitness")]),
		entry("2026-03", [goal("2026-03", true, "fitness"), goal("2026-03", false, "finance")]),
		entry("2026-04", [], "  "),
		entry("2026-12", [goal("2026-12", false, "learning")], "Trip to Japan"),
	];
	const r = yearRecap(2026, months, "2026-12-20");

	it("counts goals and the completion rate", () => {
		expect(r.total).toBe(6);
		expect(r.done).toBe(4);
		expect(r.rate).toBeCloseTo(4 / 6);
		expect(r.months).toHaveLength(12);
		expect(r.active_months).toBe(4);
	});
	it("finds perfect months, the longest run and the best month", () => {
		expect(r.perfect_months).toEqual(["2026-01", "2026-02"]);
		expect(r.longest_perfect_run).toBe(2);
		// Jan and Feb are both 100%; Jan has more done.
		expect(r.best_month?.month).toBe("2026-01");
	});
	it("groups by area, most done first", () => {
		expect(r.areas[0]).toEqual({ area: "fitness", total: 3, done: 3 });
		expect(r.areas.find((a) => a.area === "finance")).toEqual({ area: "finance", total: 1, done: 0 });
	});
	it("keeps non-empty highlights and lists missed goals only from finished months", () => {
		expect(r.highlights).toEqual([
			{ month: "2026-01", text: "First 10K" },
			{ month: "2026-12", text: "Trip to Japan" },
		]);
		expect(r.missed.map((g) => g.month)).toEqual(["2026-03"]);
	});
	it("treats future months as not started", () => {
		const mid = yearRecap(2026, months, "2026-02-10");
		expect(mid.months.filter((m) => m.started).map((m) => m.month)).toEqual(["2026-01", "2026-02"]);
		expect(mid.missed).toEqual([]);
	});
	it("is empty for a year without goals", () => {
		const e = yearRecap(2025, [], "2026-12-20");
		expect(e.total).toBe(0);
		expect(e.rate).toBeNull();
		expect(e.best_month).toBeNull();
	});
});
