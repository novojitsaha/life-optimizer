import type { BudgetOverview } from "@life-optimizer/shared/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { money, monthLabel } from "@/format";
import { cn } from "@/lib/utils";
import { href } from "@/router";

export function BudgetHistory({ overview, selected }: { overview: BudgetOverview; selected: string }) {
	const { months, currency } = overview;
	const max = Math.max(1, ...months.map(({ total }) => Math.max(total.spent, total.budget ?? 0)));
	const width = (value: number) => Math.max(0, value / max * 100) + "%";
	return (
		<Card className="gap-3 lg:col-span-2">
			<CardHeader>
				<CardTitle>Month by month</CardTitle>
				<CardDescription className="flex flex-wrap items-center gap-x-4">
					<span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-primary" />Spent</span>
					{months.some((m) => m.total.budget !== null) && <>
						<span className="inline-flex items-center gap-1.5"><span className="h-3 w-0.5 bg-foreground" />Budget</span>
						<span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm bg-[var(--negative)]" />Over budget</span>
					</>}
				</CardDescription>
			</CardHeader>
			<CardContent className="@container">
				{!months.length && <p className="py-6 text-muted-foreground">Monthly spending will appear here after you <a className="text-primary underline" href={href("/statements")}>upload a statement</a>.</p>}
				<ul className="space-y-1">
					{months.map(({ month, total, categories }) => {
						const { spent, budget, over } = total;
						const count = categories.filter((c) => c.over).length;
						return (
							<li key={month}>
								<a href={href("/budgets", { month })} aria-current={selected === month ? "true" : undefined}
									className="-mx-2 grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 rounded-lg p-2 transition-colors hover:bg-muted aria-current:bg-primary/7 @min-[480px]:grid-cols-[9rem_1fr_auto]">
									<span className="flex flex-col">
										<span className="font-medium">{monthLabel(month)}</span>
										<span className="text-xs text-muted-foreground">{!categories.length ? "No category budgets" : count ? count + " of " + categories.length + " categories over" : "Categories on track"}</span>
									</span>
									<span aria-hidden className="relative col-span-full row-start-2 h-2 rounded-full bg-muted @min-[480px]:col-span-1 @min-[480px]:row-auto">
										<span className="animate-grow-x flex h-full overflow-hidden rounded-full">
											<span className="bg-primary" style={{ width: width(Math.min(spent, budget ?? spent)) }} />
											{budget !== null && spent > budget && <span className="bg-[var(--negative)]" style={{ width: width(spent - budget) }} />}
										</span>
										{budget !== null && <span className="absolute -top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style={{ left: width(budget) }} />}
									</span>
									<span className="flex flex-col text-right tabular-nums @min-[480px]:min-w-28">
										<span className="font-medium"><span className="sr-only">Spent </span>{money(spent, currency)}</span>
										{budget !== null && <span className={cn("text-xs", over ? "text-negative" : "text-primary")}>
											<span className="sr-only">Budget {money(budget, currency)}, </span>
											{money(Math.abs(budget - spent), currency)} {over ? "over" : "left"}
										</span>}
									</span>
								</a>
							</li>
						);
					})}
				</ul>
			</CardContent>
		</Card>
	);
}
