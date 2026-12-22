// Weekly goals: a checklist per week, optionally linked to the month's goals.
import { Hono, type Context } from "hono";
import type { z } from "zod";
import { addWeeks, isoWeek, monthsOfWeek, weekGoalInput, weekGoalPatchInput, weekOf, weekWindow, type WeekGoal, type WeeksResponse } from "@life-optimizer/shared/weeks";
import { today as todayIn } from "../lib/life/dates";
import { getSettings, newId } from "../lib/life/store";

type Env = { Bindings: Cloudflare.Env };
export const weeks = new Hono<Env>();

async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S> | Response> {
	const raw = await c.req.json().catch(() => null);
	const r = schema.safeParse(raw);
	if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
	return r.data;
}

const nextSort = async (db: D1Database, week: string) =>
	(await db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM week_goals WHERE week = ?").bind(week).first<{ n: number }>())?.n ?? 0;

const monthGoalExists = async (db: D1Database, id: string) => !!(await db.prepare("SELECT 1 FROM month_goals WHERE id = ?").bind(id).first());

const GOALS = `SELECT w.id, w.week, w.title, w.area, w.month_goal_id, m.title AS month_goal_title, w.done_at, w.sort_order
	FROM week_goals w LEFT JOIN month_goals m ON m.id = w.month_goal_id`;

// GET /api/weeks?week=2026-12-21: the weeks around one week (default this week) with their goals.
weeks.get("/", async (c) => {
	const db = c.env.DB;
	const { timezone, week_start } = await getSettings(db);
	const today = todayIn(timezone);
	const current = weekOf(today, week_start);
	const selected = c.req.query("week") ?? current;
	if (!isoWeek.safeParse(selected).success) return c.json({ error: "week must be the Monday of a week, YYYY-MM-DD" }, 400);
	const shown = weekWindow(selected, current);
	const months = monthsOfWeek(selected, week_start);
	const [goals, unfinished, monthGoals] = await db.batch([
		db.prepare(`${GOALS} WHERE w.week BETWEEN ? AND ? ORDER BY w.week, w.sort_order, w.created_at`).bind(shown[0], shown[shown.length - 1]),
		db.prepare(`${GOALS} WHERE w.week = ? AND w.done_at IS NULL ORDER BY w.sort_order, w.created_at`).bind(addWeeks(selected, -1)),
		db
			.prepare(`SELECT id, title, month, area, done_at FROM month_goals WHERE month IN (${months.map(() => "?").join(",")}) ORDER BY month, sort_order, created_at`)
			.bind(...months),
	]);
	const g = goals.results as unknown as WeekGoal[];
	const res: WeeksResponse = {
		today,
		week_start,
		current,
		selected,
		weeks: shown.map((week) => ({ week, goals: g.filter((x) => x.week === week) })),
		unfinished: unfinished.results as unknown as WeekGoal[],
		month_goals: monthGoals.results as unknown as WeeksResponse["month_goals"],
	};
	return c.json(res);
});

weeks.post("/goals", async (c) => {
	const b = await body(c, weekGoalInput);
	if (b instanceof Response) return b;
	if (b.month_goal_id && !(await monthGoalExists(c.env.DB, b.month_goal_id))) return c.json({ error: "That monthly goal no longer exists." }, 400);
	const id = newId();
	await c.env.DB.prepare("INSERT INTO week_goals (id, week, title, area, month_goal_id, sort_order) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(id, b.week, b.title, b.area, b.month_goal_id ?? null, await nextSort(c.env.DB, b.week))
		.run();
	return c.json({ id }, 201);
});

weeks.patch("/goals/:id", async (c) => {
	const b = await body(c, weekGoalPatchInput);
	if (b instanceof Response) return b;
	const id = c.req.param("id");
	const cur = await c.env.DB.prepare("SELECT week, done_at FROM week_goals WHERE id = ?").bind(id).first<{ week: string; done_at: string | null }>();
	if (!cur) return c.json({ error: "Not found." }, 404);
	if (b.month_goal_id && !(await monthGoalExists(c.env.DB, b.month_goal_id))) return c.json({ error: "That monthly goal no longer exists." }, 400);
	const set: Record<string, unknown> = {};
	if (b.title !== undefined) set.title = b.title;
	if (b.area !== undefined) set.area = b.area;
	if (b.month_goal_id !== undefined) set.month_goal_id = b.month_goal_id;
	if (b.done !== undefined) set.done_at = b.done ? (cur.done_at ?? new Date().toISOString()) : null;
	if (b.week !== undefined && b.week !== cur.week) {
		set.week = b.week;
		set.sort_order = await nextSort(c.env.DB, b.week);
	}
	const keys = Object.keys(set);
	if (keys.length)
		await c.env.DB.prepare(`UPDATE week_goals SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
			.bind(...keys.map((k) => set[k]), id)
			.run();
	return c.json({ ok: true });
});

weeks.delete("/goals/:id", async (c) => {
	const r = await c.env.DB.prepare("DELETE FROM week_goals WHERE id = ?").bind(c.req.param("id")).run();
	return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

// POST /api/weeks/2026-12-21/carry-over: moves last week's open goals into this week, after its own.
weeks.post("/:week/carry-over", async (c) => {
	const week = c.req.param("week");
	if (!isoWeek.safeParse(week).success) return c.json({ error: "week must be the Monday of a week, YYYY-MM-DD" }, 400);
	const r = await c.env.DB.prepare("UPDATE week_goals SET week = ?1, sort_order = sort_order + ?2 WHERE week = ?3 AND done_at IS NULL")
		.bind(week, await nextSort(c.env.DB, week), addWeeks(week, -1))
		.run();
	return c.json({ moved: r.meta.changes });
});
