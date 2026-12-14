import { describe, expect, it } from "vitest";
import { ReviewError, applyChanges, statementPeriod, type PendingRow } from "./review";

const row = (idx: number): PendingRow => ({
	idx,
	date: "2026-11-0" + (idx + 1),
	description: "x",
	merchant: null,
	amount: -1,
	currency: "EUR",
	category: "Groceries",
	category_source: "ai",
	existing_transaction_id: null,
});

describe("applyChanges", () => {
	it("applies changed categories as set by the user", () => {
		const out = applyChanges([row(0), row(1)], [{ index: 1, category: "Travel" }]);
		expect(out[0]).toMatchObject({ category: "Groceries", category_source: "ai" });
		expect(out[1]).toMatchObject({ category: "Travel", category_source: "user" });
	});

	it("leaves a row alone when the change equals the suggestion", () => {
		expect(applyChanges([row(0)], [{ index: 0, category: "Groceries" }])[0].category_source).toBe("ai");
	});

	it("rejects unknown rows, unknown categories and bad bodies", () => {
		expect(() => applyChanges([row(0)], [{ index: 9, category: "Travel" }])).toThrow(ReviewError);
		expect(() => applyChanges([row(0)], [{ index: 0, category: "Nope" }])).toThrow(ReviewError);
		expect(() => applyChanges([row(0)], "x")).toThrow(ReviewError);
	});
});

describe("statementPeriod", () => {
	it("falls back to the first and last transaction dates", () => {
		const header = { bank: null, account: null, currency: null, period_start: null, period_end: null, opening_balance: null, closing_balance: null };
		expect(statementPeriod(header, [{ date: "2026-11-09" }, { date: "2026-11-02" }])).toEqual({ start: "2026-11-02", end: "2026-11-09" });
	});
});
