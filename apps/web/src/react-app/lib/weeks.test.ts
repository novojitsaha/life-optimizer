import { describe, expect, it } from "vitest";
import { addWeeks, isoWeek, monthsOfWeek, weekOf, weekRange, weekWindow } from "@life-optimizer/shared/weeks";
import { relativeWeek } from "./weeks";

describe("weekOf", () => {
	it("uses the Monday inside the week for both week starts", () => {
		// 2026-12-20 is a Sunday
		expect(weekOf("2026-12-20", "monday")).toBe("2026-12-14");
		expect(weekOf("2026-12-20", "sunday")).toBe("2026-12-21");
		for (const d of ["2026-12-21", "2026-12-22", "2026-12-26"]) {
			expect(weekOf(d, "monday")).toBe("2026-12-21");
			expect(weekOf(d, "sunday")).toBe("2026-12-21");
		}
	});

	it("contains the date it was made from", () => {
		for (const startsOn of ["monday", "sunday"] as const)
			for (let i = 0; i < 400; i++) {
				const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
				const week = weekOf(d, startsOn);
				const { from, to } = weekRange(week, startsOn);
				expect(from <= d && d <= to && isoWeek.safeParse(week).success).toBe(true);
			}
	});
});

describe("monthsOfWeek", () => {
	it("covers both months when the week crosses a month end", () => {
		expect(monthsOfWeek("2026-12-21", "monday")).toEqual(["2026-12"]);
		expect(monthsOfWeek("2026-12-28", "monday")).toEqual(["2026-12", "2027-01"]);
	});
});

describe("weekWindow", () => {
	const current = "2026-12-21";
	it("ends with next week by default", () => {
		const w = weekWindow(current, current);
		expect(w).toHaveLength(8);
		expect(w[7]).toBe("2026-12-28");
		expect(weekWindow("2026-12-28", current)).toEqual(w);
		expect(weekWindow(w[0], current)).toEqual(w);
	});
	it("pages without gaps and always holds the selected week", () => {
		const w = weekWindow(current, current);
		expect(weekWindow(addWeeks(w[0], -1), current)[7]).toBe(addWeeks(w[0], -1));
		expect(weekWindow(addWeeks(w[7], 1), current)[0]).toBe(addWeeks(w[7], 1));
		for (let i = -30; i <= 30; i++) expect(weekWindow(addWeeks(current, i), current)).toContain(addWeeks(current, i));
	});
});

describe("isoWeek", () => {
	it("only accepts real Mondays", () => {
		expect(isoWeek.safeParse("2026-12-21").success).toBe(true);
		for (const d of ["2026-12-22", "2026-02-30", "2026-13-01", "nope"]) expect(isoWeek.safeParse(d).success).toBe(false);
	});
});

describe("relativeWeek", () => {
	it("names the neighbouring weeks", () => {
		expect(["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"].map((w) => relativeWeek(w, "2026-12-21"))).toEqual(["Last week", "This week", "Next week", null]);
	});
});
