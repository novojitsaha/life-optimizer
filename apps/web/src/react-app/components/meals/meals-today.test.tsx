// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DayStatus, MealLog } from "@life-optimizer/shared/meals";
import { MealsToday } from "./meals-today";

const Z = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };
const per = { kcal: 500, protein_g: 40, carbs_g: 50, fat_g: 15, fiber_g: 6 };
const slot = (s: "breakfast" | "lunch" | "dinner", title: string) => ({
	slot: s,
	planned: { id: s, plan_id: "p", date: "2026-12-07", slot: s, kind: "recipe" as const, recipe_id: "r", batch_id: null, portions: 1, location: "home" as const, kcal_est: null, note: null, sort_order: 0, title, per_portion: per, minutes: 20 },
	logs: [] as MealLog[],
});
const base: DayStatus = { date: "2026-12-07", target: { kcal: 2300, protein_g: 160, carbs_g: 250, fat_g: 70, fiber_g: 30 }, eaten: Z, remaining: null, projected: Z, slots: [slot("breakfast", "Overnight oats"), slot("lunch", "Chicken bowl"), slot("dinner", "Chili")], cook_sessions: [] };
const log: MealLog = { id: "l1", date: "2026-12-07", slot: "lunch", status: "eaten", slot_id: "lunch", batch_id: null, recipe_id: "r", description: null, portions: 1, ...per, accuracy: "computed", source: "user" };
const after: DayStatus = { ...base, eaten: per, slots: base.slots.map((s) => (s.slot === "lunch" ? { ...s, logs: [log] } : s)) };

vi.mock("@/api", () => ({
	getMealDay: vi.fn(async () => base),
	logMeal: vi.fn(async () => after),
	deleteMealLog: vi.fn(async () => base),
}));
afterEach(cleanup);

describe("MealsToday", () => {
	it("logs a planned meal with one tap, announces it, and undoes", async () => {
		render(<MealsToday date="2026-12-07" future={false} />);
		const eaten = await screen.findByRole("button", { name: "Lunch eaten" });
		eaten.focus();
		await userEvent.keyboard("{Enter}");
		const { logMeal, deleteMealLog } = await import("@/api");
		expect(logMeal).toHaveBeenCalledWith({ date: "2026-12-07", slot: "lunch", status: "eaten" });
		await waitFor(() => expect(screen.getByText(/Lunch logged\. 500 of 2300 kcal eaten/)).toBeTruthy());
		expect(screen.getByText(/Eaten · 500 kcal/)).toBeTruthy();
		await userEvent.click(screen.getByRole("button", { name: "Undo Lunch log" }));
		expect(deleteMealLog).toHaveBeenCalledWith("l1");
		await screen.findByRole("button", { name: "Lunch eaten" });
	});

	it("hides log buttons for a future day", async () => {
		render(<MealsToday date="2026-12-07" future />);
		await screen.findByText("Chili");
		expect(screen.queryByRole("button", { name: /eaten/ })).toBeNull();
	});

	it("recovers from a failed load and keeps the home summary in sync", async () => {
		const { getMealDay } = await import("@/api");
		vi.mocked(getMealDay).mockRejectedValueOnce(new Error("offline"));
		const onError = vi.fn();
		const onDay = vi.fn();
		render(<MealsToday date="2026-12-07" future={false} onError={onError} onDay={onDay} />);
		expect((await screen.findByRole("alert")).textContent).toContain("Couldn’t load meals");
		expect(onError).toHaveBeenCalledWith(true);
		await userEvent.click(screen.getByRole("button", { name: "Try again" }));
		await screen.findByText("Chicken bowl");
		expect(onError).toHaveBeenLastCalledWith(false);
		expect(onDay).toHaveBeenCalledWith(base);
	});
});
