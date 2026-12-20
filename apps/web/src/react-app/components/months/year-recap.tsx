// The year in review: how many monthly goals got done, month by month, by
// area, the highlights you wrote, and what slipped.
import { Meter, MeterIndicator, MeterLabel, MeterTrack, MeterValue } from "@ui-sdk/react/meter";
import { CalendarCheck2, CircleCheckBig, Crown, Sparkles, Trophy } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import type { YearRecap } from "@life-optimizer/shared/months";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { StatCard } from "@/components/stat-card";
import { AreaIcon } from "@/components/life/area-icon";
import { EmptyState } from "@/components/empty-state";
import { useChartMotion } from "@/components/motion";
import { monthName } from "@/format";

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

const chartConfig = {
	done: { label: "Done", color: "var(--chart-1)" },
	open: { label: "Not done", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

export function YearRecapView({ recap, onPickMonth }: { recap: YearRecap; onPickMonth: (month: string) => void }) {
	const motion = useChartMotion();
	if (recap.total === 0)
		return <EmptyState icon={Trophy} title={`No monthly goals in ${recap.year}`} description="Set a few goals for a month and your recap fills in as you tick them off." />;

	const data = recap.months.map((m) => ({ month: m.month, done: m.done, open: m.total - m.done }));
	const completedByMonth = recap.months.filter((m) => m.done > 0).map((m) => ({ month: m.month, goals: recap.completed.filter((g) => g.month === m.month) }));

	return (
		<div className="grid gap-4 md:gap-5">
			<div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
				<StatCard index={0} label="Goals completed" value={recap.done} format={(n) => `${Math.round(n)} of ${recap.total}`} icon={CircleCheckBig} tone="positive" />
				<StatCard index={1} label="Completion rate" value={(recap.rate ?? 0) * 100} format={(n) => `${Math.round(n)}%`} icon={Trophy} />
				<StatCard
					index={2}
					label="Perfect months"
					value={recap.perfect_months.length}
					format={(n) => String(Math.round(n))}
					icon={Crown}
					tone="warning"
					note={recap.longest_perfect_run > 1 ? `Longest run: ${recap.longest_perfect_run} months in a row` : `${recap.active_months} months with goals`}
				/>
				<StatCard
					index={3}
					label="Best month"
					value={recap.best_month ? Math.round((recap.best_month.rate ?? 0) * 100) : 0}
					format={(n) => (recap.best_month ? `${monthName(recap.best_month.month)}` : "–") + (recap.best_month ? ` · ${Math.round(n)}%` : "")}
					icon={CalendarCheck2}
					tone="neutral"
					note={recap.best_month ? `${recap.best_month.done} of ${recap.best_month.total} done` : undefined}
				/>
			</div>

			<div className="grid gap-4 md:gap-5 lg:grid-cols-5 lg:items-start">
				<Card className="lg:col-span-3">
					<CardHeader>
						<CardTitle>Month by month</CardTitle>
						<CardDescription>Goals done and not done each month. Click a bar to open that month.</CardDescription>
					</CardHeader>
					<CardContent>
						<ChartContainer config={chartConfig} className="aspect-auto h-[220px] w-full">
							<BarChart accessibilityLayer data={data} onClick={(e) => e?.activeLabel && onPickMonth(String(e.activeLabel))}>
								<CartesianGrid vertical={false} />
								<XAxis dataKey="month" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={(m: string) => monthName(m, "short")} />
								<YAxis allowDecimals={false} tickLine={false} axisLine={false} width={24} />
								<ChartTooltip cursor={false} content={<ChartTooltipContent labelFormatter={(m) => monthName(String(m))} />} />
								<ChartLegend content={<ChartLegendContent />} />
								<Bar dataKey="done" stackId="a" fill="var(--color-done)" radius={[0, 0, 4, 4]} className="cursor-pointer" {...motion} />
								<Bar dataKey="open" stackId="a" fill="var(--color-open)" fillOpacity={0.25} radius={[4, 4, 0, 0]} className="cursor-pointer" {...motion} />
							</BarChart>
						</ChartContainer>
					</CardContent>
				</Card>

				<Card className="lg:col-span-2">
					<CardHeader>
						<CardTitle>By area</CardTitle>
						<CardDescription>Where your goals were, and how many you finished.</CardDescription>
					</CardHeader>
					<CardContent className="grid gap-3">
						{recap.areas.map((a) => (
							<Meter key={a.area} value={a.done} max={a.total} className="flex items-center gap-3" format={(v: number) => `${v} of ${a.total} done`}>
								<AreaIcon area={a.area} />
								<div className="grid min-w-0 flex-1 gap-1.5">
									<div className="flex items-baseline justify-between gap-2 text-sm">
										<MeterLabel className="font-medium">{cap(a.area)}</MeterLabel>
										<MeterValue className="text-xs text-muted-foreground tabular-nums" />
									</div>
									<MeterTrack className="h-2 overflow-hidden rounded-full bg-muted">
										<MeterIndicator className="h-full rounded-full bg-primary transition-all" />
									</MeterTrack>
								</div>
							</Meter>
						))}
					</CardContent>
				</Card>
			</div>

			{recap.highlights.length > 0 && (
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<Sparkles className="size-4 text-amber-500" aria-hidden /> Highlights
						</CardTitle>
						<CardDescription>What stood out, in your words.</CardDescription>
					</CardHeader>
					<CardContent>
						<ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
							{recap.highlights.map((h) => (
								<li key={h.month} className="rounded-lg border bg-muted/30 p-3">
									<p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{monthName(h.month)}</p>
									<p className="mt-1 text-sm whitespace-pre-line">{h.text}</p>
								</li>
							))}
						</ol>
					</CardContent>
				</Card>
			)}

			<div className="grid gap-4 md:gap-5 lg:grid-cols-2 lg:items-start">
				<Card>
					<CardHeader>
						<CardTitle>Completed</CardTitle>
						<CardDescription>
							{recap.done} goal{recap.done === 1 ? "" : "s"} ticked off in {recap.year}.
						</CardDescription>
					</CardHeader>
					<CardContent className="gap-4 sm:columns-2">
						{completedByMonth.length === 0 && <p className="text-sm text-muted-foreground">Nothing ticked off yet.</p>}
						{completedByMonth.map(({ month, goals }) => (
							<div key={month} className="mb-4 break-inside-avoid">
								<p className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{monthName(month)}</p>
								<ul className="grid gap-1 text-sm">
									{goals.map((g) => (
										<li key={g.id} className="flex items-center gap-2">
											<CircleCheckBig className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
											<span className="min-w-0 flex-1">{g.title}</span>
										</li>
									))}
								</ul>
							</div>
						))}
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle>Didn't happen</CardTitle>
						<CardDescription>Open goals from months that have ended. Worth another try next year?</CardDescription>
					</CardHeader>
					<CardContent>
						{recap.missed.length === 0 ? (
							<p className="text-sm text-muted-foreground">Nothing left open. Every goal from a finished month got done.</p>
						) : (
							<ul className="grid gap-1 text-sm">
								{recap.missed.map((g) => (
									<li key={g.id} className="flex items-center gap-2">
										<span className="w-10 shrink-0 text-xs text-muted-foreground">{monthName(g.month, "short")}</span>
										<span className="min-w-0 flex-1 text-muted-foreground">{g.title}</span>
									</li>
								))}
							</ul>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
