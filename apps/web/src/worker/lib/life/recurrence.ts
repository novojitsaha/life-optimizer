// Expands events (one-off and repeating) into occurrences for a date range.
//
// Repeats are computed in "floating" wall-clock time in the event's own time
// zone (the rrule package's recommended approach): a 09:00 weekly meeting
// stays at 09:00 across daylight-saving changes. Each occurrence is then
// converted to a UTC instant. event_exceptions cancel or change single
// occurrences, identified by the local date of the original occurrence.
import { RRule, rrulestr } from "rrule";
import type { CalendarEvent, EventException, EventOverride, Occurrence } from "@life-optimizer/shared/life";
import { addDays, daysBetween, formatDate, parseDate, utcToWall, wallToUtc } from "./dates";

/** Most occurrences one event can produce in a single request. */
const MAX_PER_EVENT = 1000;

/** RRULE parts the app's own editor and the AI may use. Imported feeds may use any. */
const ALLOWED = new Set(["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "BYMONTH", "BYSETPOS", "COUNT", "UNTIL", "WKST"]);

/** Returns an error message, or null when the rule is usable. */
export function validateRRule(rule: string, strict = true): string | null {
	const body = rule.replace(/^RRULE:/i, "").trim();
	if (!body) return "empty rule";
	const parts = body.split(";").map((p) => p.split("=")[0].toUpperCase());
	if (!parts.includes("FREQ")) return "FREQ is required (DAILY, WEEKLY, MONTHLY or YEARLY)";
	if (strict) {
		const bad = parts.filter((p) => !ALLOWED.has(p));
		if (bad.length) return `unsupported rule part(s): ${bad.join(", ")}. Use FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, COUNT or UNTIL`;
		const freq = /FREQ=(\w+)/i.exec(body)?.[1].toUpperCase();
		if (!freq || !["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(freq)) return "FREQ must be DAILY, WEEKLY, MONTHLY or YEARLY";
		if (/COUNT=/i.test(body) && /UNTIL=/i.test(body)) return "use COUNT or UNTIL, not both";
	}
	try {
		rrulestr(`RRULE:${body}`, { dtstart: new Date(0) });
	} catch (e) {
		return `invalid rule: ${(e as Error).message}`;
	}
	return null;
}

export const normalizeRRule = (rule: string) => rule.replace(/^RRULE:/i, "").trim().toUpperCase();

const wallMs = (wall: string) => Date.parse(`${wall.slice(0, 19)}Z`);
const msToWall = (ms: number) => new Date(ms).toISOString().slice(0, 19);

interface Base {
	/** Floating start in ms (wall clock encoded as UTC). */
	start: number;
	/** Duration in ms (timed) or days (all-day). */
	length: number;
}

function base(e: CalendarEvent): Base {
	if (e.all_day) return { start: parseDate(e.start), length: Math.max(1, daysBetween(e.start, e.end)) };
	return { start: wallMs(utcToWall(e.start, e.timezone)), length: Date.parse(e.end) - Date.parse(e.start) };
}

/** Floating starts of the event's occurrences between two floating instants (inclusive). */
function starts(e: CalendarEvent, b: Base, from: number, to: number): number[] {
	if (!e.rrule) return b.start >= from && b.start <= to ? [b.start] : [];
	const rule = rrulestr(`RRULE:${normalizeRRule(e.rrule)}`, { dtstart: new Date(b.start) }) as RRule;
	const out: number[] = [];
	rule.between(new Date(from), new Date(to), true, (d) => {
		out.push(d.getTime());
		return out.length < MAX_PER_EVENT;
	});
	return out;
}

function parseOverride(x: EventException): EventOverride {
	if (!x.override) return {};
	try {
		return JSON.parse(x.override) as EventOverride;
	} catch {
		return {};
	}
}

/**
 * Occurrences overlapping the local dates [from, to] (inclusive) in display
 * time zone tz, sorted by start.
 */
export function expandEvents(events: CalendarEvent[], exceptions: EventException[], from: string, to: string, tz: string): Occurrence[] {
	const rangeStart = Date.parse(wallToUtc(`${from}T00:00:00`, tz));
	const rangeEnd = Date.parse(wallToUtc(`${addDays(to, 1)}T00:00:00`, tz));
	const byEvent = new Map<string, Map<string, EventException>>();
	for (const x of exceptions) {
		const m = byEvent.get(x.event_id) ?? new Map<string, EventException>();
		m.set(x.occurrence_date, x);
		byEvent.set(x.event_id, m);
	}
	const out: Occurrence[] = [];
	for (const e of events) {
		const b = base(e);
		const ex = byEvent.get(e.id);
		// Search a wider floating window: time-zone offsets, long events and moved occurrences.
		const pad = 8 * 86_400_000 + (e.all_day ? b.length * 86_400_000 : b.length);
		const fl = (iso: number) => wallMs(utcToWall(iso, e.timezone));
		for (const s of starts(e, b, fl(rangeStart) - pad, fl(rangeEnd) + 8 * 86_400_000)) {
			const occurrence_date = formatDate(s);
			const x = ex?.get(occurrence_date);
			if (x?.cancelled) continue;
			const o = x ? parseOverride(x) : {};
			let allDay = o.all_day ?? !!e.all_day;
			let start: string;
			let end: string;
			if (allDay && (o.start || e.all_day)) {
				start = o.start ?? occurrence_date;
				end = o.end ?? addDays(start, e.all_day ? b.length : 1);
			} else if (o.start) {
				allDay = false;
				start = o.start;
				end = o.end ?? new Date(Date.parse(o.start) + (e.all_day ? 3600_000 : b.length)).toISOString();
			} else {
				start = wallToUtc(msToWall(s), e.timezone);
				end = o.end ?? new Date(Date.parse(start) + b.length).toISOString();
			}
			const [startMs, endMs] = allDay
				? [Date.parse(wallToUtc(`${start}T00:00:00`, tz)), Date.parse(wallToUtc(`${end}T00:00:00`, tz))]
				: [Date.parse(start), Date.parse(end)];
			// Overlap test; zero-length events count when they start inside the range.
			if (!(startMs < rangeEnd && (endMs > rangeStart || (endMs === startMs && startMs >= rangeStart)))) continue;
			out.push({
				event_id: e.id,
				occurrence_date,
				title: o.title ?? e.title,
				notes: o.notes !== undefined ? o.notes : e.notes,
				location: o.location !== undefined ? o.location : e.location,
				all_day: allDay,
				start,
				end,
				recurring: !!e.rrule,
				read_only: e.source !== "app",
				color: e.color,
				area: e.area,
				source_id: e.source_id,
			});
		}
	}
	const key = (o: Occurrence) => (o.all_day ? `${o.start}T00:00:00.000Z` : o.start);
	return out.sort((a, b) => (a.all_day === b.all_day ? key(a).localeCompare(key(b)) : a.all_day ? -1 : 1) || a.title.localeCompare(b.title));
}

/** Local date of the first occurrence of an event (in its own zone). */
export const firstOccurrenceDate = (e: Pick<CalendarEvent, "all_day" | "start" | "timezone">) => (e.all_day ? e.start : utcToWall(e.start, e.timezone).slice(0, 10));

/**
 * "This and following": the old rule ends the day before occurrenceDate. Returns
 * the old event's new rule, and the rule for the new series starting at
 * occurrenceDate (COUNT reduced by the occurrences already past).
 */
export function splitRule(e: CalendarEvent, occurrenceDate: string): { before: string; after: string } {
	const rule = normalizeRRule(e.rrule ?? "");
	const b = base(e);
	const cut = parseDate(occurrenceDate);
	const parts = rule.split(";").filter((p) => !/^(COUNT|UNTIL)=/.test(p));
	const until = new Date(cut - 1000).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
	let after = rule;
	const count = /COUNT=(\d+)/.exec(rule)?.[1];
	if (count) {
		const done = cut > b.start ? starts(e, b, b.start, cut - 1).length : 0;
		after = [...parts, `COUNT=${Math.max(1, Number(count) - done)}`].join(";");
	}
	return { before: [...parts, `UNTIL=${until}`].join(";"), after };
}

/** A short English description of a rule, for the UI and the AI ("every week on Monday"). */
export function describeRRule(rule: string): string {
	try {
		return rrulestr(`RRULE:${normalizeRRule(rule)}`, { dtstart: new Date(0) }).toText();
	} catch {
		return rule;
	}
}
