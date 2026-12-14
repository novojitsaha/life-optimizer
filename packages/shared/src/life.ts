// Calendar, habits and goals: row types and request schemas shared by the
// Worker (API, AI tools) and the React app.
import { z } from "zod";
import { nutritionRule } from "./meals";

export const AREAS = ["health", "fitness", "sleep", "nutrition", "finance", "learning", "work", "relationships", "other"] as const;
export type Area = (typeof AREAS)[number];

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");
/** A UTC or offset ISO date-time, as sent by the browser or the AI. */
export const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/, "expected an ISO date-time");

// ---------------------------------------------------------------------------
// Habits

export type HabitKind = "build" | "avoid";
export type HabitSchedule = "daily" | "weekdays" | "per_week";
export type HabitLogStatus = "done" | "missed" | "skipped";

export interface Habit {
	id: string;
	name: string;
	kind: HabitKind;
	goal_id: string | null;
	area: string;
	schedule: HabitSchedule;
	/** Bitmask Mon=1 ... Sun=64, schedule = 'weekdays'. */
	weekdays: number | null;
	per_week: number | null;
	target_count: number;
	unit: string | null;
	start_date: string;
	archived_at: string | null;
	color: string | null;
	icon: string | null;
	sort_order: number;
}

export interface HabitLog {
	habit_id: string;
	date: string;
	status: HabitLogStatus;
	count: number;
	note: string | null;
}

/** What one day looks like for a habit. */
export type DayState =
	| "done" // ticked and reached target_count
	| "partial" // some count, below target
	| "missed" // logged as missed (avoid: slipped)
	| "skipped" // excused
	| "open" // today, not logged yet
	| "unlogged" // a past due day with no log (counts as missed)
	| "not_due"; // not scheduled, or before start_date

export interface HabitStats {
	due_today: boolean;
	today: DayState;
	today_count: number;
	/** Days for daily/weekdays habits, weeks for per_week habits. */
	streak_unit: "day" | "week";
	current_streak: number;
	best_streak: number;
	/** Share of due days done, 0..1, null when nothing was due. */
	rate_7: number | null;
	rate_30: number | null;
	rate_90: number | null;
	/** per_week habits: done days this week. */
	week_done: number | null;
	/** Avoid habits: days since the last slip (or since start). */
	days_since_last_slip: number | null;
	last_slip: string | null;
	last_7: { date: string; state: DayState }[];
}

export const habitInput = z.object({
	name: z.string().trim().min(1).max(80),
	kind: z.enum(["build", "avoid"]),
	goal_id: z.string().nullish(),
	area: z.enum(AREAS).default("other"),
	schedule: z.enum(["daily", "weekdays", "per_week"]).default("daily"),
	weekdays: z.number().int().min(1).max(127).nullish(),
	per_week: z.number().int().min(1).max(7).nullish(),
	target_count: z.number().int().min(1).max(100).default(1),
	unit: z.string().max(20).nullish(),
	start_date: isoDate.optional(),
	color: z.string().max(20).nullish(),
	icon: z.string().max(40).nullish(),
	sort_order: z.number().int().optional(),
});
export type HabitInput = z.infer<typeof habitInput>;

export const habitLogInput = z.object({
	status: z.enum(["done", "missed", "skipped"]),
	count: z.number().int().min(0).max(1000).optional(),
	note: z.string().max(500).nullish(),
});

// ---------------------------------------------------------------------------
// Goals

export type GoalMetric = "none" | "manual" | "habits" | "finance" | "nutrition";
export type GoalStatus = "active" | "paused" | "achieved" | "dropped";
export type Pace = "ahead" | "on_track" | "behind" | "achieved" | null;

export const financeRule = z.object({
	measure: z.enum(["category_spend", "total_spend", "net_savings", "merchant_spend", "income"]),
	category: z.string().optional(),
	merchant: z.string().optional(),
	/** 'month': each calendar month is judged on its own. 'goal_period': the total since start_date. */
	per: z.enum(["month", "goal_period"]).default("month"),
});
export type FinanceRule = z.infer<typeof financeRule>;

export interface Goal {
	id: string;
	title: string;
	why: string | null;
	area: string;
	horizon: "week" | "month" | "quarter" | "year" | "someday";
	parent_id: string | null;
	metric: GoalMetric;
	direction: "at_least" | "at_most" | null;
	baseline_value: number | null;
	target_value: number | null;
	unit: string | null;
	aggregate: "latest" | "sum";
	finance_rule: string | null;
	/** JSON NutritionRule, for metric 'nutrition'. */
	nutrition_rule: string | null;
	start_date: string;
	target_date: string | null;
	status: GoalStatus;
	sort_order: number;
	closed_at: string | null;
}

export interface GoalCheckin {
	id: number;
	goal_id: string;
	date: string;
	value: number | null;
	note: string | null;
	source: "user" | "ai" | "import";
}

export interface GoalProgress {
	/** Current value in the goal's unit (habits: percent), null when unknown. */
	current: number | null;
	/** The date or month the current value is from. */
	as_of: string | null;
	/** Share of the way from baseline to target, 0..1 (can exceed 1). */
	fraction: number | null;
	/** Value expected today on a straight line from baseline to target. */
	expected: number | null;
	pace: Pace;
	days_left: number | null;
}

