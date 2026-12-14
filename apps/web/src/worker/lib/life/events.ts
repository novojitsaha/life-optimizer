// Calendar events: read a range, create, edit and delete (with "this",
// "this and following" and "all" for repeating events), and snapshots for
// undoing changes the chat made.
import type { CalendarEvent, EditScope, EventException, EventInput, EventOverride, Occurrence } from "@life-optimizer/shared/life";
import { addDays, isValidTimeZone, toUtc, utcToWall, wallToUtc } from "./dates";
import { expandEvents, firstOccurrenceDate, normalizeRRule, splitRule, validateRRule } from "./recurrence";
import { newId } from "./store";

const nowIso = () => new Date().toISOString();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class EventError extends Error {
	constructor(
		message: string,
		readonly status: 400 | 403 | 404 = 400,
	) {
		super(message);
	}
}

export async function getEvent(db: D1Database, id: string): Promise<CalendarEvent | null> {
	return db.prepare("SELECT * FROM events WHERE id = ?").bind(id).first<CalendarEvent>();
}

/** Occurrences overlapping the local dates [from, to] in tz. */
export async function listOccurrences(db: D1Database, from: string, to: string, tz: string, opts: { query?: string } = {}): Promise<Occurrence[]> {
	// Coarse prefilter (strings compare as dates); expandEvents does the exact overlap.
	const lo = addDays(from, -2);
	const hi = addDays(to, 3);
	const { results: events } = await db
		.prepare("SELECT * FROM events WHERE rrule IS NOT NULL OR (start < ? AND end > ?)")
		.bind(hi, lo)
		.all<CalendarEvent>();
	const ids = events.map((e) => e.id);
	let exceptions: EventException[] = [];
	if (ids.length) {
		// D1 limits bound parameters; repeating events are few at personal scale, so chunk to be safe.
		for (let i = 0; i < ids.length; i += 90) {
			const chunk = ids.slice(i, i + 90);
			const { results } = await db.prepare(`SELECT * FROM event_exceptions WHERE event_id IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).all<EventException>();
			exceptions = exceptions.concat(results);
		}
	}
	let occ = expandEvents(events, exceptions, from, to, tz);
	if (opts.query) {
		const q = opts.query.toLowerCase();
		occ = occ.filter((o) => `${o.title} ${o.location ?? ""} ${o.notes ?? ""}`.toLowerCase().includes(q));
	}
	return occ;
}

interface Normalized {
	all_day: number;
	start: string;
	end: string;
	timezone: string;
}

/** Start/end as stored: UTC instants for timed events, local dates (end exclusive) for all-day ones. */
function normalizeTimes(input: { all_day?: boolean; start: string; end?: string; timezone?: string }, defaultTz: string): Normalized {
	const timezone = input.timezone && isValidTimeZone(input.timezone) ? input.timezone : defaultTz;
	if (input.timezone && !isValidTimeZone(input.timezone)) throw new EventError(`Unknown time zone: ${input.timezone}`);
	if (input.all_day) {
		const start = input.start.slice(0, 10);
		if (!DATE.test(start)) throw new EventError("All-day events need a start date (YYYY-MM-DD).");
		const last = (input.end ?? start).slice(0, 10);
		if (!DATE.test(last) || last < start) throw new EventError("The end date is before the start date.");
		return { all_day: 1, start, end: addDays(last, 1), timezone };
	}
	if (DATE.test(input.start)) throw new EventError("Timed events need a start time; set all_day for a whole-day event.");
	const start = toUtc(input.start, timezone);
	const end = input.end ? toUtc(input.end, timezone) : new Date(Date.parse(start) + 3600_000).toISOString();
	if (Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) throw new EventError("Invalid start or end time.");
	if (end < start) throw new EventError("The event ends before it starts.");
	return { all_day: 0, start, end, timezone };
}

function checkRule(rule: string | null | undefined): string | null {
	if (!rule) return null;
	const err = validateRRule(rule);
	if (err) throw new EventError(`Repeat rule: ${err}`);
	return normalizeRRule(rule);
}

export async function createEvent(db: D1Database, input: EventInput, defaultTz: string, createdBy: "user" | "ai" = "user"): Promise<CalendarEvent> {
	const t = normalizeTimes(input, defaultTz);
	const row: CalendarEvent = {
		id: newId(),
		title: input.title,
		notes: input.notes ?? null,
		location: input.location ?? null,
		...t,
		rrule: checkRule(input.rrule),
		area: input.area ?? null,
		goal_id: input.goal_id ?? null,
		habit_id: input.habit_id ?? null,
		color: input.color ?? null,
		source: "app",
		source_id: null,
		external_id: null,
		created_by: createdBy,
	};
	await insertEvent(db, row);
	return row;
}

async function insertEvent(db: D1Database, e: CalendarEvent) {
	const keys = ["id", "title", "notes", "location", "all_day", "start", "end", "timezone", "rrule", "area", "goal_id", "habit_id", "color", "source", "source_id", "external_id", "created_by"] as const;
	await db.prepare(`INSERT INTO events (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...keys.map((k) => e[k])).run();
}

export type EventPatch = Partial<EventInput>;

/** The stored start/end of one occurrence of e (its original time on that date). */
function occurrenceTimes(e: CalendarEvent, occurrenceDate: string): { start: string; end: string } {
	if (e.all_day) {
		const days = Math.round((Date.parse(e.end) - Date.parse(e.start)) / 86_400_000);
		return { start: occurrenceDate, end: addDays(occurrenceDate, days) };
	}
	const wallTime = utcToWall(e.start, e.timezone).slice(11);
	const start = wallToUtc(`${occurrenceDate}T${wallTime}`, e.timezone);
	return { start, end: new Date(Date.parse(start) + (Date.parse(e.end) - Date.parse(e.start))).toISOString() };
}

/** Applies a patch's time fields on top of existing start/end. */
function patchedTimes(base: { all_day: number; start: string; end: string; timezone: string }, patch: EventPatch): Normalized {
	if (patch.start === undefined && patch.end === undefined && patch.all_day === undefined && patch.timezone === undefined) {
		return { all_day: base.all_day, start: base.start, end: base.end, timezone: base.timezone };
	}
	const allDay = patch.all_day ?? !!base.all_day;
	const tz = patch.timezone ?? base.timezone;
	if (allDay) {
		const start = patch.start ?? (base.all_day ? base.start : utcToWall(base.start, tz).slice(0, 10));
		const lastBase = base.all_day ? addDays(base.end, -1) : start;
		return normalizeTimes({ all_day: true, start, end: patch.end ?? (patch.start ? start : lastBase), timezone: tz }, tz);
	}
	if (base.all_day && !patch.start) throw new EventError("Give a start time to turn an all-day event into a timed one.");
	const length = base.all_day ? 3600_000 : Date.parse(base.end) - Date.parse(base.start);
	const start = patch.start ? toUtc(patch.start, tz) : base.start;
	const end = patch.end ? toUtc(patch.end, tz) : new Date(Date.parse(start) + length).toISOString();
	return normalizeTimes({ start, end, timezone: tz }, tz);
}

const FIELDS = ["title", "notes", "location", "area", "goal_id", "habit_id", "color"] as const;

function editable(e: CalendarEvent | null): CalendarEvent {
	if (!e) throw new EventError("Event not found.", 404);
	if (e.source !== "app") throw new EventError("Imported events are read-only here; change them in Google Calendar.", 403);
	return e;
}

export interface ChangeResult {
	/** Events whose rows (or exceptions) changed. */
	touched: string[];
	/** Events created by the change (a split series). */
	created: string[];
}

export async function updateEvent(db: D1Database, id: string, patch: EventPatch, opts: { scope?: EditScope; occurrence?: string; by?: "user" | "ai" } = {}): Promise<ChangeResult> {
	const e = editable(await getEvent(db, id));
	const by = opts.by ?? "user";
	let scope = e.rrule ? (opts.scope ?? "all") : "all";
	if (scope !== "all" && !opts.occurrence) throw new EventError("Say which occurrence (its date) to change.");
	if (scope === "following" && opts.occurrence! <= firstOccurrenceDate(e)) scope = "all";

	if (scope === "this") {
		const occ = occurrenceTimes(e, opts.occurrence!);
		const existing = await db.prepare("SELECT * FROM event_exceptions WHERE event_id = ? AND occurrence_date = ?").bind(id, opts.occurrence).first<EventException>();
		const prev: EventOverride = existing?.override ? JSON.parse(existing.override) : {};
		const base = { all_day: prev.all_day !== undefined ? Number(prev.all_day) : e.all_day, start: prev.start ?? occ.start, end: prev.end ?? occ.end, timezone: e.timezone };
		const o: EventOverride = { ...prev };
		for (const k of ["title", "notes", "location"] as const) if (patch[k] !== undefined) o[k] = patch[k] as never;
		if (patch.start !== undefined || patch.end !== undefined || patch.all_day !== undefined) {
			const t = patchedTimes(base, patch);
			Object.assign(o, { start: t.start, end: t.end, all_day: !!t.all_day });
		}
		await db
			.prepare(
				`INSERT INTO event_exceptions (event_id, occurrence_date, cancelled, override) VALUES (?, ?, 0, ?)
				 ON CONFLICT (event_id, occurrence_date) DO UPDATE SET cancelled = 0, override = excluded.override`,
			)
			.bind(id, opts.occurrence, JSON.stringify(o))
			.run();
		await db.prepare("UPDATE events SET updated_at = ?, created_by = CASE WHEN ? = 'ai' THEN 'ai' ELSE created_by END WHERE id = ?").bind(nowIso(), by, id).run();
		return { touched: [id], created: [] };
	}

	if (scope === "following") {
		const { before, after } = splitRule(e, opts.occurrence!);
		const occ = occurrenceTimes(e, opts.occurrence!);
		const t = patchedTimes({ all_day: e.all_day, start: occ.start, end: occ.end, timezone: e.timezone }, patch);
		const next: CalendarEvent = { ...e, id: newId(), ...t, rrule: patch.rrule !== undefined ? checkRule(patch.rrule) : after, created_by: by };
		for (const k of FIELDS) if (patch[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = patch[k];
		await db.batch([db.prepare("UPDATE events SET rrule = ?, updated_at = ? WHERE id = ?").bind(before, nowIso(), id)]);
		await insertEvent(db, next);
		// Exceptions after the split belong to the new series (same dates when the time of day is unchanged).
		await db.prepare("UPDATE event_exceptions SET event_id = ? WHERE event_id = ? AND occurrence_date >= ?").bind(next.id, id, opts.occurrence).run();
		return { touched: [id], created: [next.id] };
	}

	const t = patchedTimes(e, patch);
	const cols: Record<string, unknown> = { ...t, updated_at: nowIso() };
	for (const k of FIELDS) if (patch[k] !== undefined) cols[k] = patch[k] ?? null;
	if (patch.rrule !== undefined) cols.rrule = checkRule(patch.rrule);
	if (by === "ai") cols.created_by = "ai";
	const keys = Object.keys(cols);
	await db.prepare(`UPDATE events SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).bind(...Object.values(cols), id).run();
	// A changed time of day or rule makes old per-date exceptions meaningless.
	if (e.rrule && (cols.rrule !== undefined && cols.rrule !== e.rrule)) await db.prepare("DELETE FROM event_exceptions WHERE event_id = ?").bind(id).run();
	return { touched: [id], created: [] };
}

export async function deleteEvent(db: D1Database, id: string, opts: { scope?: EditScope; occurrence?: string } = {}): Promise<ChangeResult> {
	const e = editable(await getEvent(db, id));
	let scope = e.rrule ? (opts.scope ?? "all") : "all";
	if (scope !== "all" && !opts.occurrence) throw new EventError("Say which occurrence (its date) to delete.");
	if (scope === "following" && opts.occurrence! <= firstOccurrenceDate(e)) scope = "all";
	if (scope === "this") {
		await db
			.prepare(
				`INSERT INTO event_exceptions (event_id, occurrence_date, cancelled) VALUES (?, ?, 1)
				 ON CONFLICT (event_id, occurrence_date) DO UPDATE SET cancelled = 1`,
			)
			.bind(id, opts.occurrence)
			.run();
	} else if (scope === "following") {
		await db.batch([
			db.prepare("UPDATE events SET rrule = ?, updated_at = ? WHERE id = ?").bind(splitRule(e, opts.occurrence!).before, nowIso(), id),
			db.prepare("DELETE FROM event_exceptions WHERE event_id = ? AND occurrence_date >= ?").bind(id, opts.occurrence),
		]);
	} else {
		await db.prepare("DELETE FROM events WHERE id = ?").bind(id).run();
	}
	return { touched: [id], created: [] };
}

// ---------------------------------------------------------------------------
// Snapshots for undo

export interface EventSnapshot {
	events: CalendarEvent[];
	exceptions: EventException[];
}

export async function snapshotEvents(db: D1Database, ids: string[]): Promise<EventSnapshot> {
	if (!ids.length) return { events: [], exceptions: [] };
	const marks = ids.map(() => "?").join(",");
	const [events, exceptions] = await db.batch([
		db.prepare(`SELECT * FROM events WHERE id IN (${marks})`).bind(...ids),
		db.prepare(`SELECT * FROM event_exceptions WHERE event_id IN (${marks})`).bind(...ids),
	]);
	return { events: events.results as CalendarEvent[], exceptions: exceptions.results as EventException[] };
}

/** Puts events back as they were: removes `ids` (and anything created since), then re-inserts the snapshot. */
export async function restoreEvents(db: D1Database, snapshot: EventSnapshot, removeIds: string[]): Promise<void> {
	const stmts: D1PreparedStatement[] = [];
	const ids = [...new Set([...removeIds, ...snapshot.events.map((e) => e.id)])];
	if (ids.length) stmts.push(db.prepare(`DELETE FROM events WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids));
	for (const e of snapshot.events) {
		const keys = Object.keys(e);
		stmts.push(db.prepare(`INSERT INTO events (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...Object.values(e)));
	}
	for (const x of snapshot.exceptions) {
		stmts.push(db.prepare("INSERT INTO event_exceptions (event_id, occurrence_date, cancelled, override) VALUES (?, ?, ?, ?)").bind(x.event_id, x.occurrence_date, x.cancelled, x.override));
	}
	if (stmts.length) await db.batch(stmts);
}
