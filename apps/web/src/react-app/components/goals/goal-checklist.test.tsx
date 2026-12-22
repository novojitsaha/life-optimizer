// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MonthGoal } from "@life-optimizer/shared/months";
import { GoalChecklist } from "./goal-checklist";

afterEach(cleanup);

const goals: MonthGoal[] = [
	{ id: "a", month: "2026-12", title: "Run a 10K", area: "fitness", done_at: null, note: null, sort_order: 0 },
	{ id: "b", month: "2026-12", title: "Read two books", area: "learning", done_at: "2026-12-10T08:00:00Z", note: null, sort_order: 1 },
];

function setup(list = goals) {
	const props = { onAdd: vi.fn(() => Promise.resolve()), onToggle: vi.fn(), onMoveOn: vi.fn(), onDelete: vi.fn() };
	render(<GoalChecklist period="December" goals={list} moveOnLabel="Move to next month" placeholder="Read two books" emptyText="No goals for December yet." {...props} />);
	return props;
}

describe("GoalChecklist", () => {
	it("announces progress and ticks a goal with the keyboard", async () => {
		const p = setup();
		expect(screen.getByRole("list", { name: "Goals for December, 1 of 2 done" })).toBeTruthy();
		const box = screen.getByRole("checkbox", { name: "Run a 10K" });
		expect(box.getAttribute("aria-checked")).toBe("false");
		expect(screen.getByRole("checkbox", { name: "Read two books" }).getAttribute("aria-checked")).toBe("true");
		box.focus();
		await userEvent.keyboard(" ");
		expect(p.onToggle).toHaveBeenCalledWith(goals[0], true);
	});

	it("adds a goal on Enter and clears the field", async () => {
		const p = setup([]);
		expect(screen.getByText(/No goals for December yet/)).toBeTruthy();
		const input = screen.getByRole("textbox", { name: "New goal for December" });
		expect(screen.getByRole("button", { name: "Add" }).hasAttribute("disabled") || screen.getByRole("button", { name: "Add" }).getAttribute("aria-disabled") === "true").toBe(true);
		await userEvent.type(input, "Call grandma{Enter}");
		expect(p.onAdd).toHaveBeenCalledWith("Call grandma", "other");
		expect((input as HTMLInputElement).value).toBe("");
	});

	it("keeps the typed title when adding fails", async () => {
		const p = setup([]);
		p.onAdd.mockRejectedValueOnce(new Error("offline"));
		const input = screen.getByRole("textbox", { name: "New goal for December" });
		await userEvent.type(input, "Call grandma{Enter}");
		expect((input as HTMLInputElement).value).toBe("Call grandma");
	});
});
