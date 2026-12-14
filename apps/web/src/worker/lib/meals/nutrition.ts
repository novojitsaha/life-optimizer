// Daily totals from the meal log, the target that applies to a day, and the
// value of a 'nutrition' goal.
import type { MealLog, Macros, NutritionRule, NutritionTarget, NutritionTargetRow } from "@life-optimizer/shared/meals";
import { addDays, weekStart } from "../life/dates";
import { ZERO, addMacros, roundMacros } from "./macros";

const r1 = (n: number) => Math.round(n * 10) / 10;

type LogLike = Pick<MealLog, "date" | "status" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g">;

/** Totals per date over eaten meals. Dates without an eaten meal are absent. */
export function dayTotals(logs: LogLike[]): Map<string, Macros> {
	const out = new Map<string, Macros>();
	for (const l of logs) {
		if (l.status !== "eaten") continue;
		const m: Macros = { kcal: l.kcal ?? 0, protein_g: l.protein_g ?? 0, carbs_g: l.carbs_g ?? 0, fat_g: l.fat_g ?? 0, fiber_g: l.fiber_g ?? 0 };
		out.set(l.date, addMacros(out.get(l.date) ?? ZERO, m));
	}
	for (const [d, m] of out) out.set(d, roundMacros(m));
	return out;
}

/**
 * The target for a date: the latest row valid on that date for the day type,
 * falling back to 'default'.
 */
export function targetFor(date: string, rows: Pick<NutritionTargetRow, "valid_from" | "day_type" | "kcal" | "protein_g" | "carbs_g" | "fat_g" | "fiber_g">[], dayType: "default" | "training" = "default"): NutritionTarget | null {
	const pick = (type: string) =>
		rows
			.filter((r) => r.day_type === type && r.valid_from <= date)
			.sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
	const r = (dayType !== "default" && pick(dayType)) || pick("default");
	return r ? { kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g, fiber_g: r.fiber_g } : null;
}

/** Within `tolerance` of the kcal target, and protein no more than `tolerance` short. */
export function onTarget(day: Macros, target: NutritionTarget, tolerance = 0.1): boolean {
	const kcalOk = Math.abs(day.kcal - target.kcal) <= target.kcal * tolerance;
	const proteinOk = day.protein_g >= target.protein_g * (1 - tolerance);
	return kcalOk && proteinOk;
}

/** What is left of today's target (negative = over). */
export function remaining(day: Macros, target: NutritionTarget): Macros {
	return roundMacros({
		kcal: target.kcal - day.kcal,
		protein_g: target.protein_g - day.protein_g,
		carbs_g: target.carbs_g - day.carbs_g,
		fat_g: target.fat_g - day.fat_g,
		fiber_g: (target.fiber_g ?? 0) - day.fiber_g,
	});
}

function measure(rule: NutritionRule, days: [string, Macros][], targets: Parameters<typeof targetFor>[1]): number | null {
	switch (rule.measure) {
		case "logged_days":
			return days.length;
		case "days_on_target":
			return days.filter(([d, m]) => {
				const t = targetFor(d, targets);
				return t ? onTarget(m, t, rule.tolerance) : false;
			}).length;
		default: {
			if (!days.length) return null;
			const key = ({ avg_kcal: "kcal", avg_protein: "protein_g", avg_carbs: "carbs_g", avg_fat: "fat_g" } as const)[rule.measure];
			return r1(days.reduce((s, [, m]) => s + m[key], 0) / days.length);
		}
	}
}

/**
 * Value for a nutrition goal. 'week': the latest week with meals logged (the
 * current week only once it has logs), plus each week's value since start.
 * 'goal_period': over all days since start. Days after today are ignored.
 */
export function nutritionValue(
	g: { start_date: string; target_date: string | null },
	rule: NutritionRule,
	logs: LogLike[],
	targets: Parameters<typeof targetFor>[1],
	today: string,
): { value: number | null; as_of: string | null; weeks: { week: string; value: number }[] } {
	const end = g.target_date && g.target_date < today ? g.target_date : today;
	const days = [...dayTotals(logs)].filter(([d]) => d >= g.start_date && d <= end).sort(([a], [b]) => a.localeCompare(b));
	if (!days.length) return { value: null, as_of: null, weeks: [] };
	if (rule.per === "goal_period") return { value: measure(rule, days, targets), as_of: days[days.length - 1][0], weeks: [] };

	const byWeek = new Map<string, [string, Macros][]>();
	for (const day of days) {
		const w = weekStart(day[0]);
		byWeek.set(w, [...(byWeek.get(w) ?? []), day]);
	}
	const weeks = [...byWeek.keys()].sort().map((week) => ({ week, value: measure(rule, byWeek.get(week)!, targets) ?? 0 }));
	const last = weeks[weeks.length - 1];
	return { value: last.value, as_of: addDays(last.week, 6) < end ? addDays(last.week, 6) : end, weeks };
}
