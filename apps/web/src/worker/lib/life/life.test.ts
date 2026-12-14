import { describe, expect, it } from "vitest";
import type { CalendarEvent, EventException, Habit, HabitLog } from "@life-optimizer/shared/life";
import type { Tx } from "../analytics";
import { addDays, localDate, toUtc, utcToWall, wallToUtc, weekStart } from "./dates";
import { financeValue, manualValue, needsAttention, progress } from "./goals";
import { expandEvents, splitRule, validateRRule } from "./recurrence";
import { habitStats } from "./streaks";

const TZ = "Europe/Amsterdam";

describe("dates", () => {
	it("converts wall time across daylight saving", () => {
		expect(wallToUtc("2026-07-01T09:00:00", TZ)).toBe("2026-07-01T07:00:00.000Z");
		expect(wallToUtc("2026-12-01T09:00:00", TZ)).toBe("2026-12-01T08:00:00.000Z");
		// Fall back on 2026-10-25: 02:30 happens twice, the earlier one wins.
		expect(wallToUtc("2026-10-25T02:30:00", TZ)).toBe("2026-10-25T00:30:00.000Z");
		// Spring forward on 2026-03-29: 02:30 doesn't exist, moved forward.
		expect(utcToWall(wallToUtc("2026-03-29T02:30:00", TZ), TZ)).toBe("2026-03-29T03:30:00");
	});
	it("finds local dates and weeks", () => {
		expect(localDate("2026-12-04T23:30:00Z", TZ)).toBe("2026-12-05");
		expect(localDate("2026-12-04T23:30:00Z", "America/New_York")).toBe("2026-12-04");
		expect(weekStart("2026-12-06")).toBe("2026-11-30");
		expect(toUtc("2026-12-04T10:00", TZ)).toBe("2026-12-04T09:00:00.000Z");
		expect(toUtc("2026-12-04T10:00:00+06:00", TZ)).toBe("2026-12-04T04:00:00.000Z");
	});
});

const habit = (h: Partial<Habit> = {}): Habit => ({
	id: "h",
	name: "Gym",
	kind: "build",
	goal_id: null,
	area: "fitness",
	schedule: "daily",
	weekdays: null,
	per_week: null,
	target_count: 1,
	unit: null,
	start_date: "2026-11-01",
	archived_at: null,
	color: null,
	icon: null,
	sort_order: 0,
	...h,
});
const done = (date: string, count = 1): HabitLog => ({ habit_id: "h", date, status: "done", count, note: null });
const log = (date: string, status: HabitLog["status"]): HabitLog => ({ habit_id: "h", date, status, count: 0, note: null });
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

describe("habit streaks", () => {
	it("counts a daily streak and keeps it while today is open", () => {
		const s = habitStats(habit(), days("2026-11-25", 9).map((d) => done(d)), "2026-12-04");
		expect(s.today).toBe("open");
		expect(s.current_streak).toBe(9);
		expect(s.best_streak).toBe(9);
	});
	it("breaks on a missed or unlogged day, and passes over skipped days", () => {
		const logs = [done("2026-11-28"), done("2026-11-29"), log("2026-11-30", "missed"), done("2026-12-01"), log("2026-12-02", "skipped"), done("2026-12-03"), done("2026-12-04")];
		const s = habitStats(habit({ start_date: "2026-11-28" }), logs, "2026-12-04");
		expect(s.current_streak).toBe(3);
		expect(s.best_streak).toBe(3);
		const gap = habitStats(habit({ start_date: "2026-12-01" }), [done("2026-12-01"), done("2026-12-03")], "2026-12-04");
		expect(gap.current_streak).toBe(1); // 12-02 unlogged broke it, today open
		expect(gap.last_7.find((d) => d.date === "2026-12-02")?.state).toBe("unlogged");
	});
	it("only counts the chosen weekdays", () => {
		// Mon, Wed, Fri = 1 + 4 + 16
		const h = habit({ schedule: "weekdays", weekdays: 21, start_date: "2026-11-16" });
		const logs = ["2026-11-16", "2026-11-18", "2026-11-20", "2026-11-23", "2026-11-25", "2026-11-27", "2026-11-30", "2026-12-02", "2026-12-04"].map((d) => done(d));
		const s = habitStats(h, logs, "2026-12-05"); // Saturday, not due
		expect(s.due_today).toBe(false);
		expect(s.current_streak).toBe(9);
		expect(s.rate_7).toBe(1);
	});
	it("needs target_count for a day to be done", () => {
		const h = habit({ target_count: 8, start_date: "2026-12-03" });
		const s = habitStats(h, [done("2026-12-03", 8), done("2026-12-04", 3)], "2026-12-04");
		expect(s.today).toBe("open");
		expect(s.today_count).toBe(3);
		expect(s.current_streak).toBe(1);
	});
	it("counts weeks for per_week habits", () => {
		const h = habit({ schedule: "per_week", per_week: 3, start_date: "2026-11-09" });
		const logs = ["2026-11-09", "2026-11-11", "2026-11-13", "2026-11-16", "2026-11-17", "2026-11-23", "2026-11-24", "2026-11-26", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-04"].map((d) =>
			done(d),
		);
		const s = habitStats(h, logs, "2026-12-04");
		// weeks: 11-09 ok, 11-16 only 2 (break), 11-23 ok, 11-30 ok (4)
		expect(s.streak_unit).toBe("week");
		expect(s.current_streak).toBe(2);
		expect(s.best_streak).toBe(2);
		expect(s.week_done).toBe(4);
	});
	it("tracks days since the last slip for avoid habits", () => {
		const h = habit({ kind: "avoid", name: "No sugar", start_date: "2026-11-20" });
		const logs = [...days("2026-11-20", 15).map((d) => done(d)).filter((l) => l.date !== "2026-11-27"), log("2026-11-27", "missed")];
		const s = habitStats(h, logs, "2026-12-04");
		expect(s.last_slip).toBe("2026-11-27");
		expect(s.days_since_last_slip).toBe(7);
		expect(s.current_streak).toBe(7);
		expect(s.best_streak).toBe(7);
	});
});

