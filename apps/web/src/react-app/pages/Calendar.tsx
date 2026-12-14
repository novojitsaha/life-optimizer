// The personal calendar: month, week and day views of your own events,
// repeating events and imported Google calendars, with a ring on each day
// that shows how many of that day's habits were done.
import { Calendar as MonthGrid, CalendarDay, CalendarGrid, CalendarHeading, CalendarWeekday, CalendarWeekdays, CalendarWeeks } from "@ui-sdk/react/calendar";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { CalendarCog, ChevronLeft, ChevronRight, Plus, Repeat } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { HabitDaySummary, Occurrence } from "@life-optimizer/shared/life";
import { getHabitDays, getLifeSettings, listEvents } from "@/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { CalendarSources } from "@/components/life/calendar-sources";
import { EventEditor } from "@/components/life/event-editor";
import { Button, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "@/components/life/ui";
import { addDays, addMonths, monthStart, shortDate, toWall, weekStart } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { href, navigate } from "@/router";

type View = "month" | "week" | "day";
const VIEWS: View[] = ["month", "week", "day"];

/** The local dates an occurrence covers: every day of an all-day span, the start day of a timed event. */
function daysOf(o: Occurrence, tz: string): string[] {
	if (!o.all_day) return [toWall(o.start, tz).slice(0, 10)];
	const out: string[] = [];
	for (let d = o.start; d < o.end && out.length < 62; d = addDays(d, 1)) out.push(d);
	return out;
}

const timeOf = (o: Occurrence, tz: string) => (o.all_day ? "All day" : `${toWall(o.start, tz).slice(11)}–${toWall(o.end, tz).slice(11)}`);
const keyOf = (o: Occurrence) => `${o.event_id}|${o.occurrence_date}`;

function HabitRing({ s, size = 18 }: { s: HabitDaySummary | undefined; size?: number }) {
	if (!s || !s.due) return null;
	const r = size / 2 - 2;
	const c = 2 * Math.PI * r;
	const f = s.done / s.due;
	return (
		<svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90" role="img" aria-label={`${s.done} of ${s.due} habits done`}>
			<circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={2.5} className="stroke-muted" />
			{f > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={2.5} strokeLinecap="round" strokeDasharray={`${c * f} ${c}`} className={f >= 1 ? "stroke-emerald-500" : "stroke-emerald-500/70"} />}
		</svg>
	);
}

function EventChip({ o, tz, onOpen, compact }: { o: Occurrence; tz: string; onOpen: (o: Occurrence) => void; compact?: boolean }) {
	return (
		<button
			type="button"
			onClick={(e) => {
				e.stopPropagation();
				onOpen(o);
			}}
			className={cn(
				"flex w-full min-w-0 items-center gap-1.5 rounded-md text-left text-xs outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
				compact ? "px-1 py-0.5" : "border px-2 py-1.5",
				o.all_day && "bg-primary/10",
			)}
			aria-label={`${o.title}, ${timeOf(o, tz)}`}
		>
			<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: o.color ?? (o.read_only ? "var(--chart-2)" : "var(--primary)") }} />
			{!o.all_day && <span className="shrink-0 text-muted-foreground tabular-nums">{toWall(o.start, tz).slice(11)}</span>}
			<span className="truncate font-medium">{o.title}</span>
			{o.recurring && !compact && <Repeat aria-hidden="true" className="size-3 shrink-0 text-muted-foreground" />}
		</button>
	);
}

