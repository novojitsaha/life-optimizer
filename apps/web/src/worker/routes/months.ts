// Monthly goals and highlights: a checklist per month, and the rows the year recap is built from.
import { Hono, type Context } from "hono";
import type { z } from "zod";
import { highlightInput, isoMonth, monthGoalInput, monthGoalPatchInput, monthsOf, type MonthGoal, type YearMonthsResponse } from "@life-optimizer/shared/months";
import { localToday, newId } from "../lib/life/store";

type Env = { Bindings: Cloudflare.Env };
export const months = new Hono<Env>();

async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S> | Response> {
	const raw = await c.req.json().catch(() => null);
	const r = schema.safeParse(raw);
	if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
	return r.data;
}

const nextSort = async (db: D1Database, month: string) =>
	(await db.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM month_goals WHERE month = ?").bind(month).first<{ n: number }>())?.n ?? 0;

// GET /api/months?year=2026: every month of the year with its goals and highlight.
months.get("/", async (c) => {
	const today = await localToday(c.env.DB);
	const year = Number(c.req.query("year") ?? today.slice(0, 4));
	if (!Number.isInteger(year) || year < 2000 || year > 2100) return c.json({ error: "year must be a four-digit year" }, 400);
	const [goals, highlights, steps] = await c.env.DB.batch([
		c.env.DB.prepare("SELECT id, month, title, area, done_at, note, sort_order FROM month_goals WHERE month LIKE ? ORDER BY month, sort_order, created_at").bind(`${year}-%`),
		c.env.DB.prepare("SELECT month, highlight FROM month_highlights WHERE month LIKE ?").bind(`${year}-%`),
		c.env.DB.prepare(
			"SELECT w.month_goal_id AS id, COUNT(*) AS total, COUNT(w.done_at) AS done FROM week_goals w JOIN month_goals m ON m.id = w.month_goal_id WHERE m.month LIKE ? GROUP BY w.month_goal_id",
		).bind(`${year}-%`),
	]);
	const s = new Map((steps.results as { id: string; total: number; done: number }[]).map((r) => [r.id, { done: r.done, total: r.total }]));
	const g = (goals.results as unknown as MonthGoal[]).map((x) => ({ ...x, steps: s.get(x.id) }));
	const h = new Map((highlights.results as { month: string; highlight: string }[]).map((r) => [r.month, r.highlight]));
	const res: YearMonthsResponse = { today, year, months: monthsOf(year).map((month) => ({ month, goals: g.filter((x) => x.month === month), highlight: h.get(month) ?? null })) };
	return c.json(res);
});

months.post("/goals", async (c) => {
	const b = await body(c, monthGoalInput);
	if (b instanceof Response) return b;
	const id = newId();
	await c.env.DB.prepare("INSERT INTO month_goals (id, month, title, area, note, sort_order) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(id, b.month, b.title, b.area, b.note ?? null, await nextSort(c.env.DB, b.month))
		.run();
	return c.json({ id }, 201);
});

months.patch("/goals/:id", async (c) => {
	const b = await body(c, monthGoalPatchInput);
	if (b instanceof Response) return b;
	const id = c.req.param("id");
	const cur = await c.env.DB.prepare("SELECT month, done_at FROM month_goals WHERE id = ?").bind(id).first<{ month: string; done_at: string | null }>();
	if (!cur) return c.json({ error: "Not found." }, 404);
	const set: Record<string, unknown> = {};
	if (b.title !== undefined) set.title = b.title;
	if (b.area !== undefined) set.area = b.area;
	if (b.note !== undefined) set.note = b.note || null;
	if (b.done !== undefined) set.done_at = b.done ? (cur.done_at ?? new Date().toISOString()) : null;
	if (b.month !== undefined && b.month !== cur.month) {
		set.month = b.month;
		set.sort_order = await nextSort(c.env.DB, b.month);
	}
	if (b.sort_order !== undefined) set.sort_order = b.sort_order;
	const keys = Object.keys(set);
	if (keys.length)
		await c.env.DB.prepare(`UPDATE month_goals SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
			.bind(...keys.map((k) => set[k]), id)
			.run();
	return c.json({ ok: true });
});

months.delete("/goals/:id", async (c) => {
	const r = await c.env.DB.prepare("DELETE FROM month_goals WHERE id = ?").bind(c.req.param("id")).run();
	return r.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

// PUT /api/months/2026-12/highlight { highlight }: an empty string clears it.
months.put("/:month/highlight", async (c) => {
	const month = c.req.param("month");
	if (!isoMonth.safeParse(month).success) return c.json({ error: "month must be YYYY-MM" }, 400);
	const b = await body(c, highlightInput);
	if (b instanceof Response) return b;
	if (!b.highlight) await c.env.DB.prepare("DELETE FROM month_highlights WHERE month = ?").bind(month).run();
	else
		await c.env.DB.prepare(
			"INSERT INTO month_highlights (month, highlight) VALUES (?, ?) ON CONFLICT (month) DO UPDATE SET highlight = excluded.highlight, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
		)
			.bind(month, b.highlight)
			.run();
	return c.json({ ok: true });
});
