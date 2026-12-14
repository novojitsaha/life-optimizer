// Database access for habits, goals and settings, shared by the API routes
// and the AI tools so both always agree.
import type { Goal, GoalCheckin, GoalInput, GoalWithProgress, Habit, HabitDaySummary, HabitInput, HabitLog, HabitWithStats } from "@life-optimizer/shared/life";
import type { Data } from "../data";
import { addDays, eachDay, isValidTimeZone, today as todayIn } from "./dates";
import { nutritionValue } from "../meals/nutrition";
import { financeValue, manualValue, needsAttention, parseFinanceRule, parseNutritionRule, progress } from "./goals";
import { dayState, habitStats, rateSince } from "./streaks";

const now = () => new Date().toISOString();
export const newId = () => crypto.randomUUID();

// ---------------------------------------------------------------------------
// Settings

export interface Settings {
	timezone: string;
	week_start: "monday" | "sunday";
}

export async function getSettings(db: D1Database): Promise<Settings> {
	const { results } = await db.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
	const m = Object.fromEntries(results.map((r) => [r.key, r.value]));
	const timezone = m.timezone && isValidTimeZone(m.timezone) ? m.timezone : "Europe/Amsterdam";
	return { timezone, week_start: m.week_start === "sunday" ? "sunday" : "monday" };
}

export async function setSettings(db: D1Database, s: Partial<Settings>): Promise<void> {
	const stmts = Object.entries(s)
		.filter(([, v]) => v !== undefined)
		.map(([k, v]) => db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(k, String(v)));
	if (stmts.length) await db.batch(stmts);
}

export const localToday = async (db: D1Database) => todayIn((await getSettings(db)).timezone);

// ---------------------------------------------------------------------------
// Habits

export type { HabitWithStats, GoalWithProgress } from "@life-optimizer/shared/life";

/** Logs needed for streaks: from start (best streak) — capped to the last ~2 years. */
async function logsFor(db: D1Database, ids: string[], from: string): Promise<Map<string, HabitLog[]>> {
	const out = new Map<string, HabitLog[]>(ids.map((id) => [id, []]));
	if (!ids.length) return out;
	const { results } = await db
		.prepare(`SELECT habit_id, date, status, count, note FROM habit_logs WHERE date >= ? AND habit_id IN (${ids.map(() => "?").join(",")}) ORDER BY date`)
		.bind(from, ...ids)
		.all<HabitLog>();
	for (const l of results) out.get(l.habit_id)?.push(l);
	return out;
}

export async function listHabits(db: D1Database, today: string, opts: { includeArchived?: boolean; ids?: string[] } = {}): Promise<HabitWithStats[]> {
	const where = [opts.includeArchived ? "1 = 1" : "h.archived_at IS NULL"];
	const binds: string[] = [];
	if (opts.ids) {
		if (!opts.ids.length) return [];
		where.push(`h.id IN (${opts.ids.map(() => "?").join(",")})`);
		binds.push(...opts.ids);
	}
	const { results: habits } = await db
		.prepare(`SELECT h.*, g.title AS goal_title FROM habits h LEFT JOIN goals g ON g.id = h.goal_id WHERE ${where.join(" AND ")} ORDER BY h.archived_at IS NOT NULL, h.sort_order, h.created_at`)
		.bind(...binds)
		.all<Habit & { goal_title: string | null }>();
	const logs = await logsFor(db, habits.map((h) => h.id), addDays(today, -730));
	return habits.map((h) => ({ ...h, stats: habitStats(h, logs.get(h.id) ?? [], today) }));
}

export async function getHabit(db: D1Database, id: string): Promise<Habit | null> {
	return db.prepare("SELECT * FROM habits WHERE id = ?").bind(id).first<Habit>();
}

/** Finds an active habit by id or by name (exact, then containing). */
export async function findHabit(db: D1Database, query: string): Promise<Habit | null> {
	const byId = await getHabit(db, query);
	if (byId) return byId;
	const { results } = await db.prepare("SELECT * FROM habits WHERE archived_at IS NULL ORDER BY sort_order").all<Habit>();
	const q = query.toLowerCase().trim();
	return results.find((h) => h.name.toLowerCase() === q) ?? results.find((h) => h.name.toLowerCase().includes(q) || q.includes(h.name.toLowerCase())) ?? null;
}

