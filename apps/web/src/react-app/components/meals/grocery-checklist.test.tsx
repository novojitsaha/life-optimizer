// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroceryItem } from "@life-optimizer/shared/meals";
import { GroceryChecklist } from "./grocery-checklist";

vi.mock("@/api", () => ({ checkGroceryItem: vi.fn(async () => ({ ok: true })) }));
afterEach(cleanup);

const item = (id: string, name: string, over: Partial<GroceryItem> = {}): GroceryItem => ({ id, list_id: "l", ingredient_id: id, product_id: null, name, grams_needed: 500, packs: null, section: "Vegetables", est_price: null, checked: 0, note: null, sort_order: 0, ...over });
const list = { id: "l", plan_id: "p", store: "ah" as const, supermarket: "ah" as const, status: "open" as const, budget: 70, estimated_total: null, created_at: "", completed_at: null, items: [item("a", "Broccoli raw"), item("b", "Chicken breast raw", { section: "Meat", grams_needed: 1500 })] };

describe("GroceryChecklist", () => {
	it("groups by section and ticks an item with the keyboard", async () => {
		const onChange = vi.fn();
		render(<GroceryChecklist list={list} onChange={onChange} />);
		expect(screen.getByRole("heading", { name: "Vegetables" })).toBeTruthy();
		expect(screen.getByText("1.5 kg")).toBeTruthy();
		expect(screen.getByText(/Albert Heijn · 0 of 2 ticked/)).toBeTruthy();
		const box = screen.getByRole("checkbox", { name: /Broccoli raw/ });
		box.focus();
		await userEvent.keyboard(" ");
		expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ id: "a", checked: 1 }), expect.objectContaining({ id: "b", checked: 0 })] }));
		const { checkGroceryItem } = await import("@/api");
		expect(checkGroceryItem).toHaveBeenCalledWith("a", true);
	});
	it("says when there is no list yet", () => {
		render(<GroceryChecklist list={null} onChange={() => {}} />);
		expect(screen.getByText("No grocery list yet")).toBeTruthy();
	});
});
