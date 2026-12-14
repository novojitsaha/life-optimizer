import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { ArrowUpRight, CalendarDays, CalendarCheck2, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import type { DayOverviewResponse } from "@life-optimizer/shared/life";
import { getToday } from "@/api";
import { segmentedIndicatorClass } from "@/components/life/ui";
import { Card, CardHeader, CardContent, CardTitle, CardAction } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, eventTime, longDate, nextEvent, shortDate, weekStart } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { href } from "@/router";

export function Schedule({ day, weekStartsOn }: { day: DayOverviewResponse; weekStartsOn?: "monday" | "sunday" }) {
	const [date, setDate] = useState(day.today);
	const start = weekStart(day.today, weekStartsOn);
	const calendar = href("/calendar", { date, view: "day" });
	return (
		<Card>
			<CardHeader className="items-center">
				<CardTitle className="flex items-center gap-2.5">
					<CalendarDays className="size-5 text-primary" aria-hidden /> Schedule
				</CardTitle>
				<CardAction>
					<a className="home-link" href={calendar}>Calendar <ArrowUpRight /></a>
				</CardAction>
			</CardHeader>
			<CardContent className="space-y-4">
				<SegmentedControl aria-label="Schedule date" value={date} onValueChange={(next) => next && setDate(String(next))} className="relative isolate grid grid-cols-7 gap-1 sm:gap-2">
					<SegmentedControlIndicator className={cn(segmentedIndicatorClass, "rounded-xl bg-primary shadow-none")} />
					{Array.from({ length: 7 }, (_, i) => {
						const d = addDays(start, i);
						return (
							<SegmentedControlItem
								key={d}
								value={d}
								aria-label={longDate(d)}
								aria-current={day.today === d ? "date" : undefined}
								className="flex flex-col items-center gap-1 rounded-xl py-2 text-muted-foreground transition-colors hover:not-data-checked:bg-muted data-checked:text-primary-foreground"
							>
								<span className="text-xs">{shortDate(d, { weekday: "short" })}</span>
								<span className={cn("text-base font-semibold tabular-nums", d === date ? "text-primary-foreground" : day.today === d ? "text-primary" : "text-foreground")}>{Number(d.slice(-2))}</span>
							</SegmentedControlItem>
						);
					})}
				</SegmentedControl>
				<div aria-live="polite" aria-atomic="true" className="border-t">
					<Agenda key={date} date={date} today={day} />
				</div>
			</CardContent>
		</Card>
	);
}

const colors = ["#289284", "#8483cb", "#e3994b", "#6093cd"];

function Agenda({ date, today }: { date: string; today: DayOverviewResponse }) {
	const [otherDay, setOtherDay] = useState<DayOverviewResponse | null>(null);
	const [error, setError] = useState(false);
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (date === today.today) {
			const timer = setInterval(() => setNow(Date.now()), 60_000);
			return () => clearInterval(timer);
		}
		let cancelled = false;
		getToday(date).then((d) => !cancelled && setOtherDay(d), () => !cancelled && setError(true));
		return () => { cancelled = true; };
	}, [date, today.today]);
	const day = date === today.today ? today : otherDay;
	const upcoming = date === today.today ? nextEvent(today.events, now) : null;
	if (error) return <p className="py-6 text-destructive">Couldn’t load the schedule for {longDate(date)}.</p>;
	if (!day) return <Skeleton className="mt-4 h-32" />;
	return (
		<>
			<span className="sr-only">{longDate(date)}, {day.events.length} {day.events.length === 1 ? "event" : "events"}</span>
			{day.events.length === 0 ? (
				<div className="flex flex-col items-center gap-2 pt-8 pb-5 text-muted-foreground">
					<CalendarCheck2 className="mb-1 size-7 text-primary" aria-hidden />
					<p>No events scheduled</p>
					<a className="home-link" href={href("/calendar", { date, view: "day" })}>Plan this day <ArrowUpRight /></a>
				</div>
			) : (
				<ol className="animate-fade divide-y divide-border/70">
					{day.events.map((e, i) => {
						const live = !e.all_day && Date.parse(e.start) <= now && Date.parse(e.end) > now;
							const past = date === today.today && !e.all_day && Date.parse(e.end) <= now;
						return (
							<li key={e.event_id + e.occurrence_date} className="flex min-h-15 items-center gap-3 py-3 sm:gap-5">
								<span className="w-21 shrink-0 text-[13px] text-muted-foreground tabular-nums">{eventTime(e, day.timezone)}</span>
								<span className="h-8 w-1 shrink-0 rounded-full" style={{ backgroundColor: e.color ?? colors[i % colors.length] }} />
								<div className="min-w-0 flex-1">
									<p className={cn("font-medium wrap-anywhere", past && "text-muted-foreground")}>{e.title}</p>
									{e.location && <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPin className="size-3 shrink-0" />{e.location}</p>}
								</div>
								{(live || upcoming === e) && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{live ? "Now" : "Next"}</span>}
							</li>
						);
					})}
				</ol>
			)}
		</>
	);
}
