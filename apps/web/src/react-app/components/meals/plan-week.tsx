// One week's meal plan: a card per day with its meals, planned kcal and
// protein against the target, office lunches, and calendar hints (dinner out,
// trips). Planning itself happens in the chat; this view reads the plan and
// confirms it.
import { AlertTriangle, Briefcase, CalendarX, MessageSquare, ShoppingCart, Utensils } from "lucide-react";
import type { MealSlot, PlanView } from "@life-optimizer/shared/meals";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/life/ui";
import { shortDate } from "@/lib/dates";
import { href } from "@/router";
import { cn } from "@/lib/utils";

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];
const LABEL: Record<MealSlot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

export function PlanWeek({ view, today, onConfirm, confirming }: { view: PlanView; today: string; onConfirm: () => void; confirming: boolean }) {
	if (!view.plan) {
		return (
			<EmptyState icon={Utensils} title="No plan for this week yet" description="Ask the assistant to plan your week. It reads your calendar, targets and recipes, and proposes meals you can swap before you confirm.">
				<a href={href("/chat", { q: `Plan my meals for the week of ${view.week_start}` })} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground">
					<MessageSquare className="size-4" /> Plan in chat
				</a>
			</EmptyState>
		);
	}
	const general = view.warnings.filter((w) => !w.date);
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center gap-2 text-sm">
				<Badge variant={view.plan.status === "confirmed" ? "default" : "secondary"}>{view.plan.status === "draft" ? "Draft" : view.plan.status === "confirmed" ? "Confirmed" : "Closed"}</Badge>
				{view.budget != null && <span className="text-muted-foreground">Budget €{view.budget}/week</span>}
				<span className="ml-auto" />
				<a href={href("/chat")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">
					<MessageSquare className="size-4" /> Change in chat
				</a>
				<Button onClick={onConfirm} disabled={confirming}>
					<ShoppingCart /> {view.plan.status === "confirmed" ? "Refresh grocery list" : "Confirm and make list"}
				</Button>
			</div>
			{general.length > 0 && (
				<ul className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm" aria-label="Plan warnings">
					{general.map((w, i) => (
						<li key={i} className="flex gap-2">
							<AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
							{w.message}
						</li>
					))}
				</ul>
			)}
			<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
				{view.days.map((d) => {
					const meals = view.slots.filter((s) => s.date === d.date);
					const hints = view.calendar.filter((h) => h.date === d.date);
					const warnings = view.warnings.filter((w) => w.date === d.date);
					const kcal = d.planned?.kcal ?? 0;
					const pct = d.target ? Math.min(100, Math.round((kcal / d.target.kcal) * 100)) : 0;
					return (
						<Card key={d.date} className={cn("gap-3 py-4", d.date === today && "ring-2 ring-primary/40")}>
							<CardHeader className="px-4">
								<CardTitle className="flex items-center gap-2 text-sm">
									{shortDate(d.date)}
									{d.office_lunch && (
										<Badge variant="outline" className="gap-1 font-normal">
											<Briefcase className="size-3" aria-hidden="true" /> Office lunch
										</Badge>
									)}
								</CardTitle>
							</CardHeader>
							<CardContent className="space-y-3 px-4 text-sm">
								<ul className="space-y-1.5">
									{SLOTS.map((slot) => {
										const ms = meals.filter((m) => m.slot === slot);
										const hint = hints.find((h) => h.slot === slot);
										if (!ms.length && !hint) return slot === "snack" ? null : <li key={slot} className="text-muted-foreground">{LABEL[slot]}: –</li>;
										return ms.length ? (
											ms.map((m) => (
												<li key={m.id}>
													<span className="text-muted-foreground">{LABEL[slot]}: </span>
													{m.kind === "out" ? (
														<span>Eating out{m.note ? ` (${m.note})` : ""}</span>
													) : m.kind === "free" ? (
														<span className="text-muted-foreground">nothing planned</span>
													) : (
														<span>
															{m.recipe_title ?? "Leftovers"}
															{m.portions !== 1 && ` ×${m.portions}`}
														</span>
													)}
													{m.per_portion && <span className="text-xs text-muted-foreground"> · {Math.round(m.per_portion.kcal * m.portions)} kcal</span>}
													{m.kind === "out" && m.kcal_est != null && <span className="text-xs text-muted-foreground"> · ~{m.kcal_est} kcal</span>}
												</li>
											))
										) : (
											<li key={slot} className="flex items-center gap-1.5 text-muted-foreground">
												<CalendarX className="size-3.5" aria-hidden="true" />
												{LABEL[slot]}: {hint!.reason}
											</li>
										);
									})}
								</ul>
								{d.target && (
									<div className="space-y-1">
										<div className="flex justify-between text-xs text-muted-foreground">
											<span>
												{Math.round(kcal)} / {d.target.kcal} kcal{d.planned?.estimated ? " (est.)" : ""}
											</span>
											<span>
												{Math.round(d.planned?.protein_g ?? 0)} / {d.target.protein_g} g protein
											</span>
										</div>
										<Progress value={pct} aria-label={`${Math.round(kcal)} of ${d.target.kcal} kcal planned`} />
									</div>
								)}
								{warnings.length > 0 && (
									<ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-500">
										{warnings.map((w, i) => (
											<li key={i}>{w.message}</li>
										))}
									</ul>
								)}
							</CardContent>
						</Card>
					);
				})}
			</div>
		</div>
	);
}
