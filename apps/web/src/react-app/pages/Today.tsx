// One day at a glance: tick today's habits, see the day's events and the
// goals that need attention, and log the day's meals. Defaults to today; ?date= shows another day.
import { CalendarDays, ChevronLeft, ChevronRight, Flame, Plus, Sparkles, Target } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { DayOverviewResponse, HabitWithStats, Occurrence } from "@life-optimizer/shared/life";
import { createHabit, getToday } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { HabitCheck, StreakBadge, type HabitChange } from "@/components/life/habit-check";
import { HabitForm } from "@/components/life/habit-form";
import { MealsToday } from "@/components/meals/meals-today";
import { Button } from "@/components/life/ui";
import { toWall } from "@/lib/dates";
import { optimistic, saveHabitChange } from "@/lib/habits";
import { href, navigate } from "@/router";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function eventTime(o: Occurrence, tz: string): string {
	if (o.all_day) return "All day";
	return `${toWall(o.start, tz).slice(11)}–${toWall(o.end, tz).slice(11)}`;
}

const STARTERS = [
	{ name: "Read 20 minutes", kind: "build" as const, area: "learning" as const },
	{ name: "Move 30 minutes", kind: "build" as const, area: "fitness" as const },
	{ name: "No phone in bed", kind: "avoid" as const, area: "sleep" as const },
];

