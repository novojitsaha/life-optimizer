// One-way import of iCal feeds (Google Calendar's "Secret address in iCal
// format"). Each sync replaces the source's events, so edits and deletions in
// Google show up here; ids are derived from the iCal UID so they stay stable.
// Imported events are read-only in the app.
import type { CalendarEvent, EventException } from "@life-optimizer/shared/life";
import { addDays, isValidTimeZone, localDate, today as todayIn, wallToUtc } from "./dates";
import { normalizeRRule, validateRRule } from "./recurrence";
import { getSettings } from "./store";

/** Non-repeating events that ended longer ago than this are not imported. */
const KEEP_PAST_DAYS = 400;

interface Prop {
	name: string;
	params: Record<string, string>;
	value: string;
}

function unfold(text: string): string[] {
	return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line: string): Prop | null {
	// NAME;PARAM=a;PARAM2="b:c":VALUE — the value starts at the first colon outside quotes.
	let inQuote = false;
	let i = 0;
	for (; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') inQuote = !inQuote;
		else if (ch === ":" && !inQuote) break;
	}
	if (i >= line.length) return null;
	const [name, ...params] = line.slice(0, i).split(";");
	return {
		name: name.toUpperCase(),
		params: Object.fromEntries(params.map((p) => {
			const [k, v = ""] = p.split("=");
			return [k.toUpperCase(), v.replace(/^"|"$/g, "")];
		})),
		value: line.slice(i + 1),
	};
}

const unescapeText = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");

export interface IcsTime {
	allDay: boolean;
	/** All-day: YYYY-MM-DD. Timed: UTC ISO. */
	value: string;
	tz: string;
}

export function parseIcsTime(p: Prop, defaultTz: string): IcsTime {
	const v = p.value.trim();
	const date = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
	if (p.params.VALUE === "DATE" || /^\d{8}$/.test(v)) return { allDay: true, value: date, tz: defaultTz };
	const wall = `${date}T${v.slice(9, 11)}:${v.slice(11, 13)}:${v.slice(13, 15) || "00"}`;
	if (v.endsWith("Z")) return { allDay: false, value: new Date(`${wall}Z`).toISOString(), tz: p.params.TZID && isValidTimeZone(p.params.TZID) ? p.params.TZID : defaultTz };
	const tz = p.params.TZID && isValidTimeZone(p.params.TZID) ? p.params.TZID : defaultTz;
	return { allDay: false, value: wallToUtc(wall, tz), tz };
}

/** ISO 8601 duration (P1D, PT1H30M, P1W) in ms. */
export function parseDuration(d: string): number {
	const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d.trim());
	if (!m) return 0;
	const [, sign, w, day, h, min, s] = m;
	const ms = ((Number(w ?? 0) * 7 + Number(day ?? 0)) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0)) * 1000;
	return sign === "-" ? -ms : ms;
}

interface RawEvent {
	props: Prop[];
}

function vevents(text: string): RawEvent[] {
	const out: RawEvent[] = [];
	let cur: Prop[] | null = null;
	let depth = 0;
	for (const line of unfold(text)) {
		if (/^BEGIN:VEVENT$/i.test(line)) {
			cur = [];
			depth = 0;
			continue;
		}
		if (!cur) continue;
		if (/^END:VEVENT$/i.test(line)) {
			out.push({ props: cur });
			cur = null;
			continue;
		}
		if (/^BEGIN:/i.test(line)) depth++;
		else if (/^END:/i.test(line)) depth--;
		else if (depth === 0) {
			const p = parseLine(line);
			if (p) cur.push(p);
		}
	}
	return out;
}

export interface ParsedFeed {
	events: CalendarEvent[];
	exceptions: EventException[];
}

/** Stable event id for an iCal UID within a source. */
export const icsEventId = (sourceId: string, uid: string) => `ics:${sourceId}:${uid}`.slice(0, 500);