export function Calendar({ params }: { params: URLSearchParams }) {
	const view: View = VIEWS.includes(params.get("view") as View) ? (params.get("view") as View) : "month";
	const [today, setToday] = useState<string | null>(null);
	const [weekStartsOn, setWeekStartsOn] = useState<"monday" | "sunday">("monday");
	const date = params.get("date") ?? today;
	const [tz, setTz] = useState("UTC");
	const [events, setEvents] = useState<Occurrence[] | null>(null);
	const [habitDays, setHabitDays] = useState<Map<string, HabitDaySummary>>(new Map());
	const [editing, setEditing] = useState<{ occurrence: Occurrence | null; date: string } | null>(null);
	const [sourcesOpen, setSourcesOpen] = useState(false);

	useEffect(() => {
		getLifeSettings().then((s) => {
			setToday(s.today);
			setTz(s.timezone);
			setWeekStartsOn(s.week_start);
		}, (e: Error) => toast.error(e.message));
	}, []);

	const range = useMemo(() => {
		if (!date) return null;
		if (view === "day") return { from: date, to: date };
		if (view === "week") {
			const from = weekStart(date, weekStartsOn);
			return { from, to: addDays(from, 6) };
		}
		const from = weekStart(monthStart(date), weekStartsOn);
		return { from, to: addDays(from, 41) };
	}, [date, view, weekStartsOn]);

	const load = useCallback(() => {
		if (!range) return;
		listEvents(range.from, range.to).then((r) => {
			setTz(r.timezone);
			setEvents(r.occurrences);
		}, (e: Error) => toast.error(e.message));
		getHabitDays(range.from, range.to).then((d) => setHabitDays(new Map(d.map((x) => [x.date, x]))), () => setHabitDays(new Map()));
	}, [range]);
	useEffect(load, [load]);

	const byDay = useMemo(() => {
		const m = new Map<string, Occurrence[]>();
		for (const o of events ?? []) for (const d of daysOf(o, tz)) m.set(d, [...(m.get(d) ?? []), o]);
		return m;
	}, [events, tz]);

	const go = (next: { date?: string | null; view?: View }) => navigate("/calendar", { view: next.view ?? view, date: next.date === undefined ? date : next.date }, true);
	const step = (n: number) => date && go({ date: view === "month" ? addMonths(date, n) : addDays(date, view === "week" ? 7 * n : n) });
	const open = (o: Occurrence) => setEditing({ occurrence: o, date: o.occurrence_date });
	const add = (d: string) => setEditing({ occurrence: null, date: d });

	const title = !date
		? "Calendar"
		: view === "month"
			? new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })
			: view === "week" && range
				? `${shortDate(range.from, { day: "numeric", month: "short" })} – ${shortDate(range.to, { day: "numeric", month: "short", year: "numeric" })}`
				: shortDate(date, { weekday: "long", day: "numeric", month: "long" });

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title={title} description="Your plans, repeating events and imported Google calendars. The ring on each day shows the habits done." className="animate-none">
				<SegmentedControl aria-label="Calendar view" value={view} onValueChange={(v) => v && go({ view: v as View })} className={segmentedClass}>
					<SegmentedControlIndicator className={segmentedIndicatorClass} />
					{VIEWS.map((v) => (
						<SegmentedControlItem key={v} value={v} className={cn(segmentedItemClass, "capitalize")}>
							{v}
						</SegmentedControlItem>
					))}
				</SegmentedControl>
				<div className="flex items-center gap-1" role="group" aria-label={`Change ${view}`}>
					<Button variant="outline" size="icon" aria-label={`Previous ${view}`} disabled={!date} onClick={() => step(-1)}>
						<ChevronLeft />
					</Button>
					<Button variant="outline" disabled={!today || date === today} onClick={() => go({ date: null })}>
						Today
					</Button>
					<Button variant="outline" size="icon" aria-label={`Next ${view}`} disabled={!date} onClick={() => step(1)}>
						<ChevronRight />
					</Button>
				</div>
				<Button variant="outline" size="icon" aria-label="Imported calendars" onClick={() => setSourcesOpen(true)}>
					<CalendarCog />
				</Button>
				<Button disabled={!date} onClick={() => date && add(date)}>
					<Plus /> New event
				</Button>
			</PageHeader>

			{!date || !events || !range ? (
				<Skeleton className="h-[32rem]" />
			) : view === "month" ? (
				<div className="grid items-start gap-4 md:gap-5 xl:grid-cols-[1fr_20rem]">
					<Card className="py-3">
						<CardContent className="px-2 md:px-3">
							<MonthGrid
								value={date}
								onValueChange={(v) => typeof v === "string" && go({ date: v })}
								month={date.slice(0, 7)}
								onMonthChange={(m) => go({ date: `${m}-01` })}
								today={today ?? undefined}
								weekStartsOn={weekStartsOn === "sunday" ? 0 : 1}
								fixedWeeks
								aria-label="Month"
							>
								<CalendarHeading className="sr-only" />
								<CalendarGrid className="w-full table-fixed border-collapse">
									<CalendarWeekdays>{(i) => <CalendarWeekday index={i} className="pb-2 text-xs font-medium text-muted-foreground" />}</CalendarWeekdays>
									<CalendarWeeks>
										{(cell) => (
											<CalendarDay
												value={cell.date}
												className="group cursor-pointer p-0.5 align-top outline-none data-outside:opacity-45"
											>
												{(state) => {
													const list = byDay.get(state.date) ?? [];
													return (
														<span className="flex h-16 w-full flex-col items-stretch gap-0.5 overflow-hidden rounded-lg border border-transparent p-1 text-left transition-colors group-hover:bg-muted/60 group-focus-visible:ring-3 group-focus-visible:ring-ring/50 group-data-selected:border-primary/50 group-data-selected:bg-primary/5 md:h-24">
															<span className="flex items-center justify-between">
																<span className="flex size-6 items-center justify-center rounded-full text-xs tabular-nums group-data-today:bg-primary group-data-today:font-semibold group-data-today:text-primary-foreground">{state.label}</span>
																<HabitRing s={habitDays.get(state.date)} size={16} />
															</span>
															<span className="hidden min-w-0 flex-col gap-0.5 md:flex">
																{list.slice(0, 2).map((o) => (
																	<span key={keyOf(o)} className={cn("flex min-w-0 items-center gap-1 rounded px-1 text-[11px] leading-4", o.all_day ? "bg-primary/10" : "")}>
																		<span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" style={{ background: o.color ?? (o.read_only ? "var(--chart-2)" : "var(--primary)") }} />
																		<span className="truncate">{o.title}</span>
																	</span>
																))}
																{list.length > 2 && <span className="px-1 text-[11px] text-muted-foreground">+{list.length - 2} more</span>}
															</span>
															{list.length > 0 && (
																<span className="mt-auto flex gap-0.5 md:hidden" aria-hidden="true">
																	{list.slice(0, 3).map((o) => (
																		<span key={keyOf(o)} className="size-1.5 rounded-full bg-primary" />
																	))}
																</span>
															)}
															{list.length > 0 && <span className="sr-only">, {list.length === 1 ? "1 event" : `${list.length} events`}</span>}
														</span>
													);
												}}
											</CalendarDay>
										)}
									</CalendarWeeks>
								</CalendarGrid>
							</MonthGrid>
						</CardContent>
					</Card>
					<DayAgenda date={date} today={today} tz={tz} list={byDay.get(date) ?? []} habits={habitDays.get(date)} onOpen={open} onAdd={add} />
				</div>
			) : view === "week" ? (
				<div className="grid gap-2 md:grid-cols-7">
					{Array.from({ length: 7 }, (_, i) => addDays(range.from, i)).map((d) => (
						<Card key={d} className={cn("gap-2 py-3", d === today && "border-primary/50")}>
							<CardHeader className="px-3">
								<CardTitle className="flex items-center justify-between gap-2 text-sm">
									<a href={href("/calendar", { view: "day", date: d })} className={cn("underline-offset-4 hover:underline", d === today && "text-primary")}>
										{shortDate(d)}
									</a>
									<HabitRing s={habitDays.get(d)} />
								</CardTitle>
							</CardHeader>
							<CardContent className="grid gap-1 px-2">
								{(byDay.get(d) ?? []).map((o) => (
									<EventChip key={keyOf(o)} o={o} tz={tz} onOpen={open} compact />
								))}
								<Button variant="ghost" size="sm" className="justify-start text-muted-foreground" aria-label={`Add event on ${shortDate(d)}`} onClick={() => add(d)}>
									<Plus /> Add
								</Button>
							</CardContent>
						</Card>
					))}
				</div>
			) : (
				<div className="max-w-2xl">
					<DayAgenda date={date} today={today} tz={tz} list={byDay.get(date) ?? []} habits={habitDays.get(date)} onOpen={open} onAdd={add} wide />
				</div>
			)}

			<EventEditor open={!!editing} onOpenChange={(o) => !o && setEditing(null)} occurrence={editing?.occurrence ?? null} defaultDate={editing?.date ?? date ?? ""} tz={tz} onSaved={load} />
			<CalendarSources open={sourcesOpen} onOpenChange={setSourcesOpen} onChanged={load} />
		</div>
	);
}

