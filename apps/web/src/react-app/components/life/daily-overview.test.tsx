// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { DayOverviewResponse, GoalWithProgress, HabitWithStats } from "@life-optimizer/shared/life";
import { completion } from "@/lib/habits";
import { HabitCalendar, HabitWeek } from "./habit-trend";
import { NextStep } from "./next-step";

const today = "2026-12-14";
const now = Date.parse(today + "T12:00Z");
const habit = {
	id: "reading", name: "Read", goal_id: "books", per_week: null,
	stats: { due_today: true, today: "open", week_done: null, last_7: [
		{ date: "2026-12-11", state: "skipped" }, { date: "2026-12-12", state: "not_due" },
		{ date: "2026-12-13", state: "done" }, { date: today, state: "open" },
	] },
} as HabitWithStats;
const day: DayOverviewResponse = {
	today, date: today, weekday: "Monday", timezone: "UTC", is_today: true, goals: [], habits: [habit],
	events: [{ event_id: "1", occurrence_date: today, title: "Lunch", all_day: false, start: today + "T12:15Z",
		end: today + "T13:00Z", location: null, notes: null, color: null, area: null, source_id: null, recurring: false, read_only: false }],
};
const goals = [{ id: "books", title: "Read 12 books", progress: { pace: "behind" } }] as GoalWithProgress[];
afterEach(cleanup);

it("surfaces an imminent event before a habit, then jumps to the actual check-in without logging it", async () => {
	const user = userEvent.setup();
	const checkIn = vi.fn();
	const { rerender } = render(<NextStep day={day} goals={goals} now={now} />);
	expect(screen.getByRole("link", { name: /Next at 12:15.*Lunch/ }).getAttribute("href")).toBe("#/calendar?date=2026-12-14&view=day");
	rerender(<>
		<NextStep day={day} goals={goals} now={now + 3600000} />
		<div id="daily-reading"><button onClick={checkIn}>Done</button></div>
	</>);
	const button = screen.getByRole("button", { name: "Done" });
	button.parentElement!.scrollIntoView = vi.fn();
	await user.tab();
	await user.keyboard("{Enter}");
	expect(document.activeElement).toBe(button);
	expect(checkIn).not.toHaveBeenCalled();
});

it("offers a goal review once the weekly habit target is met", () => {
	const weekly = { ...habit, per_week: 3, stats: { ...habit.stats, week_done: 3 } };
	render(<NextStep day={{ ...day, habits: [weekly], events: [] }} goals={goals} now={now} />);
	expect(screen.getByRole("link", { name: /Review goal/ }).getAttribute("href")).toBe("#/goals?goal=books");
});

it("omits excused and unscheduled days and refreshes today's count with the check-in", () => {
	const { rerender } = render(<HabitWeek today={today} habits={[habit]} />);
	expect(screen.getByText("1 of 2 check-ins completed")).toBeTruthy();
	expect(screen.getAllByRole("listitem")).toHaveLength(7);
	rerender(<HabitWeek today={today} habits={[{ ...habit, stats: { ...habit.stats, today: "done" } }]} />);
	expect(screen.getByText("2 of 2 check-ins completed").closest("[aria-live=polite]")).toBeTruthy();
});

it("weights by check-ins, distinguishes no activity from no schedule and respects a Sunday week start", () => {
	const days = [{ date: "2026-12-13", done: 1, due: 1 }, { date: today, done: 0, due: 3 }];
	expect(completion(days).rate).toBe("25%");
	expect(completion([]).rate).toBe("—");
	render(<HabitCalendar from="2026-11-22" today={today} days={days} />);
	expect(screen.getByText("25%")).toBeTruthy();
	expect(screen.getByText(/0 of 3 completed/)).toBeTruthy();
	expect(screen.getAllByText(/nothing due/)).toHaveLength(21);
});
