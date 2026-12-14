// Habit streaks and completion rates, computed from the day logs.
//
// - Only due days count: every day for 'daily', the chosen weekdays for
//   'weekdays'. 'per_week' habits ("gym 3x a week") count whole weeks.
// - Today not logged yet doesn't break a streak: it is "open".
// - A due day logged 'missed', or a past due day with no log, breaks it.
// - 'skipped' days are passed over: they neither break nor extend a streak.
// - Avoid habits use the same rule on their daily "stayed clean" tick, and
//   also report days since the last slip.
import type { DayState, Habit, HabitLog, HabitStats } from "@life-optimizer/shared/life";
import { addDays, daysBetween, eachDay, weekStart, weekdayIndex } from "./dates";

type HabitDef = Pick<Habit, "kind" | "schedule" | "weekdays" | "per_week" | "target_count" | "start_date">;
type Log = Pick<HabitLog, "date" | "status" | "count">;

export const WEEKDAY_BITS = [1, 2, 4, 8, 16, 32, 64] as const;

export function isDue(h: HabitDef, date: string): boolean {
	if (date < h.start_date) return false;
	if (h.schedule === "weekdays") return ((h.weekdays ?? 127) & WEEKDAY_BITS[weekdayIndex(date)]) !== 0;
	return true;
}

const isDone = (h: HabitDef, log: Log | undefined) => !!log && log.status === "done" && log.count >= h.target_count;

export function dayState(h: HabitDef, log: Log | undefined, date: string, today: string): DayState {
	if (date > today || !isDue(h, date)) {
		// A per_week habit is "due" any day; a tick on a non-due day of a weekdays habit still shows.
		if (log?.status === "done" && date <= today && date >= h.start_date) return isDone(h, log) ? "done" : "partial";
		return "not_due";
	}
	if (!log) return date === today ? "open" : "unlogged";
	if (log.status === "skipped") return "skipped";
	if (log.status === "missed") return "missed";
	if (isDone(h, log)) return "done";
	return date === today ? "open" : "partial";
}

const ratio = (done: number, due: number) => (due ? Math.round((done / due) * 1000) / 1000 : null);

export function habitStats(h: HabitDef, logs: Log[], today: string): HabitStats {
	const byDate = new Map(logs.map((l) => [l.date, l]));
	const first = h.start_date;
	const todayLog = byDate.get(today);
	const stats: HabitStats = {
		// per_week habits can be done any day of the week
		due_today: isDue(h, today),
		today: dayState(h, todayLog, today, today),
		today_count: todayLog?.status === "done" ? todayLog.count : 0,
		streak_unit: h.schedule === "per_week" ? "week" : "day",
		current_streak: 0,
		best_streak: 0,
		rate_7: null,
		rate_30: null,
		rate_90: null,
		week_done: null,
		days_since_last_slip: null,
		last_slip: null,
		last_7: [...eachDay(addDays(today, -6), today)].map((date) => ({ date, state: dayState(h, byDate.get(date), date, today) })),
	};
	if (today < first) return stats;

	if (h.schedule === "per_week") perWeek(h, byDate, today, stats);
	else daily(h, byDate, today, stats);

	if (h.kind === "avoid") {
		let last: string | null = null;
		for (const l of logs) if (l.status === "missed" && l.date <= today && (!last || l.date > last)) last = l.date;
		stats.last_slip = last;
		stats.days_since_last_slip = daysBetween(last ?? addDays(first, -1), today);
	}
	return stats;
}

function daily(h: HabitDef, byDate: Map<string, Log>, today: string, stats: HabitStats) {
	let run = 0;
	let best = 0;
	for (const date of eachDay(h.start_date, today)) {
		if (!isDue(h, date)) continue;
		const s = dayState(h, byDate.get(date), date, today);
		if (s === "done") best = Math.max(best, ++run);
		else if (s === "skipped" || s === "open") continue;
		else run = 0;
	}
	stats.current_streak = run;
	stats.best_streak = best;
	const rate = (n: number) => {
		let done = 0;
		let due = 0;
		for (const date of eachDay(maxDate(addDays(today, -(n - 1)), h.start_date), today)) {
			if (!isDue(h, date)) continue;
			const s = dayState(h, byDate.get(date), date, today);
			if (s === "skipped" || s === "open") continue;
			due++;
			if (s === "done") done++;
		}
		return ratio(done, due);
	};
	stats.rate_7 = rate(7);
	stats.rate_30 = rate(30);
	stats.rate_90 = rate(90);
}

function perWeek(h: HabitDef, byDate: Map<string, Log>, today: string, stats: HabitStats) {
	const target = h.per_week ?? 1;
	const weekNeed = (monday: string) => {
		let available = 0;
		for (const date of eachDay(monday, addDays(monday, 6))) {
			if (date < h.start_date) continue;
			if (byDate.get(date)?.status === "skipped") continue;
			available++;
		}
		return Math.min(target, available);
	};
	const weekDone = (monday: string) => {
		let n = 0;
		for (const date of eachDay(monday, addDays(monday, 6))) if (date >= h.start_date && date <= today && isDone(h, byDate.get(date))) n++;
		return n;
	};
	let run = 0;
	let best = 0;
	const current = weekStart(today);
	for (let monday = weekStart(h.start_date); monday <= current; monday = addDays(monday, 7)) {
		const need = weekNeed(monday);
		const done = weekDone(monday);
		if (need === 0) continue;
		if (done >= need) best = Math.max(best, ++run);
		else if (monday === current) continue; // the running week is still open
		else run = 0;
	}
	stats.current_streak = run;
	stats.best_streak = best;
	stats.week_done = weekDone(current);
	const rate = (n: number) => {
		const from = maxDate(addDays(today, -(n - 1)), h.start_date);
		let done = 0;
		for (const date of eachDay(from, today)) if (isDone(h, byDate.get(date))) done++;
		const days = daysBetween(from, today) + 1;
		return days > 0 ? Math.min(1, ratio(done, (target * days) / 7) ?? 0) : null;
	};
	stats.rate_7 = rate(7);
	stats.rate_30 = rate(30);
	stats.rate_90 = rate(90);
}

const maxDate = (a: string, b: string) => (a > b ? a : b);

/** Share of due days done between from and today (0..1), null when nothing was due. per_week: done days vs per_week × weeks. */
export function rateSince(h: HabitDef, logs: Log[], from: string, today: string): number | null {
	const byDate = new Map(logs.map((l) => [l.date, l]));
	const start = maxDate(from, h.start_date);
	if (start > today) return null;
	if (h.schedule === "per_week") {
		let done = 0;
		for (const date of eachDay(start, today)) if (isDone(h, byDate.get(date))) done++;
		return Math.min(1, ratio(done, ((h.per_week ?? 1) * (daysBetween(start, today) + 1)) / 7) ?? 0);
	}
	let done = 0;
	let due = 0;
	for (const date of eachDay(start, today)) {
		if (!isDue(h, date)) continue;
		const s = dayState(h, byDate.get(date), date, today);
		if (s === "skipped" || s === "open") continue;
		due++;
		if (s === "done") done++;
	}
	return ratio(done, due);
}
