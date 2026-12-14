// Goal progress and pace.
//
// - manual: the latest check-in (aggregate 'latest', e.g. weight) or the sum of
//   check-ins since start (aggregate 'sum', e.g. km run).
// - habits: the linked habits' average completion rate since start, in percent.
// - finance: computed from transactions with the dashboard's own functions,
//   so the numbers match. Judged per calendar month ('month') or in total
//   since start ('goal_period').
// - nutrition: computed from the meal log against the nutrition targets
//   (lib/meals/nutrition.ts). Judged per week ('week') or since start.
//
// Pace compares progress with a straight line from baseline (at start_date)
// to target (at target_date): within 10 percentage points is on track.
import type { FinanceRule, Goal, GoalCheckin, GoalProgress, Pace } from "@life-optimizer/shared/life";
import { type NutritionRule, nutritionRule } from "@life-optimizer/shared/meals";
import { type Tx, kpis, monthOf, spendingByCategory } from "../analytics";
import { addDays, daysBetween } from "./dates";

const r2 = (n: number) => Math.round(n * 100) / 100;
export const PACE_TOLERANCE = 0.1;

type G = Pick<Goal, "metric" | "direction" | "baseline_value" | "target_value" | "aggregate" | "start_date" | "target_date" | "status" | "finance_rule"> & { nutrition_rule?: string | null };

export function reached(g: Pick<Goal, "direction" | "target_value">, current: number | null): boolean {
	if (current === null || g.target_value === null) return false;
	return g.direction === "at_most" ? current <= g.target_value : current >= g.target_value;
}

export function manualValue(g: Pick<Goal, "aggregate" | "start_date">, checkins: Pick<GoalCheckin, "date" | "value">[]): { value: number | null; as_of: string | null } {
	const withValue = checkins.filter((c) => c.value !== null && c.date >= g.start_date).sort((a, b) => a.date.localeCompare(b.date));
	if (!withValue.length) return { value: null, as_of: null };
	const last = withValue[withValue.length - 1];
	if (g.aggregate === "sum") return { value: r2(withValue.reduce((s, c) => s + (c.value ?? 0), 0)), as_of: last.date };
	return { value: last.value, as_of: last.date };
}

export function parseFinanceRule(json: string | null): FinanceRule | null {
	if (!json) return null;
	try {
		const r = JSON.parse(json) as FinanceRule;
		return r && typeof r.measure === "string" ? { ...r, per: r.per ?? "month" } : null;
	} catch {
		return null;
	}
}

export function parseNutritionRule(json: string | null): NutritionRule | null {
	if (!json) return null;
	try {
		const r = nutritionRule.safeParse(JSON.parse(json));
		return r.success ? r.data : null;
	} catch {
		return null;
	}
}

/** The finance measure over a set of transactions. */
export function financeMeasure(rule: FinanceRule, txs: Tx[]): number {
	switch (rule.measure) {
		case "total_spend":
			return kpis(txs).spent;
		case "net_savings":
			return kpis(txs).net;
		case "income":
			return kpis(txs).income;
		case "category_spend": {
			const want = rule.category?.toLowerCase();
			return spendingByCategory(txs).find((c) => c.category.toLowerCase() === want)?.amount ?? 0;
		}
		case "merchant_spend": {
			const want = rule.merchant?.toLowerCase() ?? "";
			const list = txs.filter((t) => t.amount < 0 && t.category !== "Transfers" && (t.merchant_key === want || (t.merchant ?? "").toLowerCase() === want));
			return r2(-list.reduce((s, t) => s + t.amount, 0));
		}
	}
}

/**
 * Finance value for a goal. 'month': the latest month with data (the current
 * month only once it has transactions), plus each month's value since start.
 */
export function financeValue(
	g: Pick<Goal, "start_date" | "target_date">,
	rule: FinanceRule,
	txs: Tx[],
): { value: number | null; as_of: string | null; months: { month: string; value: number }[] } {
	const end = g.target_date ?? "9999-12-31";
	const inGoal = txs.filter((t) => t.date >= g.start_date && t.date <= end);
	if (rule.per === "goal_period") {
		if (!inGoal.length) return { value: null, as_of: null, months: [] };
		return { value: r2(financeMeasure(rule, inGoal)), as_of: inGoal[inGoal.length - 1].date, months: [] };
	}
	const startMonth = monthOf(g.start_date);
	const byMonth = new Map<string, Tx[]>();
	for (const t of txs) {
		const m = monthOf(t.date);
		if (m < startMonth || t.date > end) continue;
		byMonth.set(m, [...(byMonth.get(m) ?? []), t]);
	}
	const months = [...byMonth.keys()].sort().map((month) => ({ month, value: r2(financeMeasure(rule, byMonth.get(month)!)) }));
	const last = months[months.length - 1];
	return { value: last?.value ?? null, as_of: last?.month ?? null, months };
}

export function progress(g: G, current: number | null, asOf: string | null, today: string): GoalProgress {
	const days_left = g.target_date ? daysBetween(today, g.target_date) : null;
	const out: GoalProgress = { current, as_of: asOf, fraction: null, expected: null, pace: null, days_left };
	if (g.status === "achieved") return { ...out, pace: "achieved" };
	if (current === null || g.target_value === null) return out;

	// Per-month finance goals, per-week nutrition goals and habit-rate goals are
	// judged against the target directly.
	const rule = g.metric === "finance" ? parseFinanceRule(g.finance_rule) : null;
	const nRule = g.metric === "nutrition" ? parseNutritionRule(g.nutrition_rule ?? null) : null;
	if (g.metric === "habits" || rule?.per === "month" || nRule?.per === "week") {
		const ok = reached(g, current);
		const near = g.target_value !== 0 && Math.abs(current - g.target_value) / Math.abs(g.target_value) <= PACE_TOLERANCE;
		out.pace = ok ? "on_track" : near ? "on_track" : "behind";
		if (ok && g.direction !== "at_most" && current > g.target_value * (1 + PACE_TOLERANCE)) out.pace = "ahead";
		out.fraction = g.target_value ? r2(current / g.target_value) : null;
		return out;
	}

	const baseline = g.baseline_value ?? 0;
	const span = g.target_value - baseline;
	out.fraction = span !== 0 ? r2((current - baseline) / span) : reached(g, current) ? 1 : 0;
	if (reached(g, current) && span !== 0) return { ...out, pace: "achieved" };
	if (!g.target_date) return out;
	const total = daysBetween(g.start_date, g.target_date);
	const elapsed = Math.min(Math.max(daysBetween(g.start_date, today), 0), total);
	const timeFraction = total > 0 ? elapsed / total : 1;
	out.expected = r2(baseline + span * timeFraction);
	const diff = (out.fraction ?? 0) - timeFraction;
	out.pace = diff > PACE_TOLERANCE ? "ahead" : diff < -PACE_TOLERANCE ? "behind" : "on_track";
	return out;
}

/** Goals worth mentioning on a given day: behind pace, or due within `withinDays`. */
export function needsAttention(g: Pick<Goal, "status" | "target_date">, p: { pace: Pace }, today: string, withinDays = 14): boolean {
	if (g.status !== "active") return false;
	if (p.pace === "behind") return true;
	return !!g.target_date && g.target_date >= today && g.target_date <= addDays(today, withinDays);
}