function DayAgenda({
	date,
	today,
	tz,
	list,
	habits,
	onOpen,
	onAdd,
	wide,
}: {
	date: string;
	today: string | null;
	tz: string;
	list: Occurrence[];
	habits: HabitDaySummary | undefined;
	onOpen: (o: Occurrence) => void;
	onAdd: (d: string) => void;
	wide?: boolean;
}) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{date === today ? "Today" : shortDate(date, { weekday: "long", day: "numeric", month: "long" })}</CardTitle>
				<CardDescription className="flex items-center gap-2">
					<HabitRing s={habits} size={14} />
					<a className="underline-offset-4 hover:underline" href={href("/today", { date: date === today ? null : date })}>
						{habits?.due ? `${habits.done} of ${habits.due} habits done` : "Habits for this day"}
					</a>
				</CardDescription>
			</CardHeader>
			<CardContent className="grid gap-1.5">
				{list.length === 0 ? (
					<p className="text-sm text-muted-foreground">Nothing planned. Add an event, or ask the chat to plan your day.</p>
				) : wide ? (
					<ul className="grid gap-2">
						{list.map((o) => (
							<li key={keyOf(o)}>
								<button type="button" onClick={() => onOpen(o)} className="flex w-full gap-3 rounded-lg border p-3 text-left outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50">
									<span className="w-24 shrink-0 text-sm text-muted-foreground tabular-nums">{timeOf(o, tz)}</span>
									<span className="min-w-0 flex-1">
										<span className="flex items-center gap-1.5 font-medium">
											{o.title}
											{o.recurring && <Repeat aria-label="Repeats" className="size-3.5 text-muted-foreground" />}
										</span>
										{o.location && <span className="block truncate text-xs text-muted-foreground">{o.location}</span>}
										{o.read_only && <span className="block text-xs text-muted-foreground">Google Calendar</span>}
									</span>
								</button>
							</li>
						))}
					</ul>
				) : (
					list.map((o) => <EventChip key={keyOf(o)} o={o} tz={tz} onOpen={onOpen} />)
				)}
				<Button variant="outline" size="sm" className="mt-1 justify-self-start" onClick={() => onAdd(date)}>
					<Plus /> Add event
				</Button>
			</CardContent>
		</Card>
	);
}