function habitColumns(h: Partial<HabitInput>) {
	const cols: Record<string, unknown> = {};
	for (const k of ["name", "kind", "goal_id", "area", "schedule", "weekdays", "per_week", "target_count", "unit", "start_date", "color", "icon", "sort_order"] as const) {
		if (h[k] !== undefined) cols[k] = h[k];
	}
	if (cols.schedule === "daily") Object.assign(cols, { weekdays: null, per_week: null });
	if (cols.schedule === "weekdays") cols.per_week = null;
	if (cols.schedule === "per_week") cols.weekdays = null;
	return cols;
}

export function habitScheduleError(h: Partial<HabitInput>): string | null {
	if (h.schedule === "weekdays" && !h.weekdays) return "Pick at least one weekday.";
	if (h.schedule === "per_week" && !h.per_week) return "Set how many times per week.";
	return null;
}

export async function createHabit(db: D1Database, input: HabitInput, today: string): Promise<string> {
	const id = newId();
	const cols = { id, ...habitColumns(input), start_date: input.start_date ?? today };
	if (input.sort_order === undefined) {
		const max = await db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM habits").first<{ n: number }>();
		Object.assign(cols, { sort_order: max?.n ?? 0 });
	}
	const keys = Object.keys(cols);
	await db.prepare(`INSERT INTO habits (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...Object.values(cols)).run();
	return id;
}

export async function updateHabit(db: D1Database, id: string, input: Partial<HabitInput> & { archived?: boolean }): Promise<boolean> {
	const cols: Record<string, unknown> = habitColumns(input);
	if (input.archived !== undefined) cols.archived_at = input.archived ? now() : null;
	cols.updated_at = now();
	const keys = Object.keys(cols);
	const res = await db.prepare(`UPDATE habits SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(cols), id).run();
	return res.meta.changes > 0;
}

/** Deletes a habit with no logs; archives one that has history. */
export async function deleteHabit(db: D1Database, id: string): Promise<"deleted" | "archived" | null> {
	const logs = await db.prepare("SELECT COUNT(*) AS n FROM habit_logs WHERE habit_id = ?").bind(id).first<{ n: number }>();
	if (logs?.n) return (await updateHabit(db, id, { archived: true })) ? "archived" : null;
	const res = await db.prepare("DELETE FROM habits WHERE id = ?").bind(id).run();
	return res.meta.changes ? "deleted" : null;
}

export async function getHabitLog(db: D1Database, habitId: string, date: string): Promise<HabitLog | null> {
	return db.prepare("SELECT habit_id, date, status, count, note FROM habit_logs WHERE habit_id = ? AND date = ?").bind(habitId, date).first<HabitLog>();
}

export async function setHabitLog(db: D1Database, habit: Pick<Habit, "id" | "target_count">, date: string, log: { status: HabitLog["status"]; count?: number; note?: string | null }): Promise<HabitLog> {
	const count = log.count ?? (log.status === "done" ? habit.target_count : 0);
	await db
		.prepare(
			`INSERT INTO habit_logs (habit_id, date, status, count, note) VALUES (?, ?, ?, ?, ?)
			 ON CONFLICT (habit_id, date) DO UPDATE SET status = excluded.status, count = excluded.count, note = excluded.note, updated_at = excluded.updated_at`,
		)
		.bind(habit.id, date, log.status, count, log.note ?? null)
		.run();
	return { habit_id: habit.id, date, status: log.status, count, note: log.note ?? null };
}

export async function clearHabitLog(db: D1Database, habitId: string, date: string): Promise<void> {
	await db.prepare("DELETE FROM habit_logs WHERE habit_id = ? AND date = ?").bind(habitId, date).run();
}

export async function habitLogs(db: D1Database, habitId: string, from: string, to: string): Promise<HabitLog[]> {
	const { results } = await db.prepare("SELECT habit_id, date, status, count, note FROM habit_logs WHERE habit_id = ? AND date BETWEEN ? AND ? ORDER BY date").bind(habitId, from, to).all<HabitLog>();
	return results;
}

// ---------------------------------------------------------------------------
// Goals


/** Average share of due days done since the goal started, in percent. */
async function habitRate(db: D1Database, habitIds: string[], from: string, today: string): Promise<number | null> {
	if (!habitIds.length) return null;
	const habits = (await db.prepare(`SELECT * FROM habits WHERE id IN (${habitIds.map(() => "?").join(",")})`).bind(...habitIds).all<Habit>()).results;
	const logs = await logsFor(db, habitIds, from);
	const rates = habits.map((h) => rateSince(h, logs.get(h.id) ?? [], from, today)).filter((r): r is number => r !== null);
	return rates.length ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 1000) / 10 : null;
}

