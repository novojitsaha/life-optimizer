// Read-only calendar, habit and goal tools for the AI (chat and /mcp). Same
// shape as the finance tools; results are never cached because a habit tick
// changes them without a data_version bump.
import { z } from "zod";
import { AREAS } from "@life-optimizer/shared/life";
import type { FinanceTool } from "../tools";
import { addDays, daysBetween, utcToWall } from "./dates";
import { listOccurrences } from "./events";
import { dayOverview, fmtTime, goalLine } from "./overview";
import { dayState, rateSince } from "./streaks";
import { findGoal, findHabit, getSettings, habitLogs, listGoals, listHabits, localToday, type HabitWithStats } from "./store";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tool = <S extends z.ZodObject>(t: FinanceTool<S>) => ({ cache: false, lazyData: true, ...t });

const habitOut = (h: HabitWithStats) => ({
	id: h.id,
	name: h.name,
	kind: h.kind,
	schedule: h.schedule === "weekdays" ? `weekdays ${weekdayNames(h.weekdays)}` : h.schedule === "per_week" ? `${h.per_week}x per week` : "daily",
	target: h.target_count > 1 ? `${h.target_count}${h.unit ? ` ${h.unit}` : ""} a day` : undefined,
	goal: h.goal_title ?? undefined,
	today: h.stats.due_today ? h.stats.today : "not_due",
	today_count: h.target_count > 1 ? h.stats.today_count : undefined,
	current_streak: `${h.stats.current_streak} ${h.stats.streak_unit}s`,
	best_streak: `${h.stats.best_streak} ${h.stats.streak_unit}s`,
	this_week: h.schedule === "per_week" ? `${h.stats.week_done}/${h.per_week}` : undefined,
	rate_7: h.stats.rate_7,
	rate_30: h.stats.rate_30,
	days_since_last_slip: h.kind === "avoid" ? h.stats.days_since_last_slip : undefined,
	last_slip: h.kind === "avoid" ? h.stats.last_slip : undefined,
	archived: h.archived_at ? true : undefined,
});

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekdayNames = (mask: number | null) => DAYS.filter((_, i) => ((mask ?? 127) >> i) & 1).join(",");

const occOut = (tz: string) => (o: Awaited<ReturnType<typeof listOccurrences>>[number]) => ({
	event_id: o.event_id,
	occurrence_date: o.occurrence_date,
	title: o.title,
	date: o.all_day ? o.start : utcToWall(o.start, tz).slice(0, 10),
	time: fmtTime(o, tz),
	end_date: o.all_day && addDays(o.end, -1) !== o.start ? addDays(o.end, -1) : undefined,
	location: o.location ?? undefined,
	notes: o.notes ? o.notes.slice(0, 200) : undefined,
	repeats: o.recurring || undefined,
	read_only: o.read_only || undefined,
});