const ev = (e: Partial<CalendarEvent>): CalendarEvent => ({
	id: "e",
	title: "Standup",
	notes: null,
	location: null,
	all_day: 0,
	start: "2026-10-19T07:00:00.000Z", // Monday 09:00 CEST
	end: "2026-10-19T07:30:00.000Z",
	timezone: TZ,
	rrule: null,
	area: null,
	goal_id: null,
	habit_id: null,
	color: null,
	source: "app",
	source_id: null,
	external_id: null,
	created_by: "user",
	...e,
});

describe("recurrence", () => {
	it("validates the supported subset", () => {
		expect(validateRRule("FREQ=WEEKLY;BYDAY=MO,WE")).toBeNull();
		expect(validateRRule("FREQ=HOURLY")).toMatch(/FREQ must be/);
		expect(validateRRule("FREQ=DAILY;BYHOUR=9")).toMatch(/unsupported/);
		expect(validateRRule("FREQ=DAILY;BYHOUR=9", false)).toBeNull();
		expect(validateRRule("INTERVAL=2")).toMatch(/FREQ is required/);
	});
	it("keeps the wall-clock time across a daylight-saving change", () => {
		const occ = expandEvents([ev({ rrule: "FREQ=WEEKLY;BYDAY=MO" })], [], "2026-10-19", "2026-11-02", TZ);
		expect(occ.map((o) => o.start)).toEqual(["2026-10-19T07:00:00.000Z", "2026-10-26T08:00:00.000Z", "2026-11-02T08:00:00.000Z"]);
		expect(occ.map((o) => o.occurrence_date)).toEqual(["2026-10-19", "2026-10-26", "2026-11-02"]);
	});
	it("applies COUNT, UNTIL and exceptions", () => {
		const e = ev({ rrule: "FREQ=DAILY;COUNT=5" });
		const x: EventException[] = [
			{ event_id: "e", occurrence_date: "2026-10-20", cancelled: 1, override: null },
			{ event_id: "e", occurrence_date: "2026-10-21", cancelled: 0, override: JSON.stringify({ title: "Moved standup", start: "2026-10-21T12:00:00.000Z", end: "2026-10-21T12:30:00.000Z" }) },
		];
		const occ = expandEvents([e], x, "2026-10-01", "2026-10-31", TZ);
		expect(occ.map((o) => o.occurrence_date)).toEqual(["2026-10-19", "2026-10-21", "2026-10-22", "2026-10-23"]);
		expect(occ[1]).toMatchObject({ title: "Moved standup", start: "2026-10-21T12:00:00.000Z" });
		const until = expandEvents([ev({ rrule: "FREQ=DAILY;UNTIL=20261021T235959Z" })], [], "2026-10-01", "2026-10-31", TZ);
		expect(until).toHaveLength(3);
	});
	it("expands all-day and multi-day events by local date", () => {
		const trip = ev({ all_day: 1, start: "2026-12-10", end: "2026-12-13", title: "Trip" });
		expect(expandEvents([trip], [], "2026-12-12", "2026-12-12", TZ)).toHaveLength(1);
		expect(expandEvents([trip], [], "2026-12-13", "2026-12-20", TZ)).toHaveLength(0);
		const bday = ev({ all_day: 1, start: "2020-03-05", end: "2020-03-06", rrule: "FREQ=YEARLY", title: "Birthday" });
		expect(expandEvents([bday], [], "2027-01-01", "2027-12-31", TZ).map((o) => o.start)).toEqual(["2027-03-05"]);
	});
	it("sorts all-day first, then by start, and marks imported events read-only", () => {
		const occ = expandEvents(
			[ev({ id: "a", title: "Late", start: "2026-12-04T15:00:00.000Z", end: "2026-12-04T16:00:00.000Z" }), ev({ id: "b", all_day: 1, start: "2026-12-04", end: "2026-12-05", title: "Holiday", source: "ics" })],
			[],
			"2026-12-04",
			"2026-12-04",
			TZ,
		);
		expect(occ.map((o) => o.title)).toEqual(["Holiday", "Late"]);
		expect(occ[0].read_only).toBe(true);
	});
	it("splits a series for 'this and following'", () => {
		const e = ev({ rrule: "FREQ=DAILY;COUNT=10" });
		const { before, after } = splitRule(e, "2026-10-23");
		expect(before).toBe("FREQ=DAILY;UNTIL=20261022T235959Z");
		expect(after).toBe("FREQ=DAILY;COUNT=6");
		expect(expandEvents([ev({ rrule: before })], [], "2026-10-01", "2026-11-30", TZ)).toHaveLength(4);
	});
});

