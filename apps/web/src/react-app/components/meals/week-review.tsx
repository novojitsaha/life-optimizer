// The week in review on the Plan tab, once the week has started: days on
// target, average kcal and protein, meals as planned, eating out and
// delivery, groceries vs budget, boxes that went to waste, and recipes to
// rate. The chat walks through it and turns it into next week's plan.
import { ClipboardCheck, MessageSquare } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { WeeklyReview } from "@life-optimizer/shared/meals";
import { getMealReview } from "@/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { money } from "@/format";
import { href } from "@/router";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
	return (
		<div className="rounded-lg border p-3">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-lg font-semibold tabular-nums">{value}</dd>
			{sub && <dd className="text-xs text-muted-foreground">{sub}</dd>}
		</div>
	);
}

export function WeekReview({ week }: { week: string }) {
	const [r, setR] = useState<WeeklyReview | null>(null);
	useEffect(() => {
		getMealReview(week).then(setR, (e: Error) => toast.error(e.message));
	}, [week]);
	if (!r || !r.days.length) return null;
	const s = r.summary;
	const out = r.eating_out.restaurants + r.eating_out.delivery_orders;
	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
				<div>
					<CardTitle className="flex items-center gap-2">
						<ClipboardCheck className="size-4 text-primary" aria-hidden="true" /> Week in review
					</CardTitle>
					<CardDescription>
						{r.days.length < 7 ? `So far, ${r.days.length} of 7 days` : "Monday to Sunday"}
					</CardDescription>
				</div>
				<a href={href("/chat", { q: `Review my week of meals (week of ${r.week_start}) and help me plan next week.` })} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">
					<MessageSquare className="size-4" aria-hidden="true" /> Review in chat
				</a>
			</CardHeader>
			<CardContent className="space-y-3">
				<dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
					<Stat label="Days on target" value={`${s.days_on_target} / ${r.days.length}`} sub={`${s.days_logged} days logged`} />
					<Stat label="Average kcal" value={s.avg_kcal != null ? s.avg_kcal.toLocaleString() : "–"} sub={s.target_kcal ? `target ${s.target_kcal.toLocaleString()}` : undefined} />
					<Stat label="Average protein" value={s.avg_protein_g != null ? `${s.avg_protein_g} g` : "–"} sub={s.target_protein_g ? `target ${s.target_protein_g} g` : undefined} />
					<Stat label="Meals as planned" value={`${s.eaten_as_planned} / ${s.planned_meals}`} sub={`${s.skipped} skipped, ${s.off_plan.length} off-plan`} />
					<Stat label="Groceries" value={money(r.groceries.spend)} sub={r.groceries.budget != null ? (r.groceries.over_by != null && r.groceries.over_by > 0 ? `${money(r.groceries.over_by)} over budget` : `budget ${money(r.groceries.budget)}`) : undefined} />
					<Stat label="Eating out and delivery" value={money(r.eating_out.restaurant_spend + r.eating_out.delivery_spend)} sub={`${out} time${out === 1 ? "" : "s"}${r.eating_out.delivery_orders ? `, ${r.eating_out.delivery_orders} delivered` : ""}`} />
					<Stat label="Boxes wasted" value={String(r.wasted_boxes.reduce((a, b) => a + b.portions, 0))} sub={r.wasted_boxes.map((b) => b.title).join(", ") || undefined} />
					<Stat label="Weight" value={r.weight.end != null ? `${r.weight.end} kg` : "–"} sub={r.weight.change != null ? `${r.weight.change > 0 ? "+" : ""}${r.weight.change} kg this week` : undefined} />
				</dl>
				{r.recipes_to_rate.length > 0 && (
					<p className="text-sm">
						Rate what you ate:{" "}
						<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/chat", { q: `Let me rate the recipes I ate this week: ${r.recipes_to_rate.map((x) => x.title).join(", ")}` })}>
							{r.recipes_to_rate.map((x) => x.title).join(", ")}
						</a>
					</p>
				)}
			</CardContent>
		</Card>
	);
}