export const goalInput = z.object({
	title: z.string().trim().min(1).max(120),
	why: z.string().max(1000).nullish(),
	area: z.enum(AREAS).default("other"),
	horizon: z.enum(["week", "month", "quarter", "year", "someday"]).default("quarter"),
	parent_id: z.string().nullish(),
	metric: z.enum(["none", "manual", "habits", "finance", "nutrition"]).default("none"),
	direction: z.enum(["at_least", "at_most"]).nullish(),
	baseline_value: z.number().nullish(),
	target_value: z.number().nullish(),
	unit: z.string().max(20).nullish(),
	aggregate: z.enum(["latest", "sum"]).default("latest"),
	finance_rule: financeRule.nullish(),
	nutrition_rule: nutritionRule.nullish(),
	start_date: isoDate.optional(),
	target_date: isoDate.nullish(),
	status: z.enum(["active", "paused", "achieved", "dropped"]).optional(),
	sort_order: z.number().int().optional(),
});
export type GoalInput = z.infer<typeof goalInput>;

export const checkinInput = z.object({
	date: isoDate.optional(),
	value: z.number().nullish(),
	note: z.string().max(500).nullish(),
});

// ---------------------------------------------------------------------------
// Calendar

export interface CalendarEvent {
	id: string;
	title: string;
	notes: string | null;
	location: string | null;
	all_day: number;
	/** Timed: UTC ISO instant. All-day: local date. */
	start: string;
	/** Timed: UTC ISO instant. All-day: local date, exclusive. */
	end: string;
	timezone: string;
	rrule: string | null;
	area: string | null;
	goal_id: string | null;
	habit_id: string | null;
	color: string | null;
	source: "app" | "ics";
	source_id: string | null;
	external_id: string | null;
	created_by: "user" | "ai" | "import";
}

export interface EventException {
	event_id: string;
	occurrence_date: string;
	cancelled: number;
	override: string | null;
}

/** One occurrence of an event in a date range, repeats expanded. */
export interface Occurrence {
	event_id: string;
	/** Local date of the original occurrence; identifies it for edits. */
	occurrence_date: string;
	title: string;
	notes: string | null;
	location: string | null;
	all_day: boolean;
	start: string;
	end: string;
	recurring: boolean;
	read_only: boolean;
	color: string | null;
	area: string | null;
	source_id: string | null;
}

export const eventOverride = z.object({
	title: z.string().trim().min(1).max(200).optional(),
	notes: z.string().max(5000).nullish(),
	location: z.string().max(300).nullish(),
	start: z.string().optional(),
	end: z.string().optional(),
	all_day: z.boolean().optional(),
});
export type EventOverride = z.infer<typeof eventOverride>;

export const eventInput = z.object({
	title: z.string().trim().min(1).max(200),
	notes: z.string().max(5000).nullish(),
	location: z.string().max(300).nullish(),
	all_day: z.boolean().default(false),
	/** Timed: ISO date-time (with Z or offset, or local wall time in `timezone`). All-day: YYYY-MM-DD. */
	start: z.string(),
	/** Timed: ISO date-time. All-day: YYYY-MM-DD, inclusive last day. Default: 1 hour / same day. */
	end: z.string().optional(),
	timezone: z.string().optional(),
	rrule: z.string().max(300).nullish(),
	area: z.enum(AREAS).nullish(),
	goal_id: z.string().nullish(),
	habit_id: z.string().nullish(),
	color: z.string().max(20).nullish(),
});
export type EventInput = z.infer<typeof eventInput>;
/** PATCH body: any field, and no defaults (so a missing all_day leaves it as it is). */
export const eventPatchInput = eventInput.extend({ all_day: z.boolean().optional() }).partial();

export type EditScope = "this" | "following" | "all";

// ---------------------------------------------------------------------------
// API responses

/** One day of the month view: active habits due that day and how many were done. */
export interface HabitDaySummary {
	date: string;
	due: number;
	done: number;
}

export type HabitWithStats = Habit & { stats: HabitStats; goal_title: string | null };

export type GoalWithProgress = Goal & {
	progress: GoalProgress;
	needs_attention: boolean;
	habits: { id: string; name: string; kind: string; rate_30: number | null; current_streak: number; streak_unit: string }[];
	last_checkin: Pick<GoalCheckin, "date" | "value" | "note"> | null;
	/** Finance goals per month: each month's value since start. */
	months?: { month: string; value: number }[];
	/** Nutrition goals per week: each week's value (keyed by its Monday) since start. */
	weeks?: { week: string; value: number }[];
};

export interface DayOverviewResponse {
	date: string;
	/** The real today, in the settings time zone. */
	today: string;
	weekday: string;
	timezone: string;
	is_today: boolean;
	events: Occurrence[];
	habits: HabitWithStats[];
	goals: GoalWithProgress[];
}

export interface CalendarSourceInfo {
	id: string;
	name: string;
	kind: "ics";
	/** The start of the address only; the full secret address isn't sent back. */
	url_hint: string;
	color: string | null;
	enabled: number;
	last_synced_at: string | null;
	last_error: string | null;
	event_count: number;
}
