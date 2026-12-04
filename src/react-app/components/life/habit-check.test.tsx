// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HabitWithStats } from "../../../shared/life";
import { HabitCheck } from "./habit-check";

afterEach(cleanup);

function habit(over: Partial<HabitWithStats> = {}): HabitWithStats {
	return {
		id: "h1", name: "Read", kind: "build", goal_id: null, area: "growth", schedule: "daily", weekdays: null, per_week: null,
		target_count: 1, unit: null, start_date: "2026-01-01", archived_at: null, color: null, icon: null, sort_order: 0, goal_title: null,
		stats: {
			due_today: true, today: "due", today_count: 0, streak_unit: "day", current_streak: 3, best_streak: 5,
			rate_7: 1, rate_30: 1, rate_90: 1, week_done: null, days_since_last_slip: null, last_slip: null, last_7: [],
		} as unknown as HabitWithStats["stats"],
		...over,
	};
}

describe("HabitCheck", () => {
	it("ticks a build habit done and clears it again", async () => {
		const onChange = vi.fn();
		const { rerender } = render(<HabitCheck habit={habit()} state="due" count={0} onChange={onChange} />);
		await userEvent.click(screen.getByRole("button", { name: "Read done" }));
		expect(onChange).toHaveBeenLastCalledWith({ status: "done" });
		rerender(<HabitCheck habit={habit()} state="done" count={1} onChange={onChange} />);
		await userEvent.click(screen.getByRole("button", { name: "Read done" }));
		expect(onChange).toHaveBeenLastCalledWith(null);
	});

	it("records Clean or Slipped for an avoid habit", async () => {
		const onChange = vi.fn();
		render(<HabitCheck habit={habit({ name: "No sugar", kind: "avoid" })} state="due" count={0} onChange={onChange} />);
		await userEvent.click(screen.getByRole("button", { name: /Slipped/ }));
		expect(onChange).toHaveBeenLastCalledWith({ status: "missed" });
		await userEvent.click(screen.getByRole("button", { name: /Clean/ }));
		expect(onChange).toHaveBeenLastCalledWith({ status: "done" });
	});

	it("counts up a counted habit", async () => {
		const onChange = vi.fn();
		render(<HabitCheck habit={habit({ name: "Water", target_count: 8, unit: "glasses" })} state="partial" count={2} onChange={onChange} />);
		await userEvent.click(screen.getByRole("button", { name: "One more for Water" }));
		expect(onChange).toHaveBeenLastCalledWith({ status: "done", count: 3 });
	});

	it("does nothing when disabled", async () => {
		const onChange = vi.fn();
		render(<HabitCheck habit={habit()} state="due" count={0} onChange={onChange} disabled />);
		await userEvent.click(screen.getByRole("button", { name: "Read done" }));
		expect(onChange).not.toHaveBeenCalled();
	});
});
