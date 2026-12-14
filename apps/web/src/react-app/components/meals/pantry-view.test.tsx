// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PantryStatus, Receipt } from "@life-optimizer/shared/meals";
import { PantryView } from "./pantry-view";

const status: PantryStatus & { today: string } = {
	today: "2026-12-05",
	items: [
		{ id: "a", ingredient_id: "chicken", product_id: null, name: "Chicken breast raw", quantity: 500, unit: "g", location: "fridge", use_by: "2026-12-06", source: "receipt" },
		{ id: "b", ingredient_id: "rice", product_id: null, name: "Rice white raw", quantity: 1500, unit: "g", location: "pantry", use_by: null, source: "user" },
	],
	forecast: [{ ingredient_id: "rice", name: "Rice white raw", have_grams: 1500, need_grams: 1800, runs_out_on: "2026-12-09", use_by: null }],
	expiring: [],
	freezer: { portions: 1, target: 4, short_by: 3, boxes: [{ title: "Chili", portions_left: 1, use_by: "2027-02-01" }] },
};
const receipt: Receipt = {
	id: "r1",
	store: "ah",
	purchased_at: "2026-12-05",
	total: 23.45,
	transaction_id: null,
	grocery_list_id: null,
	r2_key: null,
	created_at: "",
	lines: [
		{ name: "AH KIPFILET", quantity: 1, price: 6.49, weight_grams: null, product_id: null, ingredient_id: "chicken", ingredient_name: "Chicken", pantry_id: "a", added: { quantity: 500, unit: "g" } },
		{ name: "TANDPASTA", quantity: 1, price: 2.1, weight_grams: null, product_id: null, ingredient_id: null, ingredient_name: null, pantry_id: null, added: null },
	],
};

vi.mock("@/api", () => ({
	getPantry: vi.fn(async () => status),
	listReceipts: vi.fn(async () => []),
	updatePantryItem: vi.fn(async () => ({ ok: true })),
	deleteReceipt: vi.fn(async () => ({ ok: true })),
	uploadReceipt: vi.fn(async () => receipt),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(cleanup);

describe("PantryView", () => {
	it("shows stock by place, what runs out and the freezer buffer", async () => {
		render(<PantryView />);
		expect(await screen.findByText("Chicken breast raw")).toBeTruthy();
		expect(screen.getByText("1.5 kg")).toBeTruthy();
		expect(screen.getByText(/have 1500 g, need 1800 g/)).toBeTruthy();
		expect(screen.getByText(/1 of 4 cooked portions/)).toBeTruthy();
	});

	it("uploads a chosen receipt and announces the result", async () => {
		const { container } = render(<PantryView />);
		await screen.findByText("Chicken breast raw");
		const input = container.querySelector('input[type="file"]') as HTMLInputElement;
		await userEvent.setup({ pointerEventsCheck: 0 }).upload(input, new File(["%PDF-1.4"], "receipt.pdf", { type: "application/pdf" }));
		const { uploadReceipt } = await import("@/api");
		await waitFor(() => expect(uploadReceipt).toHaveBeenCalled());
		await waitFor(() => expect(screen.getByText(/Receipt read: 2 lines, 1 added to the pantry, 1 not matched/)).toBeTruthy());
	});

	it("removes a used-up item", async () => {
		render(<PantryView />);
		await userEvent.click(await screen.findByRole("button", { name: "Chicken breast raw used up" }));
		const { updatePantryItem } = await import("@/api");
		expect(updatePantryItem).toHaveBeenCalledWith("a", { quantity: 0 });
		expect(screen.queryByText("Chicken breast raw")).toBeNull();
	});
});
