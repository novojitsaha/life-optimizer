import type { Occurrence } from "@life-optimizer/shared/life";

// Plain YYYY-MM-DD arithmetic and wall-clock times in the app's time zone.

export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** 0 = Monday ... 6 = Sunday. */
export const weekdayIndex = (d: string) => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;

export const weekStart = (d: string, startsOn: "monday" | "sunday" = "monday") => addDays(d, -((weekdayIndex(d) + (startsOn === "sunday" ? 1 : 0)) % 7));

export const monthStart = (d: string) => `${d.slice(0, 7)}-01`;

export function addMonths(d: string, n: number): string {
	const [y, m, day] = d.split("-").map(Number);
	const first = new Date(Date.UTC(y, m - 1 + n, 1));
	const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
	return `${first.toISOString().slice(0, 8)}${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** A UTC instant as wall-clock "YYYY-MM-DDTHH:mm" in `tz`. */
export function toWall(iso: string, tz: string): string {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
			.formatToParts(new Date(iso))
			.map((p) => [p.type, p.value]),
	);
	return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export const shortDate = (d: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
	new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: "UTC" });

export const longDate = (d: string) => shortDate(d, { weekday: "long", day: "numeric", month: "long" });

export function eventTime(o: Occurrence, tz: string): string {
	if (o.all_day) return "All day";
	return `${toWall(o.start, tz).slice(11)}–${toWall(o.end, tz).slice(11)}`;
}

export function timeLeft(days: number) {
	if (days < 0) return "Past target date";
	if (days === 0) return "Due today";
	return `${days} ${days === 1 ? "day" : "days"} left`;
}

export function nextEvent(events: Occurrence[], now: number) {
	return events
		.filter((e) => !e.all_day && Date.parse(e.end) > now)
		.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
}
