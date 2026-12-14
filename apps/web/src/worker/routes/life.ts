// Calendar, habits, goals, settings and imported calendars.
import { Hono, type Context } from "hono";
import { z } from "zod";
import { checkinInput, eventInput, eventPatchInput, goalInput, habitInput, habitLogInput, isoDate, type EditScope } from "@life-optimizer/shared/life";
import { load, type Data } from "../lib/data";
import { addDays, daysBetween, isValidTimeZone } from "../lib/life/dates";
import { EventError, createEvent, deleteEvent, getEvent, listOccurrences, updateEvent } from "../lib/life/events";
import { feedUrl, syncSource, type CalendarSource } from "../lib/life/ics";
import { dayOverview } from "../lib/life/overview";
import { undoAction } from "../lib/life/actions";
import {
	clearHabitLog,
	createGoal,
	createHabit,
	deleteHabit,
	getHabit,
	getSettings,
	habitDays,
	goalCheckins,
	goalInputError,
	habitLogs,
	habitScheduleError,
	listGoals,
	listHabits,
	localToday,
	newId,
	setHabitLog,
	setSettings,
	updateGoal,
	updateHabit,
} from "../lib/life/store";

type Env = { Bindings: Cloudflare.Env };

// PATCH bodies: partial, without the create-time defaults (a missing field stays as it is).
const habitPatchInput = habitInput
	.extend({ area: habitInput.shape.area.unwrap().optional(), schedule: z.enum(["daily", "weekdays", "per_week"]).optional(), target_count: z.number().int().min(1).max(100).optional(), archived: z.boolean().optional() })
	.partial();
const goalPatchInput = goalInput
	.extend({ area: goalInput.shape.area.unwrap().optional(), horizon: goalInput.shape.horizon.unwrap().optional(), metric: goalInput.shape.metric.unwrap().optional(), aggregate: goalInput.shape.aggregate.unwrap().optional() })
	.partial();
export const life = new Hono<Env>();

const lazyData = (db: D1Database) => {
	let p: Promise<Data> | null = null;
	return () => (p ??= load(db));
};

/** Parses a JSON body with a zod schema; returns a 400 response on failure. */
async function body<S extends z.ZodType>(c: Context<Env>, schema: S): Promise<z.infer<S> | Response> {
	const raw = await c.req.json().catch(() => null);
	const r = schema.safeParse(raw);
	if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
	return r.data;
}

const eventErrors = (c: Context<Env>, e: unknown) => {
	if (e instanceof EventError) return c.json({ error: e.message }, e.status);
	throw e;
};

// --- Today ------------------------------------------------------------------

life.get("/today", async (c) => {
	const date = c.req.query("date");
	if (date && !isoDate.safeParse(date).success) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
	return c.json(await dayOverview(c.env.DB, date, lazyData(c.env.DB)));
});

// --- Settings -----------------------------------------------------------------

life.get("/settings", async (c) => c.json({ ...(await getSettings(c.env.DB)), today: await localToday(c.env.DB) }));

life.patch("/settings", async (c) => {
	const b = await body(c, z.object({ timezone: z.string().optional(), week_start: z.enum(["monday", "sunday"]).optional() }));
	if (b instanceof Response) return b;
	if (b.timezone && !isValidTimeZone(b.timezone)) return c.json({ error: `Unknown time zone: ${b.timezone}` }, 400);
	await setSettings(c.env.DB, b);
	return c.json(await getSettings(c.env.DB));
});

// --- Events -------------------------------------------------------------------

life.get("/events", async (c) => {
	const from = c.req.query("from");
	const to = c.req.query("to");
	if (!from || !to || !isoDate.safeParse(from).success || !isoDate.safeParse(to).success) return c.json({ error: "from and to (YYYY-MM-DD) are required" }, 400);
	if (to < from || daysBetween(from, to) > 400) return c.json({ error: "The range must be 0 to 400 days." }, 400);
	const { timezone } = await getSettings(c.env.DB);
	return c.json({ timezone, occurrences: await listOccurrences(c.env.DB, from, to, timezone, { query: c.req.query("q") || undefined }) });
});

life.get("/events/:id", async (c) => {
	const e = await getEvent(c.env.DB, c.req.param("id"));
	return e ? c.json(e) : c.json({ error: "Not found." }, 404);
});

life.post("/events", async (c) => {
	const b = await body(c, eventInput);
	if (b instanceof Response) return b;
	try {
		const { timezone } = await getSettings(c.env.DB);
		return c.json(await createEvent(c.env.DB, b, timezone), 201);
	} catch (e) {
		return eventErrors(c, e);
	}
});

const scopeOf = (c: Context<Env>) => {
	const s = c.req.query("scope");
	return s === "this" || s === "following" || s === "all" ? (s as EditScope) : undefined;
};

