// Weekly goals: a short checklist per week, where a goal can be a step towards
// one of the month's goals. Shared by the Worker, the web app and the mobile app.
//
// A week is identified by the Monday inside it, also when weeks start on Sunday
// (then Sunday the 20th belongs to week "…-21"). Changing the week-start setting
// therefore never moves a goal to another week.
import { z } from "zod";
import { AREAS, type Area } from "./life";

export type WeekStartsOn = "monday" | "sunday";

const DAY_MS = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY_MS).toISOString().slice(0, 10);

/** How many weeks the week picker shows at once. */
export const WEEKS_SHOWN = 8;

/** The id of the week that contains `date`. */
export function weekOf(date: string, startsOn: WeekStartsOn): string {
	const day = new Date(ms(date)).getUTCDay(); // 0 = Sunday
	if (day === 0) return addDays(date, startsOn === "sunday" ? 1 : -6);
	return addDays(date, 1 - day);
}

export const addWeeks = (week: string, n: number) => addDays(week, n * 7);

/** First and last day of a week. */
export function weekRange(week: string, startsOn: WeekStartsOn): { from: string; to: string } {
	const from = startsOn === "sunday" ? addDays(week, -1) : week;
	return { from, to: addDays(from, 6) };
}

/** The months (YYYY-MM) a week touches: one, or two when it crosses a month end. */
export function monthsOfWeek(week: string, startsOn: WeekStartsOn): string[] {
	const { from, to } = weekRange(week, startsOn);
	return [...new Set([from.slice(0, 7), to.slice(0, 7)])];
}

/**
 * The weeks to show around the selected one. By default next week comes last;
 * other weeks are reached in whole pages, so picking a week never shifts the row.
 */
export function weekWindow(selected: string, current: string): string[] {
	const page = Math.ceil((ms(selected) - ms(addWeeks(current, 1))) / (7 * DAY_MS) / WEEKS_SHOWN);
	const last = addWeeks(current, 1 + page * WEEKS_SHOWN);
	return Array.from({ length: WEEKS_SHOWN }, (_, i) => addWeeks(last, i - WEEKS_SHOWN + 1));
}

export const isoWeek = z
	.string()
	.regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
	.refine((d) => {
		const t = ms(d);
		return !Number.isNaN(t) && addDays(d, 0) === d && new Date(t).getUTCDay() === 1;
	}, "expected the Monday of a week");

export interface WeekGoal {
	id: string;
	/** The Monday inside the week, YYYY-MM-DD. */
	week: string;
	title: string;
	area: Area;
	/** The monthly goal this is a step towards. */
	month_goal_id: string | null;
	month_goal_title: string | null;
	/** ISO date-time when ticked off; null while open. */
	done_at: string | null;
	sort_order: number;
}

export interface WeeksResponse {
	/** Local YYYY-MM-DD. */
	today: string;
	week_start: WeekStartsOn;
	/** This week. */
	current: string;
	selected: string;
	/** WEEKS_SHOWN weeks around the selected one, oldest first. */
	weeks: { week: string; goals: WeekGoal[] }[];
	/** Goals still open in the week before the selected one. */
	unfinished: WeekGoal[];
	/** Monthly goals a goal in the selected week can count towards. */
	month_goals: { id: string; title: string; month: string; area: Area; done_at: string | null }[];
}

export const weekGoalInput = z.object({
	week: isoWeek,
	title: z.string().trim().min(1).max(160),
	area: z.enum(AREAS).default("other"),
	month_goal_id: z.string().nullish(),
});
export type WeekGoalInput = z.input<typeof weekGoalInput>;

export const weekGoalPatchInput = z
	.object({
		week: isoWeek,
		title: z.string().trim().min(1).max(160),
		area: z.enum(AREAS),
		month_goal_id: z.string().nullable(),
		done: z.boolean(),
	})
	.partial();
export type WeekGoalPatch = z.input<typeof weekGoalPatchInput>;