const tx = (date: string, amount: number, category: string, merchant = "Shop"): Tx =>
	({ id: date + amount, statement_id: "s", date, description: merchant, merchant, merchant_key: merchant.toLowerCase(), amount, currency: "EUR", category, category_source: "ai", raw_merchant: merchant, variant_key: "" }) as Tx;

describe("goals", () => {
	const base = { metric: "manual" as const, direction: "at_least" as const, baseline_value: 0, target_value: 100, aggregate: "sum" as const, start_date: "2026-11-01", target_date: "2026-12-31", status: "active" as const, finance_rule: null };
	it("sums or takes the latest check-in", () => {
		const c = [
			{ date: "2026-11-03", value: 10 },
			{ date: "2026-11-10", value: 12 },
			{ date: "2026-10-01", value: 99 },
		];
		expect(manualValue({ aggregate: "sum", start_date: "2026-11-01" }, c)).toEqual({ value: 22, as_of: "2026-11-10" });
		expect(manualValue({ aggregate: "latest", start_date: "2026-11-01" }, c)).toEqual({ value: 12, as_of: "2026-11-10" });
	});
	it("computes pace on a straight line", () => {
		// 2026-12-01 is 30 of 60 days in: expected 50
		expect(progress(base, 50, null, "2026-12-01")).toMatchObject({ expected: 50, pace: "on_track", fraction: 0.5, days_left: 30 });
		expect(progress(base, 20, null, "2026-12-01").pace).toBe("behind");
		expect(progress(base, 80, null, "2026-12-01").pace).toBe("ahead");
		expect(progress(base, 100, null, "2026-12-01").pace).toBe("achieved");
		// Weight from 80 down to 75
		const weight = { ...base, direction: "at_most" as const, baseline_value: 80, target_value: 75, aggregate: "latest" as const };
		expect(progress(weight, 77.5, null, "2026-12-01")).toMatchObject({ fraction: 0.5, pace: "on_track" });
		expect(progress(weight, 74.8, null, "2026-12-01").pace).toBe("achieved");
	});
	it("judges monthly finance goals against the target", () => {
		const g = { ...base, metric: "finance" as const, direction: "at_most" as const, target_value: 150, start_date: "2026-09-01", target_date: null, finance_rule: JSON.stringify({ measure: "category_spend", category: "Eating Out", per: "month" }) };
		const txs = [tx("2026-09-03", -90, "Eating Out"), tx("2026-10-03", -120, "Eating Out"), tx("2026-10-10", -60, "Eating Out"), tx("2026-10-12", -40, "Groceries"), tx("2026-08-03", -500, "Eating Out")];
		const f = financeValue(g, { measure: "category_spend", category: "Eating Out", per: "month" }, txs);
		expect(f.months).toEqual([
			{ month: "2026-09", value: 90 },
			{ month: "2026-10", value: 180 },
		]);
		expect(f).toMatchObject({ value: 180, as_of: "2026-10" });
		expect(progress(g, f.value, f.as_of, "2026-12-04").pace).toBe("behind");
		expect(progress(g, 140, "2026-10", "2026-12-04").pace).toBe("on_track");
	});
	it("flags goals that need attention", () => {
		expect(needsAttention({ status: "active", target_date: "2026-12-10" }, { pace: "on_track" }, "2026-12-04")).toBe(true);
		expect(needsAttention({ status: "active", target_date: "2027-06-01" }, { pace: "on_track" }, "2026-12-04")).toBe(false);
		expect(needsAttention({ status: "active", target_date: null }, { pace: "behind" }, "2026-12-04")).toBe(true);
		expect(needsAttention({ status: "paused", target_date: null }, { pace: "behind" }, "2026-12-04")).toBe(false);
	});
});