export function parseIcs(text: string, source: { id: string; color: string | null }, defaultTz: string, today: string): ParsedFeed {
	const events = new Map<string, CalendarEvent>();
	const overrides: { uid: string; recurrence: IcsTime; e: CalendarEvent; cancelled: boolean }[] = [];
	const exdates: { uid: string; times: IcsTime[] }[] = [];
	const cutoff = addDays(today, -KEEP_PAST_DAYS);

	for (const raw of vevents(text)) {
		const get = (n: string) => raw.props.find((p) => p.name === n);
		const uid = get("UID")?.value.trim();
		const dtstart = get("DTSTART");
		if (!uid || !dtstart) continue;
		const start = parseIcsTime(dtstart, defaultTz);
		const dtend = get("DTEND");
		const duration = get("DURATION");
		let end: string;
		if (dtend) end = parseIcsTime(dtend, defaultTz).value;
		else if (duration) {
			const ms = parseDuration(duration.value);
			end = start.allDay ? addDays(start.value, Math.max(1, Math.round(ms / 86_400_000))) : new Date(Date.parse(start.value) + ms).toISOString();
		} else end = start.allDay ? addDays(start.value, 1) : start.value;
		if (start.allDay && end <= start.value) end = addDays(start.value, 1);

		const rruleProp = get("RRULE");
		const rrule = rruleProp && !validateRRule(rruleProp.value, false) ? normalizeRRule(rruleProp.value) : null;
		const cancelled = get("STATUS")?.value.toUpperCase() === "CANCELLED";
		const e: CalendarEvent = {
			id: icsEventId(source.id, uid),
			title: unescapeText(get("SUMMARY")?.value ?? "(no title)").slice(0, 200),
			notes: get("DESCRIPTION") ? unescapeText(get("DESCRIPTION")!.value).slice(0, 5000) : null,
			location: get("LOCATION") ? unescapeText(get("LOCATION")!.value).slice(0, 300) : null,
			all_day: start.allDay ? 1 : 0,
			start: start.value,
			end,
			timezone: start.tz,
			rrule,
			area: null,
			goal_id: null,
			habit_id: null,
			color: source.color,
			source: "ics",
			source_id: source.id,
			external_id: uid,
			created_by: "import",
		};
		const rid = get("RECURRENCE-ID");
		if (rid) {
			overrides.push({ uid, recurrence: parseIcsTime(rid, start.tz), e, cancelled });
			continue;
		}
		if (cancelled) continue;
		if (!rrule && end.slice(0, 10) < cutoff) continue;
		events.set(uid, e);
		const ex = raw.props.filter((p) => p.name === "EXDATE");
		if (ex.length) exdates.push({ uid, times: ex.flatMap((p) => p.value.split(",").map((v) => parseIcsTime({ ...p, value: v }, start.tz))) });
	}

	const exceptions = new Map<string, EventException>();
	const occDate = (master: CalendarEvent, t: IcsTime) => (t.allDay ? t.value : localDate(t.value, master.timezone));
	for (const { uid, times } of exdates) {
		const master = events.get(uid)!;
		for (const t of times) {
			const d = occDate(master, t);
			exceptions.set(`${master.id}|${d}`, { event_id: master.id, occurrence_date: d, cancelled: 1, override: null });
		}
	}
	for (const o of overrides) {
		const master = events.get(o.uid);
		if (!master) {
			// A moved single occurrence without its series in the feed: keep it as its own event.
			if (!o.cancelled) events.set(`${o.uid}|${o.recurrence.value}`, { ...o.e, id: icsEventId(source.id, `${o.uid}|${o.recurrence.value}`), external_id: `${o.uid}|${o.recurrence.value}` });
			continue;
		}
		const d = occDate(master, o.recurrence);
		exceptions.set(`${master.id}|${d}`, {
			event_id: master.id,
			occurrence_date: d,
			cancelled: o.cancelled ? 1 : 0,
			override: o.cancelled ? null : JSON.stringify({ title: o.e.title, notes: o.e.notes, location: o.e.location, start: o.e.start, end: o.e.end, all_day: !!o.e.all_day }),
		});
	}
	return { events: [...events.values()], exceptions: [...exceptions.values()] };
}

export interface CalendarSource {
	id: string;
	name: string;
	kind: "ics";
	url: string;
	color: string | null;
	enabled: number;
	last_synced_at: string | null;
	last_error: string | null;
}

export const feedUrl = (url: string) => url.trim().replace(/^webcal:\/\//i, "https://");

/** Fetches a source's feed and replaces its events. Records the outcome on the source. */
export async function syncSource(db: D1Database, source: CalendarSource, fetcher: typeof fetch = fetch): Promise<{ events: number; error?: string }> {
	const { timezone } = await getSettings(db);
	try {
		const res = await fetcher(feedUrl(source.url), { headers: { Accept: "text/calendar" } });
		if (!res.ok) throw new Error(`The calendar address answered ${res.status}.`);
		const text = await res.text();
		if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That address didn't return an iCal calendar.");
		const feed = parseIcs(text, source, timezone, todayIn(timezone));
		const stmts: D1PreparedStatement[] = [db.prepare("DELETE FROM events WHERE source_id = ?").bind(source.id)];
		const keys = ["id", "title", "notes", "location", "all_day", "start", "end", "timezone", "rrule", "area", "goal_id", "habit_id", "color", "source", "source_id", "external_id", "created_by"] as const;
		for (const e of feed.events) stmts.push(db.prepare(`INSERT INTO events (${keys.join(", ")}) VALUES (${keys.map(() => "?").join(", ")})`).bind(...keys.map((k) => e[k])));
		for (const x of feed.exceptions) stmts.push(db.prepare("INSERT INTO event_exceptions (event_id, occurrence_date, cancelled, override) VALUES (?, ?, ?, ?)").bind(x.event_id, x.occurrence_date, x.cancelled, x.override));
		stmts.push(db.prepare("UPDATE calendar_sources SET last_synced_at = ?, last_error = NULL WHERE id = ?").bind(new Date().toISOString(), source.id));
		// D1 runs a batch as one transaction, so a failed sync leaves the old events in place.
		await db.batch(stmts);
		return { events: feed.events.length };
	} catch (e) {
		const error = (e as Error).message.slice(0, 300);
		await db.prepare("UPDATE calendar_sources SET last_error = ? WHERE id = ?").bind(error, source.id).run();
		return { events: 0, error };
	}
}

export async function syncAll(db: D1Database): Promise<void> {
	const { results } = await db.prepare("SELECT * FROM calendar_sources WHERE enabled = 1").all<CalendarSource>();
	for (const s of results) await syncSource(db, s);
}
