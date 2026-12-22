import type { WeekStartsOn } from "@life-optimizer/shared/weeks";
import { addWeeks, weekRange } from "@life-optimizer/shared/weeks";
import { shortDate } from "@/lib/dates";

/** "21–27 Dec" or "28 Dec – 3 Jan", in the reader's locale. */
export function weekLabel(week: string, startsOn: WeekStartsOn): string {
	const { from, to } = weekRange(week, startsOn);
	return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", timeZone: "UTC" }).formatRange(new Date(`${from}T00:00:00Z`), new Date(`${to}T00:00:00Z`));
}

export const weekFirstDay = (week: string, startsOn: WeekStartsOn) => shortDate(weekRange(week, startsOn).from, { day: "numeric", month: "short" });

/** "This week", "Last week", "Next week", or null for any other week. */
export function relativeWeek(week: string, current: string): string | null {
	if (week === current) return "This week";
	if (week === addWeeks(current, -1)) return "Last week";
	if (week === addWeeks(current, 1)) return "Next week";
	return null;
}
