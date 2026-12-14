import type { HabitDaySummary, HabitWithStats } from "@life-optimizer/shared/life";
import { Card, CardContent } from "@/components/ui/card";
import { addDays, longDate, shortDate } from "@/lib/dates";
import { completion } from "@/lib/habits";
import { cn } from "@/lib/utils";

export function HabitWeek({ habits, today }: { habits: HabitWithStats[]; today: string }) {
	const days = Array.from({ length: 7 }, (_, i) => {
		const date = addDays(today, i - 6);
		const states = habits.map(({ stats }) => date === today ? stats.today : stats.last_7.find((d) => d.date === date)?.state);
		const due = states.filter((s) => s && s !== "not_due" && s !== "skipped").length;
		return { date, due, done: states.filter((s) => s === "done").length };
	});
	const total = completion(days);
	return (
		<Card>
			<CardContent className="grid items-center gap-5 sm:grid-cols-[auto_1fr] sm:gap-10">
				<div>
					<h2 className="font-medium">Last 7 days</h2>
					<p className="mt-1 flex flex-wrap items-baseline gap-2 sm:block" aria-live="polite" aria-atomic="true">
						<span className="text-3xl font-semibold tracking-tight tabular-nums">{total.rate}</span>
						<span className="block text-[13px] text-muted-foreground">{total.due ? `${total.done} of ${total.due} check-ins completed` : "No habits due"}</span>
					</p>
				</div>
				<ol className="grid grid-cols-7 gap-1.5 text-center text-xs sm:gap-3" aria-label="Daily habit completion">
					{days.map(({ date, done, due }) => (
						<li key={date} aria-current={date === today ? "date" : undefined}>
							<span className="sr-only">{longDate(date)}, {due ? `${done} of ${due} completed` : "nothing due"}</span>
							<div aria-hidden className="space-y-1.5">
								<div className="tabular-nums">{due ? done + "/" + due : "—"}</div>
								<div className={cn("relative mx-auto flex h-14 max-w-20 items-end overflow-hidden rounded-md", due ? "bg-primary/10" : "border border-dashed")}>
									{due > 0 && <>
										<div className={cn("w-full transition-[height] duration-500", date === today ? "bg-primary" : "bg-primary/65")} style={{ height: (100 * done / due) + "%" }} />
										{due <= 12 && <div className="absolute inset-0 grid divide-y-2 divide-card">
											{Array.from({ length: due }, (_, i) => <span key={i} />)}
										</div>}
									</>}
								</div>
								<div className={date === today ? "font-semibold text-primary" : "text-muted-foreground"}>{date === today ? "Today" : shortDate(date, { weekday: "short" })}</div>
							</div>
						</li>
					))}
				</ol>
			</CardContent>
		</Card>
	);
}

/** Four calendar weeks with a total for each row. Only elapsed days are scored. */
export function HabitCalendar({ days, from, today }: { days: HabitDaySummary[]; from: string; today: string }) {
	const byDate = new Map(days.map((d) => [d.date, d]));
	const columns = "grid grid-cols-[repeat(7,minmax(0,1fr))_2.5rem] items-center gap-1.5 text-center text-[11px] tabular-nums";
	return (
		<div className="space-y-1.5">
			<div className={cn(columns, "text-muted-foreground")} aria-hidden>
				{Array.from({ length: 7 }, (_, i) => <span key={i}>{shortDate(addDays(from, i), { weekday: "narrow" })}</span>)}
				<span>Week</span>
			</div>
			{Array.from({ length: 4 }, (_, i) => {
				const start = addDays(from, i * 7);
				const end = addDays(start, 7);
				const week = completion(days.filter((d) => d.date >= start && d.date < end && d.date <= today));
				return (
					<div key={start} className={columns}>
						{Array.from({ length: 7 }, (_, j) => {
							const date = addDays(start, j);
							const d = byDate.get(date);
							if (date > today) return <span key={date} className="h-8 rounded-md border border-dashed" />;
							const label = longDate(date) + (d?.due ? `, ${d.done} of ${d.due} completed` : ", nothing due");
							const ratio = d?.due ? d.done / d.due : null;
							// Keep a high-contrast label across light and dark accent palettes.
							const strong = ratio !== null && ratio >= 0.6;
							return (
								<span key={date} title={label} className={cn("grid h-8 place-items-center rounded-md bg-muted font-medium",
									date === today && "ring-2 ring-ring ring-offset-1 ring-offset-card", strong && "text-primary-foreground")}
									style={ratio === null ? undefined : { backgroundColor: `color-mix(in oklab, var(--primary) ${strong ? 85 + ratio * 15 : 12 + ratio * 40}%, var(--card))` }}>
									<span className="sr-only">{label}</span>
									<span aria-hidden>{d?.due ? d.done + "/" + d.due : "–"}</span>
								</span>
							);
						})}
						<span className="font-semibold"><span className="sr-only">Week of {shortDate(start)}, </span>{week.rate}</span>
					</div>
				);
			})}
		</div>
	);
}
