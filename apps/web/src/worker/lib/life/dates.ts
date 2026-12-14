// Local calendar dates (YYYY-MM-DD strings) and time-zone conversion with Intl,
// so the Worker needs no date library. Date arithmetic on YYYY-MM-DD runs in
// UTC, where every day is 24 hours.

const DAY_MS = 86_400_000;

export const parseDate = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
export const formatDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => formatDate(parseDate(d) + n * DAY_MS);
export const daysBetween = (a: string, b: string) => Math.round((parseDate(b) - parseDate(a)) / DAY_MS);
/** 0 = Monday ... 6 = Sunday. */
export const weekdayIndex = (d: string) => (new Date(parseDate(d)).getUTCDay() + 6) % 7;
/** Monday of the week containing d. */
export const weekStart = (d: string) => addDays(d, -weekdayIndex(d));

export function* eachDay(from: string, to: string): Generator<string> {
	for (let ms = parseDate(from), end = parseDate(to); ms <= end; ms += DAY_MS) yield formatDate(ms);
}

export function isValidTimeZone(tz: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}

const partsCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string) {
	let f = partsCache.get(tz);
	if (!f) {
		f = new Intl.DateTimeFormat("en-US", {
			timeZone: tz,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		partsCache.set(tz, f);
	}
	return f;
}

/** Wall-clock time in tz for a UTC instant, as 'YYYY-MM-DDTHH:mm:ss'. */
export function utcToWall(instant: string | number | Date, tz: string): string {
	const p = Object.fromEntries(fmt(tz).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
}

/** Local date in tz for a UTC instant. */
export const localDate = (instant: string | number | Date, tz: string) => utcToWall(instant, tz).slice(0, 10);

/** Today's local date in tz. */
export const today = (tz: string, now: Date = new Date()) => localDate(now, tz);

const wallMs = (wall: string) => {
	const [d, t = "00:00:00"] = wall.split("T");
	const [h, m, s = "0"] = t.split(":");
	return parseDate(d) + (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000;
};

/**
 * UTC instant for a wall-clock time in tz. In a spring-forward gap the time is
 * moved forward by the gap; in a fall-back overlap the earlier instant wins.
 */
export function wallToUtc(wall: string, tz: string): string {
	const target = wallMs(wall);
	const offsetAt = (ms: number) => wallMs(utcToWall(ms, tz)) - ms;
	// Offsets a day either side cover both sides of any daylight-saving change.
	const o1 = offsetAt(target - 86_400_000);
	const o2 = offsetAt(target + 86_400_000);
	const matches = (ms: number) => wallMs(utcToWall(ms, tz)) === target;
	const candidates = [target - Math.max(o1, o2), target - Math.min(o1, o2)].filter(matches);
	// Overlap: both match, the earlier instant wins. Gap: neither matches, move forward.
	const ms = candidates.length ? Math.min(...candidates) : target - Math.min(o1, o2);
	return new Date(ms).toISOString();
}

/** Normalizes an input date-time: with Z/offset → that instant; without → wall time in tz. */
export function toUtc(input: string, tz: string): string {
	if (/(Z|[+-]\d{2}:\d{2})$/.test(input)) return new Date(input).toISOString();
	return wallToUtc(input.length === 16 ? `${input}:00` : input, tz);
}