export const LIFE_TOOLS = [
	tool({
		name: "day_overview",
		description:
			"Everything for one day: calendar events, every habit with today's state (done, open, missed, skipped) and streaks, and active goals that are behind pace or due within 14 days. Start here for questions about today, tomorrow or a specific day.",
		inputSchema: z.object({ date: date.optional().describe("YYYY-MM-DD; default today") }),
		async execute(_d, q, db, getData) {
			const o = await dayOverview(db, q.date, getData);
			return {
				date: o.date,
				weekday: o.weekday,
				timezone: o.timezone,
				is_today: o.is_today,
				events: o.events.map(occOut(o.timezone)),
				habits: o.habits.map(habitOut),
				goals_needing_attention: o.goals.map((g) => ({ id: g.id, summary: goalLine(g), pace: g.progress.pace, days_left: g.progress.days_left })),
			};
		},
	}),
	tool({
		name: "get_agenda",
		description:
			"Calendar events between two dates (repeating events expanded), grouped by day, optionally filtered by text in the title, location or notes. Use for 'what's on this week', 'when is my dentist appointment'. Each event has event_id and occurrence_date, needed to change it.",
		inputSchema: z.object({
			from: date.describe("First day, YYYY-MM-DD"),
			to: date.describe("Last day, YYYY-MM-DD (at most 92 days after from)"),
			query: z.string().optional().describe("Only events whose title, location or notes contain this"),
		}),
		async execute(_d, q, db) {
			const { timezone } = await getSettings(db);
			const to = daysBetween(q.from, q.to) > 92 ? addDays(q.from, 92) : q.to;
			const occ = (await listOccurrences(db, q.from, to, timezone, { query: q.query })).map(occOut(timezone));
			const days: Record<string, ReturnType<ReturnType<typeof occOut>>[]> = {};
			for (const o of occ.slice(0, 150)) (days[o.date] ??= []).push(o);
			return { from: q.from, to, timezone, count: occ.length, truncated: occ.length > 150 || undefined, days };
		},
	}),
	tool({
		name: "habit_status",
		description:
			"Habits with their kind (build = do it, avoid = stay away from a vice), schedule, today's state, current and best streak, completion rates over 7 and 30 days, and for avoid habits the days since the last slip. Optionally one habit by name.",
		inputSchema: z.object({
			habit: z.string().optional().describe("Habit name (fuzzy) or id; omit for all habits"),
			include_archived: z.boolean().optional(),
		}),
		async execute(_d, q, db) {
			const today = await localToday(db);
			if (q.habit) {
				const h = await findHabit(db, q.habit);
				if (!h) return { error: `No habit matches "${q.habit}".`, habits: (await listHabits(db, today)).map((x) => x.name) };
				const [one] = await listHabits(db, today, { ids: [h.id], includeArchived: true });
				return { today, habits: [habitOut(one)] };
			}
			return { today, habits: (await listHabits(db, today, { includeArchived: q.include_archived })).map(habitOut) };
		},
	}),
	tool({
		name: "habit_history",
		description: "One habit day by day between two dates: done, partial, missed (avoid habits: slipped), skipped, unlogged or not due, with the share done.",
		inputSchema: z.object({ habit: z.string().describe("Habit name (fuzzy) or id"), from: date, to: date.optional().describe("default today") }),
		async execute(_d, q, db) {
			const today = await localToday(db);
			const h = await findHabit(db, q.habit);
			if (!h) return { error: `No habit matches "${q.habit}".` };
			const to = q.to && q.to < today ? q.to : today;
			const from = daysBetween(q.from, to) > 180 ? addDays(to, -180) : q.from;
			const logs = await habitLogs(db, h.id, from, to);
			const byDate = new Map(logs.map((l) => [l.date, l]));
			const days: { date: string; state: string; count?: number; note?: string }[] = [];
			for (let d = from; d <= to; d = addDays(d, 1)) {
				const l = byDate.get(d);
				days.push({ date: d, state: dayState(h, l, d, today), count: h.target_count > 1 && l ? l.count : undefined, note: l?.note ?? undefined });
			}
			return { habit: h.name, kind: h.kind, from, to, rate: rateSince(h, logs, from, to), days };
		},
	}),
	tool({
		name: "goal_status",
		description:
			"Goals with target, current value (and the date or month it's from), pace (ahead, on_track, behind, achieved), deadline, linked habits and their rates, and the last check-in. Finance goals are computed from the transactions, per month. Optionally one goal by name.",
		inputSchema: z.object({
			goal: z.string().optional().describe("Goal title (fuzzy) or id; omit for all"),
			status: z.enum(["active", "paused", "achieved", "dropped", "all"]).optional().describe("default active"),
			area: z.enum(AREAS).optional(),
		}),
		async execute(_d, q, db, getData) {
			const today = await localToday(db);
			let ids: string[] | undefined;
			if (q.goal) {
				const g = await findGoal(db, q.goal);
				if (!g) return { error: `No goal matches "${q.goal}".` };
				ids = [g.id];
			}
			const goals = await listGoals(db, today, getData, { status: ids ? "all" : (q.status ?? "active"), area: q.area, ids });
			return {
				today,
				goals: goals.map((g) => ({
					id: g.id,
					title: g.title,
					why: g.why ?? undefined,
					area: g.area,
					status: g.status,
					metric: g.metric,
					target: g.target_value !== null ? { value: g.target_value, unit: g.unit, direction: g.direction } : undefined,
					current: g.progress.current,
					as_of: g.progress.as_of,
					expected_now: g.progress.expected ?? undefined,
					pace: g.progress.pace,
					start_date: g.start_date,
					target_date: g.target_date,
					days_left: g.progress.days_left,
					months: g.months?.slice(-6),
					habits: g.habits.length ? g.habits : undefined,
					last_checkin: g.last_checkin ?? undefined,
				})),
			};
		},
	}),
];