export function Today({ params }: { params: URLSearchParams }) {
	const date = params.get("date") ?? undefined;
	const [day, setDay] = useState<DayOverviewResponse | null>(null);
	const [adding, setAdding] = useState(false);
	const load = useCallback(() => {
		getToday(date).then(setDay, (e: Error) => toast.error(e.message));
	}, [date]);
	useEffect(load, [load]);

	const change = async (h: HabitWithStats, c: HabitChange) => {
		if (!day) return;
		setDay({ ...day, habits: day.habits.map((x) => (x.id === h.id ? optimistic(x, c) : x)) });
		await saveHabitChange(h, day.date, c);
		load();
	};

	const go = (d: string | null) => navigate("/today", { date: d }, true);
	const due = day?.habits.filter((h) => h.stats.due_today) ?? [];
	const other = day?.habits.filter((h) => !h.stats.due_today) ?? [];
	const doneCount = due.filter((h) => h.stats.today === "done").length;

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader
				title={day ? (day.is_today ? "Today" : longDate(day.date)) : "Today"}
				description={day ? (day.is_today ? longDate(day.date) : day.date > day.today ? "Upcoming" : "Past day") : undefined}
				className="animate-none"
			>
				<div className="flex items-center gap-1" role="group" aria-label="Change day">
					<Button variant="outline" size="icon" aria-label="Previous day" disabled={!day} onClick={() => day && go(addDays(day.date, -1))}>
						<ChevronLeft />
					</Button>
					<Button variant="outline" disabled={!day || day.is_today} onClick={() => go(null)}>
						Today
					</Button>
					<Button variant="outline" size="icon" aria-label="Next day" disabled={!day} onClick={() => day && go(addDays(day.date, 1))}>
						<ChevronRight />
					</Button>
				</div>
			</PageHeader>

			{!day ? (
				<div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
					<Skeleton className="h-80" />
					<Skeleton className="h-80" />
				</div>
			) : (
				<div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
					<Card>
						<CardHeader>
							<CardTitle className="flex items-center gap-2">
								<Flame className="size-4 text-orange-500" aria-hidden="true" /> Habits
							</CardTitle>
							<CardDescription>{due.length ? `${doneCount} of ${due.length} done${day.is_today ? " so far" : ""}` : "Nothing due this day"}</CardDescription>
						</CardHeader>
						<CardContent>
							{day.habits.length === 0 ? (
								<EmptyState icon={Sparkles} title="No habits yet" description="Start with one small habit. You tick it off each day and build a streak.">
									<div className="flex flex-wrap justify-center gap-2">
										{STARTERS.map((s) => (
											<Button
												key={s.name}
												variant="outline"
												size="sm"
												onClick={() =>
													createHabit(s).then(() => {
														toast.success(`Added "${s.name}"`);
														load();
													}, (e: Error) => toast.error(e.message))
												}
											>
												<Plus /> {s.name}
											</Button>
										))}
										<Button size="sm" onClick={() => setAdding(true)}>
											<Plus /> Your own
										</Button>
									</div>
								</EmptyState>
							) : (
								<ul className="divide-y">
									{[...due, ...other].map((h) => (
										<li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
											<div className="min-w-0 flex-1">
												<p className="flex items-center gap-2 truncate font-medium">
													{h.name}
													{h.kind === "avoid" && (
														<Badge variant="outline" className="font-normal">
															avoid
														</Badge>
													)}
												</p>
												<div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
													<StreakBadge habit={h} />
													{h.schedule === "per_week" && (
														<span>
															{h.stats.week_done}/{h.per_week} this week
														</span>
													)}
													{h.target_count > 1 && (
														<span>
															{h.stats.today_count}/{h.target_count} {h.unit ?? ""}
														</span>
													)}
													{!h.stats.due_today && <span>not due this day</span>}
												</div>
											</div>
											<HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(c) => void change(h, c)} disabled={day.date > day.today} />
										</li>
									))}
								</ul>
							)}
						</CardContent>
					</Card>

					<div className="grid gap-4 md:gap-5">
						<MealsToday date={day.date} future={day.date > day.today} />
						<Card>
							<CardHeader>
								<CardTitle className="flex items-center gap-2">
									<CalendarDays className="size-4 text-primary" aria-hidden="true" /> {day.is_today ? "Today's plan" : "Plan"}
								</CardTitle>
								<CardDescription>
									<a className="underline-offset-4 hover:underline" href={href("/calendar", { date: day.date, view: "day" })}>
										Open in calendar
									</a>
								</CardDescription>
							</CardHeader>
							<CardContent>
								{day.events.length === 0 ? (
									<p className="text-sm text-muted-foreground">Nothing on the calendar. Ask the chat to plan something.</p>
								) : (
									<ul className="space-y-2">
										{day.events.map((e) => (
											<li key={`${e.event_id}|${e.occurrence_date}`} className="flex gap-3 text-sm">
												<span className="w-24 shrink-0 text-muted-foreground tabular-nums">{eventTime(e, day.timezone)}</span>
												<span className="min-w-0">
													<span className="font-medium">{e.title}</span>
													{e.location && <span className="block truncate text-xs text-muted-foreground">{e.location}</span>}
												</span>
											</li>
										))}
									</ul>
								)}
							</CardContent>
						</Card>

						<Card>
							<CardHeader>
								<CardTitle className="flex items-center gap-2">
									<Target className="size-4 text-primary" aria-hidden="true" /> Goals to watch
								</CardTitle>
								<CardDescription>Behind pace, or due within two weeks</CardDescription>
							</CardHeader>
							<CardContent>
								{day.goals.length === 0 ? (
									<p className="text-sm text-muted-foreground">All goals on track.</p>
								) : (
									<ul className="space-y-2.5">
										{day.goals.map((g) => (
											<li key={g.id} className="text-sm">
												<div className="flex items-center justify-between gap-2">
													<a className="truncate font-medium underline-offset-4 hover:underline" href={href("/goals", { goal: g.id })}>
														{g.title}
													</a>
													<PaceBadge pace={g.progress.pace} />
												</div>
												<p className="text-xs text-muted-foreground">
													{g.progress.current !== null && g.target_value !== null ? `${Math.round(g.progress.current * 10) / 10} of ${g.target_value}${g.unit ? (g.unit === "%" ? "%" : ` ${g.unit}`) : ""}` : "No progress logged"}
													{g.progress.days_left !== null && ` · ${g.progress.days_left} days left`}
												</p>
											</li>
										))}
									</ul>
								)}
							</CardContent>
						</Card>
					</div>
				</div>
			)}
			<HabitForm open={adding} onOpenChange={setAdding} habit={null} onSaved={load} />
		</div>
	);
}

const PACE_LABEL = { ahead: "Ahead", on_track: "On track", behind: "Behind", achieved: "Achieved" } as const;

export function PaceBadge({ pace }: { pace: keyof typeof PACE_LABEL | null }) {
	if (!pace) return null;
	const cls = pace === "behind" ? "border-destructive/40 text-destructive" : pace === "achieved" || pace === "ahead" ? "border-emerald-600/40 text-emerald-700 dark:text-emerald-300" : "";
	return (
		<Badge variant="outline" className={cls}>
			{PACE_LABEL[pace]}
		</Badge>
	);
}