life.patch("/events/:id", async (c) => {
	const b = await body(c, eventPatchInput);
	if (b instanceof Response) return b;
	try {
		const res = await updateEvent(c.env.DB, c.req.param("id"), b, { scope: scopeOf(c), occurrence: c.req.query("occurrence") });
		return c.json(res);
	} catch (e) {
		return eventErrors(c, e);
	}
});

life.delete("/events/:id", async (c) => {
	try {
		return c.json(await deleteEvent(c.env.DB, c.req.param("id"), { scope: scopeOf(c), occurrence: c.req.query("occurrence") }));
	} catch (e) {
		return eventErrors(c, e);
	}
});

// --- Habits -------------------------------------------------------------------

life.get("/habits", async (c) => {
	const today = await localToday(c.env.DB);
	return c.json({ today, habits: await listHabits(c.env.DB, today, { includeArchived: c.req.query("include_archived") === "1" }) });
});

life.get("/habits/days", async (c) => {
	const from = c.req.query("from");
	const to = c.req.query("to");
	if (!from || !to || !isoDate.safeParse(from).success || !isoDate.safeParse(to).success || to < from || daysBetween(from, to) > 92) return c.json({ error: "from and to (YYYY-MM-DD, up to 92 days apart) are required" }, 400);
	return c.json(await habitDays(c.env.DB, from, to, await localToday(c.env.DB)));
});

life.post("/habits", async (c) => {
	const b = await body(c, habitInput);
	if (b instanceof Response) return b;
	const err = habitScheduleError(b);
	if (err) return c.json({ error: err }, 400);
	const id = await createHabit(c.env.DB, b, await localToday(c.env.DB));
	return c.json({ id }, 201);
});

life.patch("/habits/:id", async (c) => {
	const b = await body(c, habitPatchInput);
	if (b instanceof Response) return b;
	const current = await getHabit(c.env.DB, c.req.param("id"));
	if (!current) return c.json({ error: "Not found." }, 404);
	const err = habitScheduleError({ ...current, ...b } as never);
	if (err) return c.json({ error: err }, 400);
	await updateHabit(c.env.DB, current.id, b);
	return c.json({ ok: true });
});

life.delete("/habits/:id", async (c) => {
	const r = await deleteHabit(c.env.DB, c.req.param("id"));
	return r ? c.json({ result: r }) : c.json({ error: "Not found." }, 404);
});

life.get("/habits/:id/logs", async (c) => {
	const today = await localToday(c.env.DB);
	const to = c.req.query("to") ?? today;
	const from = c.req.query("from") ?? addDays(to, -83);
	if (!isoDate.safeParse(from).success || !isoDate.safeParse(to).success) return c.json({ error: "from and to must be YYYY-MM-DD" }, 400);
	return c.json(await habitLogs(c.env.DB, c.req.param("id"), from, to));
});

life.put("/habits/:id/logs/:date", async (c) => {
	const date = c.req.param("date");
	if (!isoDate.safeParse(date).success) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
	const b = await body(c, habitLogInput);
	if (b instanceof Response) return b;
	const h = await getHabit(c.env.DB, c.req.param("id"));
	if (!h) return c.json({ error: "Not found." }, 404);
	if (date > (await localToday(c.env.DB))) return c.json({ error: "Can't log a future day." }, 400);
	if (date < h.start_date) return c.json({ error: `This habit started on ${h.start_date}.` }, 400);
	return c.json(await setHabitLog(c.env.DB, h, date, b));
});

life.delete("/habits/:id/logs/:date", async (c) => {
	await clearHabitLog(c.env.DB, c.req.param("id"), c.req.param("date"));
	return c.json({ ok: true });
});

// --- Goals --------------------------------------------------------------------

life.get("/goals", async (c) => {
	const today = await localToday(c.env.DB);
	return c.json({ today, goals: await listGoals(c.env.DB, today, lazyData(c.env.DB), { status: c.req.query("status") ?? "all" }) });
});

life.post("/goals", async (c) => {
	const b = await body(c, goalInput);
	if (b instanceof Response) return b;
	const err = goalInputError(b);
	if (err) return c.json({ error: err }, 400);
	return c.json({ id: await createGoal(c.env.DB, b, await localToday(c.env.DB)) }, 201);
});

life.patch("/goals/:id", async (c) => {
	const b = await body(c, goalPatchInput);
	if (b instanceof Response) return b;
	const err = goalInputError(b);
	if (err) return c.json({ error: err }, 400);
	return (await updateGoal(c.env.DB, c.req.param("id"), b)) ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

life.delete("/goals/:id", async (c) => {
	const res = await c.env.DB.prepare("DELETE FROM goals WHERE id = ?").bind(c.req.param("id")).run();
	return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "Not found." }, 404);
});

life.get("/goals/:id/checkins", async (c) => c.json(await goalCheckins(c.env.DB, c.req.param("id"))));

