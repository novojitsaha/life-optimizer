import type { GoalWithProgress } from "@life-optimizer/shared/life";
import { money } from "@/lib/format";
import { shortDate } from "@/lib/dates";

export function fmtGoal(g: GoalWithProgress, v: number | null): string {
	if (v === null) return "–";
	if (g.metric === "finance") return money(v);
	if (g.metric === "habits") return `${Math.round(v)}%`;
	return `${Math.round(v * 100) / 100}${g.unit ? ` ${g.unit}` : ""}`;
}

export function goalSummary(g: GoalWithProgress): string {
	if (g.metric === "none") return g.target_date ? `By ${shortDate(g.target_date, { day: "numeric", month: "short", year: "numeric" })}` : "No target";
	const target = g.target_value === null ? "" : ` / ${g.direction === "at_most" ? "≤ " : ""}${fmtGoal(g, g.target_value)}`;
	return `${fmtGoal(g, g.progress.current)}${target}`;
}
