import { describe, expect, it } from "vitest";
import type { ReviewTransaction } from "@life-optimizer/shared/api";
import { sameMerchantRows, setCategories, shownCategory, toChanges } from "./review";

const row = (index: number, patch: Partial<ReviewTransaction> = {}): ReviewTransaction => ({
	index,
	date: "2026-11-01",
	description: "ALBERT HEIJN 1234",
	merchant: "Albert Heijn",
	amount: -12.5,
	currency: "EUR",
	category: "Groceries",
	category_source: "ai",
	existing: null,
	...patch,
});

describe("statement review edits", () => {
	it("records a change and drops it when set back to the suggestion", () => {
		const a = row(0);
		const edits = setCategories({}, [a], "Restaurants");
		expect(edits).toEqual({ 0: "Restaurants" });
		expect(shownCategory(a, edits)).toBe("Restaurants");
		expect(setCategories(edits, [a], "Groceries")).toEqual({});
	});

	it("never edits rows that are already saved", () => {
		const saved = row(1, { existing: { id: "t1", category: "Shopping" } });
		expect(setCategories({}, [saved], "Restaurants")).toEqual({});
		expect(shownCategory(saved, { 1: "Restaurants" })).toBe("Shopping");
	});

	it("finds other rows from the same merchant and direction", () => {
		const rows = [
			row(0),
			row(1),
			row(2, { amount: 5 }), // refund: money in
			row(3, { merchant: "Jumbo" }),
			row(4, { existing: { id: "t", category: "Groceries" } }),
		];
		expect(sameMerchantRows(rows, rows[0], {}, "Restaurants").map((r) => r.index)).toEqual([1]);
		expect(sameMerchantRows(rows, rows[0], { 1: "Restaurants" }, "Restaurants")).toEqual([]);
	});

	it("turns edits into the confirm body", () => {
		expect(toChanges({ 3: "Travel" })).toEqual([{ index: 3, category: "Travel" }]);
	});
});
