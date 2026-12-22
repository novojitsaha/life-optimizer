// Monthly goals: a short checklist per month plus one highlight, and the year
// recap built from them. Shared by the Worker, the web app and the mobile app.
import { z } from "zod";
import { AREAS, type Area } from "./life";

export const isoMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM");

export interface MonthGoal {
	id: string;
	/** YYYY-MM */
	month: string;
	title: string;
	area: Area;
	/** ISO date-time when ticked off; null while open. */
	done_at: string | null;
	note: string | null;
	sort_order: number;
	/** Weekly goals linked to this one; absent when there are none. */
	steps?: { done: number; total: number };
}

export interface MonthEntry {
	month: string;
	goals: MonthGoal[];
	highlight: string | null;
}

export interface YearMonthsResponse {
	/** Local YYYY-MM-DD. */
	today: string;
	year: number;
	/** Always 12 entries, January first. */
	months: MonthEntry[];
}

export const monthGoalInput = z.object({
	month: isoMonth,
	title: z.string().trim().min(1).max(160),
	area: z.enum(AREAS).default("other"),
	note: z.string().trim().max(500).nullish(),
});
export type MonthGoalInput = z.input<typeof monthGoalInput>;

export const monthGoalPatchInput = z
	.object({
		month: isoMonth,
		title: z.string().trim().min(1).max(160),
		area: z.enum(AREAS),
		done: z.boolean(),
		note: z.string().trim().max(500).nullable(),
		sort_order: z.number().int(),
	})
	.partial();
export type MonthGoalPatch = z.input<typeof monthGoalPatchInput>;

export const highlightInput = z.object({ highlight: z.string().trim().max(1000) });

/** The 12 months of a year as YYYY-MM. */
export const monthsOf = (year: number) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

/** "2026-12" → "2027-01". */
export function nextMonth(month: string): string {
	const [y, m] = month.split("-").map(Number);
	return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export interface MonthStat {
	month: string;
	total: number;
	done: number;
	/** done / total, null when the month had no goals. */
	rate: number | null;
	/** Past months and the current one; future months are left out of the averages. */
	started: boolean;
}

export interface YearRecap {
	year: number;
	total: number;
	done: number;
	rate: number | null;
	months: MonthStat[];
	/** Months that had at least one goal. */
	active_months: number;
	/** Months where every goal was done (and there was at least one). */
	perfect_months: string[];
	/** Highest completion rate, ties go to the month with more done. */
	best_month: MonthStat | null;
	/** Longest run of consecutive started months with every goal done. */
	longest_perfect_run: number;
	areas: { area: Area; total: number; done: number }[];
	highlights: { month: string; text: string }[];
	completed: MonthGoal[];
	/** Goals from finished months that were never ticked off. */
	missed: MonthGoal[];
}

/** Builds the recap for a year. `today` (YYYY-MM-DD) decides which months have started and finished. */
export function yearRecap(year: number, entries: MonthEntry[], today: string): YearRecap {
	const current = today.slice(0, 7);
	const byMonth = new Map(entries.map((e) => [e.month, e]));
	const months: MonthStat[] = monthsOf(year).map((month) => {
		const goals = byMonth.get(month)?.goals ?? [];
		const done = goals.filter((g) => g.done_at).length;
		return { month, total: goals.length, done, rate: goals.length ? done / goals.length : null, started: month <= current };
	});
	const all = monthsOf(year).flatMap((m) => byMonth.get(m)?.goals ?? []);
	const done = all.filter((g) => g.done_at).length;

	const perfect = months.filter((m) => m.total > 0 && m.done === m.total);
	let run = 0;
	let longest = 0;
	for (const m of months) {
		if (!m.started) break;
		run = m.total > 0 && m.done === m.total ? run + 1 : 0;
		longest = Math.max(longest, run);
	}

	const best = months.filter((m) => m.total > 0).reduce<MonthStat | null>((b, m) => (!b || (m.rate ?? 0) > (b.rate ?? 0) || (m.rate === b.rate && m.done > b.done) ? m : b), null);

	const areaMap = new Map<Area, { area: Area; total: number; done: number }>();
	for (const g of all) {
		const a = areaMap.get(g.area) ?? { area: g.area, total: 0, done: 0 };
		a.total++;
		if (g.done_at) a.done++;
		areaMap.set(g.area, a);
	}

	return {
		year,
		total: all.length,
		done,
		rate: all.length ? done / all.length : null,
		months,
		active_months: months.filter((m) => m.total > 0).length,
		perfect_months: perfect.map((m) => m.month),
		best_month: best,
		longest_perfect_run: longest,
		areas: [...areaMap.values()].sort((a, b) => b.done - a.done || b.total - a.total || a.area.localeCompare(b.area)),
		highlights: monthsOf(year).flatMap((m) => {
			const text = byMonth.get(m)?.highlight?.trim();
			return text ? [{ month: m, text }] : [];
		}),
		completed: all.filter((g) => g.done_at),
		missed: all.filter((g) => !g.done_at && g.month < current),
	};
}