export async function listGoals(
	db: D1Database,
	today: string,
	getData: () => Promise<Data>,
	opts: { status?: string; ids?: string[]; area?: string } = {},
): Promise<GoalWithProgress[]> {
	const where: string[] = [];
	const binds: string[] = [];
	if (opts.status && opts.status !== "all") {
		where.push("status = ?");
		binds.push(opts.status);
	}
	if (opts.area) {
		where.push("area = ?");
		binds.push(opts.area);
	}
	if (opts.ids) {
		if (!opts.ids.length) return [];
		where.push(`id IN (${opts.ids.map(() => "?").join(",")})`);
		binds.push(...opts.ids);
	}
	const { results: goals } = await db
		.prepare(`SELECT * FROM goals ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 ELSE 2 END, sort_order, target_date IS NULL, target_date, created_at`)
		.bind(...binds)
		.all<Goal>();
	if (!goals.length) return [];
	const ids = goals.map((g) => g.id);
	const marks = ids.map(() => "?").join(",");
	const [checkins, linked] = await db.batch<GoalCheckin & { name?: string }>([
		db.prepare(`SELECT goal_id, date, value, note FROM goal_checkins WHERE goal_id IN (${marks}) ORDER BY date, id`).bind(...ids),
		db.prepare(`SELECT id, goal_id FROM habits WHERE archived_at IS NULL AND goal_id IN (${marks})`).bind(...ids),
	]);
	const linkedHabits = await listHabits(db, today, { ids: [...new Set((linked.results as unknown as { id: string }[]).map((h) => h.id))] });
	let data: Data | null = null;
	let meals: Awaited<ReturnType<typeof mealData>> | null = null;
	const out: GoalWithProgress[] = [];
	for (const g of goals) {
		const cs = (checkins.results as GoalCheckin[]).filter((c) => c.goal_id === g.id);
		const habits = linkedHabits.filter((h) => h.goal_id === g.id);
		let current: number | null = null;
		let asOf: string | null = null;
		let months: { month: string; value: number }[] | undefined;
		let weeks: { week: string; value: number }[] | undefined;
		if (g.metric === "manual") ({ value: current, as_of: asOf } = manualValue(g, cs));
		else if (g.metric === "habits") {
			current = await habitRate(db, habits.map((h) => h.id), g.start_date, today);
			asOf = current === null ? null : today;
		} else if (g.metric === "finance") {
			const rule = parseFinanceRule(g.finance_rule);
			if (rule) {
				data ??= await getData();
				const f = financeValue(g, rule, data.all);
				({ value: current, as_of: asOf } = f);
				if (rule.per === "month") months = f.months;
			}
		} else if (g.metric === "nutrition") {
			const rule = parseNutritionRule(g.nutrition_rule);
			if (rule) {
				meals ??= await mealData(db, Math.min(...goals.filter((x) => x.metric === "nutrition").map((x) => Date.parse(x.start_date))));
				const n = nutritionValue(g, rule, meals.logs, meals.targets, today);
				({ value: current, as_of: asOf } = n);
				if (rule.per === "week") weeks = n.weeks;
			}
		}
		const p = progress(g, current, asOf, today);
		const last = cs.at(-1);
		out.push({
			...g,
			progress: p,
			needs_attention: needsAttention(g, p, today),
			habits: habits.map((h) => ({ id: h.id, name: h.name, kind: h.kind, rate_30: h.stats.rate_30, current_streak: h.stats.current_streak, streak_unit: h.stats.streak_unit })),
			last_checkin: last ? { date: last.date, value: last.value, note: last.note } : null,
			...(months ? { months } : {}),
			...(weeks ? { weeks } : {}),
		});
	}
	return out;
}

/** Meal logs since `fromMs` and all nutrition targets, for nutrition goals. */
async function mealData(db: D1Database, fromMs: number) {
	const from = Number.isFinite(fromMs) ? new Date(fromMs).toISOString().slice(0, 10) : "0000-01-01";
	const [logs, targets] = await db.batch([
		db.prepare("SELECT date, status, kcal, protein_g, carbs_g, fat_g, fiber_g FROM meal_logs WHERE date >= ?").bind(from),
		db.prepare("SELECT valid_from, day_type, kcal, protein_g, carbs_g, fat_g, fiber_g FROM nutrition_targets"),
	]);
	return { logs: logs.results as MealLogRow[], targets: targets.results as TargetRow[] };
}
type MealLogRow = Parameters<typeof nutritionValue>[2][number];
type TargetRow = Parameters<typeof nutritionValue>[3][number];

