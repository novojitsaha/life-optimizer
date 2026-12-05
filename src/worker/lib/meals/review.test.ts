import { describe, expect, it } from "vitest";
import { groceryRunDate, reviewDay } from "./review";

describe("grocery run", () => {
	const W = "2026-12-07"; // Monday
	it("is the weekend before the week for weekend shoppers", () => {
		expect(groceryRunDate(W, { grocery_day: 6 }, "2026-12-05")).toBe("2026-12-06");
		expect(groceryRunDate(W, { grocery_day: 5 }, "2026-12-05")).toBe("2026-12-05");
	});
	it("is in the week for weekday shoppers", () => expect(groceryRunDate(W, { grocery_day: 1 }, "2026-12-05")).toBe("2026-12-08"));
	it("moves to today once the day has passed, and gives up late in the week", () => {
		expect(groceryRunDate(W, { grocery_day: 6 }, "2026-12-08")).toBe("2026-12-08");
		expect(groceryRunDate(W, { grocery_day: 6 }, "2026-12-13")).toBeNull();
	});
	it("knows the weekend", () => {
		expect(reviewDay("2026-12-05")).toBe(true);
		expect(reviewDay("2026-12-07")).toBe(false);
	});
});
