// Tools that let the chat change the calendar and tick habits. Chat only (the
// /mcp server stays read-only). Every change is stored in ai_actions with the
// state before it, and the chat shows it as a card with an Undo button.
import { z } from "zod";
import type { HabitLog } from "../../../shared/life";
import { AREAS } from "../../../shared/life";
import { addDays, utcToWall } from "./dates";
import { EventError, createEvent, deleteEvent, getEvent, restoreEvents, snapshotEvents, updateEvent, type EventSnapshot } from "./events";
import { describeRRule } from "./recurrence";
import { clearHabitLog, findHabit, getHabitLog, getSettings, localToday, newId, setHabitLog } from "./store";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const scope = z.enum(["this", "following", "all"]).describe("For repeating events: just this occurrence, this and all later ones, or the whole series");

interface ActionContext {
	db: D1Database;
	conversationId?: string;
}

export interface ActionResult {
	ok: boolean;
	action_id?: string;
	summary?: string;
	error?: string;
	[k: string]: unknown;
}

interface ActionTool<S extends z.ZodObject = z.ZodObject> {
	name: string;
	description: string;
	inputSchema: S;
	execute(input: z.infer<S>, ctx: ActionContext): Promise<ActionResult>;
}
const action = <S extends z.ZodObject>(t: ActionTool<S>) => t;

async function record(ctx: ActionContext, tool: string, summary: string, before: unknown, created: string[] = []): Promise<string> {
	const id = newId();
	await ctx.db
		.prepare("INSERT INTO ai_actions (id, conversation_id, tool, summary, before, created) VALUES (?, ?, ?, ?, ?, ?)")
		.bind(id, ctx.conversationId ?? null, tool, summary, JSON.stringify(before), JSON.stringify(created))
		.run();
	return id;
}

const when = (e: { all_day: number | boolean; start: string; end: string }, tz: string) => {
	if (e.all_day) {
		const last = addDays(e.end, -1);
		return last === e.start ? `${e.start} (all day)` : `${e.start} to ${last} (all day)`;
	}
	return `${utcToWall(e.start, tz).slice(0, 16).replace("T", " ")}-${utcToWall(e.end, tz).slice(11, 16)}`;
};

const fail = (e: unknown): ActionResult => ({ ok: false, error: e instanceof EventError ? e.message : `Couldn't do that: ${(e as Error).message}` });

const eventFields = {
	title: z.string().min(1).max(200),
	all_day: z.boolean().optional().describe("true for a whole-day event; then start/end are dates YYYY-MM-DD (end = last day, inclusive)"),
	start: z.string().describe("Timed: local 'YYYY-MM-DDTHH:mm'. All-day: 'YYYY-MM-DD'"),
	end: z.string().optional().describe("Timed: local 'YYYY-MM-DDTHH:mm' (default start + 1 hour). All-day: last day 'YYYY-MM-DD'"),
	rrule: z.string().optional().describe("Repeat rule (RFC 5545 RRULE without prefix), e.g. 'FREQ=WEEKLY;BYDAY=MO,WE', 'FREQ=MONTHLY;BYMONTHDAY=1', 'FREQ=DAILY;COUNT=10', 'FREQ=WEEKLY;UNTIL=20270301T000000Z'"),
	location: z.string().max(300).optional(),
	notes: z.string().max(2000).optional(),
	area: z.enum(AREAS).optional(),
};