export async function findGoal(db: D1Database, query: string): Promise<Goal | null> {
	const byId = await db.prepare("SELECT * FROM goals WHERE id = ?").bind(query).first<Goal>();
	if (byId) return byId;
	const { results } = await db.prepare("SELECT * FROM goals ORDER BY status = 'active' DESC, sort_order").all<Goal>();
	const q = query.toLowerCase().trim();
	return results.find((g) => g.title.toLowerCase() === q) ?? results.find((g) => g.title.toLowerCase().includes(q) || q.includes(g.title.toLowerCase())) ?? null;
}

function goalColumns(g: Partial<GoalInput>) {
	const cols: Record<string, unknown> = {};
	for (const k of ["title", "why", "area", "horizon", "parent_id", "metric", "direction", "baseline_value", "target_value", "unit", "aggregate", "start_date", "target_date", "status", "sort_order"] as const) {
		if (g[k] !== undefined) cols[k] = g[k];
	}
	if (g.finance_rule !== undefined) cols.finance_rule = g.finance_rule ? JSON.stringify(g.finance_rule) : null;
	if (g.nutrition_rule !== undefined) cols.nutrition_rule = g.nutrition_rule ? JSON.stringify(g.nutrition_rule) : null;
	return cols;
}

export function goalInputError(g: Partial<GoalInput>): string | null {
	if (g.metric === "finance" && !g.finance_rule) return "A finance goal needs a finance rule.";
	if (g.metric === "nutrition" && !g.nutrition_rule) return "A nutrition goal needs a nutrition rule.";
	if (g.finance_rule?.measure === "category_spend" && !g.finance_rule.category) return "Pick a category.";
	if (g.finance_rule?.measure === "merchant_spend" && !g.finance_rule.merchant) return "Pick a merchant.";
	if (g.metric && g.metric !== "none" && g.target_value == null) return "Set a target value.";
	if (g.start_date && g.target_date && g.target_date < g.start_date) return "The deadline is before the start date.";
	return null;
}

export async function createGoal(db: D1Database, input: GoalInput, today: string): Promise<string> {
	const id = newId();
	const cols = {
		id,
		...goalColumns(input),
		start_date: input.start_date ?? today,
		direction: input.direction ?? (input.metric === "finance" && input.finance_rule?.measure !== "net_savings" && input.finance_rule?.measure !== "income" ? "at_most" : "at_least"),
	};
	const keys = Object.keys(cols);
	await db.prepare(`INSERT INTO goals (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...Object.values(cols)).run();
	return id;
}

export async function updateGoal(db: D1Database, id: string, input: Partial<GoalInput>): Promise<boolean> {
	const cols: Record<string, unknown> = goalColumns(input);
	if (input.status) cols.closed_at = input.status === "achieved" || input.status === "dropped" ? now() : null;
	cols.updated_at = now();
	const keys = Object.keys(cols);
	const res = await db.prepare(`UPDATE goals SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(cols), id).run();
	return res.meta.changes > 0;
}

export async function goalCheckins(db: D1Database, goalId: string): Promise<GoalCheckin[]> {
	const { results } = await db.prepare("SELECT * FROM goal_checkins WHERE goal_id = ? ORDER BY date DESC, id DESC").bind(goalId).all<GoalCheckin>();
	return results;
}

/**
 * Per day in [from, to]: how many active habits were due and how many were
 * done. Days after today count nothing done; per_week habits count as due
 * every day (the month view shows a ring, not a judgement).
 */
export async function habitDays(db: D1Database, from: string, to: string, today: string): Promise<HabitDaySummary[]> {
	const { results: habits } = await db.prepare("SELECT * FROM habits WHERE archived_at IS NULL").all<Habit>();
	const logs = await logsFor(db, habits.map((h) => h.id), from);
	const byKey = new Map<string, HabitLog>();
	for (const [id, ls] of logs) for (const l of ls) if (l.date <= to) byKey.set(`${id}|${l.date}`, l);
	return [...eachDay(from, to)].map((date) => {
		let due = 0;
		let done = 0;
		for (const h of habits) {
			const state = dayState(h, byKey.get(`${h.id}|${date}`), date, today);
			if (state === "not_due" && !(h.schedule === "per_week" && date >= h.start_date && date <= today)) continue;
			if (state === "skipped") continue;
			due++;
			if (state === "done") done++;
		}
		return { date, due, done };
	});
}