life.post("/goals/:id/checkins", async (c) => {
	const b = await body(c, checkinInput);
	if (b instanceof Response) return b;
	const id = c.req.param("id");
	const exists = await c.env.DB.prepare("SELECT 1 FROM goals WHERE id = ?").bind(id).first();
	if (!exists) return c.json({ error: "Not found." }, 404);
	const row = await c.env.DB.prepare("INSERT INTO goal_checkins (goal_id, date, value, note) VALUES (?, ?, ?, ?) RETURNING id")
		.bind(id, b.date ?? (await localToday(c.env.DB)), b.value ?? null, b.note ?? null)
		.first<{ id: number }>();
	return c.json({ id: row?.id }, 201);
});

life.delete("/goals/:id/checkins/:checkinId", async (c) => {
	await c.env.DB.prepare("DELETE FROM goal_checkins WHERE goal_id = ? AND id = ?").bind(c.req.param("id"), Number(c.req.param("checkinId"))).run();
	return c.json({ ok: true });
});

// --- Imported calendars (Google iCal) -----------------------------------------

const publicSource = (s: CalendarSource) => ({ ...s, url: undefined, url_hint: `${feedUrl(s.url).slice(0, 40)}…` });

life.get("/calendars", async (c) => {
	const { results } = await c.env.DB.prepare(
		"SELECT s.*, (SELECT COUNT(*) FROM events e WHERE e.source_id = s.id) AS event_count FROM calendar_sources s ORDER BY created_at",
	).all<CalendarSource & { event_count: number }>();
	return c.json(results.map(publicSource));
});

life.post("/calendars", async (c) => {
	const b = await body(c, z.object({ name: z.string().trim().min(1).max(80), url: z.string().trim().min(10), color: z.string().max(20).nullish() }));
	if (b instanceof Response) return b;
	if (!/^(https|webcal):\/\//i.test(b.url)) return c.json({ error: "Paste the calendar's iCal address (it starts with https:// and ends with .ics)." }, 400);
	const source: CalendarSource = { id: newId(), name: b.name, kind: "ics", url: b.url, color: b.color ?? null, enabled: 1, last_synced_at: null, last_error: null };
	await c.env.DB.prepare("INSERT INTO calendar_sources (id, name, kind, url, color) VALUES (?, ?, 'ics', ?, ?)").bind(source.id, source.name, source.url, source.color).run();
	const r = await syncSource(c.env.DB, source);
	if (r.error) {
		await c.env.DB.prepare("DELETE FROM calendar_sources WHERE id = ?").bind(source.id).run();
		return c.json({ error: r.error }, 400);
	}
	return c.json({ id: source.id, events: r.events }, 201);
});

life.patch("/calendars/:id", async (c) => {
	const b = await body(c, z.object({ name: z.string().trim().min(1).max(80).optional(), color: z.string().max(20).nullish(), enabled: z.boolean().optional() }));
	if (b instanceof Response) return b;
	const id = c.req.param("id");
	const stmts = [];
	if (b.name !== undefined) stmts.push(c.env.DB.prepare("UPDATE calendar_sources SET name = ? WHERE id = ?").bind(b.name, id));
	if (b.color !== undefined) stmts.push(c.env.DB.prepare("UPDATE calendar_sources SET color = ? WHERE id = ?").bind(b.color, id), c.env.DB.prepare("UPDATE events SET color = ? WHERE source_id = ?").bind(b.color, id));
	if (b.enabled !== undefined) stmts.push(c.env.DB.prepare("UPDATE calendar_sources SET enabled = ? WHERE id = ?").bind(b.enabled ? 1 : 0, id));
	if (stmts.length) await c.env.DB.batch(stmts);
	return c.json({ ok: true });
});

life.post("/calendars/:id/sync", async (c) => {
	const s = await c.env.DB.prepare("SELECT * FROM calendar_sources WHERE id = ?").bind(c.req.param("id")).first<CalendarSource>();
	if (!s) return c.json({ error: "Not found." }, 404);
	const r = await syncSource(c.env.DB, s);
	return r.error ? c.json({ error: r.error }, 502) : c.json(r);
});

life.delete("/calendars/:id", async (c) => {
	// Events go with it (ON DELETE CASCADE).
	await c.env.DB.prepare("DELETE FROM calendar_sources WHERE id = ?").bind(c.req.param("id")).run();
	return c.json({ ok: true });
});

// --- Undo a change the chat made -----------------------------------------------

life.post("/ai-actions/:id/undo", async (c) => {
	const err = await undoAction(c.env.DB, c.req.param("id"));
	return err ? c.json({ error: err }, err === "Not found." ? 404 : 409) : c.json({ ok: true });
});

life.get("/ai-actions", async (c) => {
	const conv = c.req.query("conversation");
	const { results } = await c.env.DB.prepare(
		`SELECT id, conversation_id, tool, summary, undone_at, created_at FROM ai_actions ${conv ? "WHERE conversation_id = ?" : ""} ORDER BY created_at DESC LIMIT 100`,
	)
		.bind(...(conv ? [conv] : []))
		.all();
	return c.json(results);
});