export const ACTION_TOOLS = [
	action({
		name: "create_event",
		description:
			"Add an event to the user's calendar, one-off or repeating. Use when the user asks to schedule, plan, block time or add something. Check get_agenda first when a conflict matters. Times are local wall-clock times.",
		inputSchema: z.object(eventFields),
		async execute(q, ctx) {
			try {
				const { timezone } = await getSettings(ctx.db);
				const e = await createEvent(ctx.db, { ...q, all_day: q.all_day ?? false }, timezone, "ai");
				const summary = `Added "${e.title}" ${when(e, timezone)}${e.rrule ? `, repeating ${describeRRule(e.rrule)}` : ""}`;
				const id = await record(ctx, "create_event", summary, { events: [], exceptions: [] } satisfies EventSnapshot, [e.id]);
				return { ok: true, action_id: id, summary, event_id: e.id };
			} catch (e) {
				return fail(e);
			}
		},
	}),
	action({
		name: "update_event",
		description:
			"Change an event: title, time, place, notes or repeat rule. Needs event_id (and occurrence_date for one occurrence of a repeating event) from get_agenda or day_overview. Imported (Google) events are read-only.",
		inputSchema: z.object({
			event_id: z.string(),
			occurrence_date: date.optional().describe("Which occurrence of a repeating event (its original date)"),
			scope: scope.optional().describe("Default 'this' when occurrence_date is given for a repeating event, else 'all'"),
			title: eventFields.title.optional(),
			all_day: eventFields.all_day,
			start: eventFields.start.optional(),
			end: eventFields.end,
			rrule: z.string().nullable().optional().describe("New repeat rule; null stops repeating"),
			location: z.string().max(300).nullable().optional(),
			notes: z.string().max(2000).nullable().optional(),
		}),
		async execute(q, ctx) {
			try {
				const { timezone } = await getSettings(ctx.db);
				const before = await snapshotEvents(ctx.db, [q.event_id]);
				const old = before.events[0];
				if (!old) return { ok: false, error: "No event with that id." };
				const s = old.rrule ? (q.scope ?? (q.occurrence_date ? "this" : "all")) : "all";
				const { event_id, occurrence_date, ...rest } = q;
				const patch = { ...rest, scope: undefined };
				const res = await updateEvent(ctx.db, event_id, patch, { scope: s, occurrence: occurrence_date, by: "ai" });
				const after = await getEvent(ctx.db, res.created[0] ?? event_id);
				const which = old.rrule ? (s === "this" ? ` (only ${occurrence_date})` : s === "following" ? ` (from ${occurrence_date} on)` : " (all occurrences)") : "";
				const summary = `Changed "${old.title}"${which}${after && s !== "this" ? `: now "${after.title}" ${when(after, timezone)}` : ""}`;
				const id = await record(ctx, "update_event", summary, before, res.created);
				return { ok: true, action_id: id, summary };
			} catch (e) {
				return fail(e);
			}
		},
	}),
	action({
		name: "delete_event",
		description: "Delete an event, or one occurrence / this and following occurrences of a repeating event. Needs event_id (and occurrence_date for repeating events) from get_agenda.",
		inputSchema: z.object({ event_id: z.string(), occurrence_date: date.optional(), scope: scope.optional().describe("Default 'this' when occurrence_date is given, else 'all'") }),
		async execute(q, ctx) {
			try {
				const before = await snapshotEvents(ctx.db, [q.event_id]);
				const old = before.events[0];
				if (!old) return { ok: false, error: "No event with that id." };
				const s = old.rrule ? (q.scope ?? (q.occurrence_date ? "this" : "all")) : "all";
				await deleteEvent(ctx.db, q.event_id, { scope: s, occurrence: q.occurrence_date });
				const which = old.rrule ? (s === "this" ? ` on ${q.occurrence_date}` : s === "following" ? ` from ${q.occurrence_date} on` : " (whole series)") : "";
				const summary = `Deleted "${old.title}"${which}`;
				const id = await record(ctx, "delete_event", summary, before);
				return { ok: true, action_id: id, summary };
			} catch (e) {
				return fail(e);
			}
		},
	}),
	action({
		name: "log_habit",
		description:
			"Tick a habit for a day when the user says they did it (or, for an avoid habit, stayed clean), slipped/missed it, or want the day excused. status: done | missed | skipped. For count habits (8 glasses) pass count.",
		inputSchema: z.object({
			habit: z.string().describe("Habit name (fuzzy) or id"),
			status: z.enum(["done", "missed", "skipped"]),
			date: date.optional().describe("Default today; not in the future"),
			count: z.number().int().min(0).max(1000).optional(),
			note: z.string().max(300).optional(),
		}),
		async execute(q, ctx) {
			const today = await localToday(ctx.db);
			const day = q.date ?? today;
			if (day > today) return { ok: false, error: "Can't log a habit for a future day." };
			const h = await findHabit(ctx.db, q.habit);
			if (!h) return { ok: false, error: `No habit matches "${q.habit}".` };
			if (day < h.start_date) return { ok: false, error: `${h.name} started on ${h.start_date}.` };
			const before = await getHabitLog(ctx.db, h.id, day);
			const log = await setHabitLog(ctx.db, h, day, { status: q.status, count: q.count, note: q.note ?? before?.note ?? null });
			const word = h.kind === "avoid" ? { done: "stayed clean", missed: "slipped", skipped: "skipped" }[q.status] : { done: "done", missed: "missed", skipped: "skipped" }[q.status];
			const summary = `${h.name}: ${word}${h.target_count > 1 && q.status === "done" ? ` (${log.count}/${h.target_count})` : ""} on ${day}`;
			const id = await record(ctx, "log_habit", summary, { habit_id: h.id, date: day, log: before });
			return { ok: true, action_id: id, summary };
		},
	}),
];

/** Undo a change the chat made. Returns an error message, or null on success. */
export async function undoAction(db: D1Database, id: string): Promise<string | null> {
	const a = await db.prepare("SELECT * FROM ai_actions WHERE id = ?").bind(id).first<{ tool: string; before: string; created: string; undone_at: string | null }>();
	if (!a) return "Not found.";
	if (a.undone_at) return "Already undone.";
	const before = JSON.parse(a.before);
	if (a.tool === "log_habit") {
		const b = before as { habit_id: string; date: string; log: HabitLog | null };
		if (b.log) await setHabitLog(db, { id: b.habit_id, target_count: b.log.count }, b.date, b.log);
		else await clearHabitLog(db, b.habit_id, b.date);
	} else {
		await restoreEvents(db, before as EventSnapshot, JSON.parse(a.created) as string[]);
	}
	await db.prepare("UPDATE ai_actions SET undone_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
	return null;
}
