// Weekly goals: a few things to get done each week. A goal can be a step
// towards one of the month's goals, and what's left open can move to the next week.
// URL: #/weeks?week=2026-12-21 (the Monday inside the week; default this week)
import { ArrowRight, CalendarRange, ChevronLeft, ChevronRight, CircleCheck, Circle, CornerDownRight, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Area } from "@life-optimizer/shared/life";
import { addWeeks, isoWeek, monthsOfWeek, type WeekGoal, type WeeksResponse } from "@life-optimizer/shared/weeks";
import { carryOverWeek, createWeekGoal, deleteWeekGoal, listWeeks, updateWeekGoal } from "@/api";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { GoalChecklist } from "@/components/goals/goal-checklist";
import { Button, SelectField } from "@/components/life/ui";
import { monthName } from "@/format";
import { relativeWeek, weekFirstDay, weekLabel } from "@/lib/weeks";
import { cn } from "@/lib/utils";
import { href, navigate } from "@/router";

const NO_LINK = "none";

export function Weeks({ params }: { params: URLSearchParams }) {
	const raw = params.get("week");
	const asked = raw && isoWeek.safeParse(raw).success ? raw : null;
	const [data, setData] = useState<WeeksResponse | null>(null);
	const [error, setError] = useState<string | null>(null);
	// The monthly goal picked in the add form; it only applies to the week it was picked in.
	const [link, setLink] = useState<{ week: string; id: string } | null>(null);
	const [moving, setMoving] = useState(false);

	// Only the newest request may set the data, so quick clicks through weeks can't land out of order.
	const latest = useRef(0);
	const load = useCallback(() => {
		const n = ++latest.current;
		return listWeeks(asked).then(
			(d) => {
				if (n !== latest.current) return;
				setData(d);
				setError(null);
			},
			(e: Error) => {
				if (n === latest.current) setError(e.message);
			},
		);
	}, [asked]);
	useEffect(() => {
		void load();
	}, [load]);

	const selected = asked ?? data?.current ?? null;

	const go = (week: string) => navigate("/weeks", { week: week === data?.current ? null : week }, true);

	const patchGoal = (id: string, change: (g: WeekGoal) => WeekGoal | null) =>
		setData((d) => d && { ...d, weeks: d.weeks.map((w) => ({ ...w, goals: w.goals.flatMap((g) => (g.id === id ? (change(g) ?? []) : [g])) })) });
	const fail = (e: Error) => {
		toast.error(e.message);
		void load();
	};

	const header = (
		<PageHeader title="Weekly goals" description="Pick a few things to finish each week and tick them off. Any of them can be a step towards a monthly goal." className="animate-none">
			{data && selected && (
				<>
					{selected !== data.current && (
						<Button variant="outline" onClick={() => go(data.current)}>
							<Undo2 /> This week
						</Button>
					)}
					<div className="flex items-center gap-1 rounded-xl border bg-card p-1" role="group" aria-label="Week">
						<Button variant="ghost" size="icon-sm" aria-label="Previous week" onClick={() => go(addWeeks(selected, -1))}>
							<ChevronLeft />
						</Button>
						<span className="min-w-28 text-center text-sm font-semibold tabular-nums" aria-live="polite">
							{weekLabel(selected, data.week_start)}
						</span>
						<Button variant="ghost" size="icon-sm" aria-label="Next week" onClick={() => go(addWeeks(selected, 1))}>
							<ChevronRight />
						</Button>
					</div>
				</>
			)}
		</PageHeader>
	);

	if (error && !data)
		return (
			<div className="space-y-4 md:space-y-5">
				{header}
				<Card>
					<CardHeader>
						<CardTitle>Couldn't load your weekly goals</CardTitle>
						<CardDescription className="text-destructive">{error}</CardDescription>
						<CardAction>
							<Button variant="outline" size="sm" onClick={() => void load()}>
								Try again
							</Button>
						</CardAction>
					</CardHeader>
				</Card>
			</div>
		);

	if (!data || !selected)
		return (
			<div className="space-y-4 md:space-y-5">
				{header}
				<Skeleton className="h-20" />
				<Skeleton className="h-64" />
			</div>
		);

	const { current, week_start } = data;
	const loaded = data.selected === selected;
	const goals = data.weeks.find((w) => w.week === selected)?.goals ?? [];
	const done = goals.filter((g) => g.done_at).length;
	const relative = relativeWeek(selected, current);
	const period = relative?.toLowerCase() ?? `the week of ${weekFirstDay(selected, week_start)}`;
	const monthGoals = loaded ? data.month_goals : [];
	const linked = monthGoals.find((m) => link?.week === selected && m.id === link.id);

	const carryOver = () => {
		setMoving(true);
		carryOverWeek(selected)
			.then(({ moved }) => {
				toast.success(`Moved ${moved} ${moved === 1 ? "goal" : "goals"} to ${period}`);
				return load();
			}, fail)
			.finally(() => setMoving(false));
	};

	return (
		<div className="stagger space-y-4 md:space-y-5">
			{header}

			<nav aria-label="Weeks" className="grid grid-cols-4 gap-2 lg:grid-cols-8">
				{data.weeks.map(({ week, goals: list }) => {
					const isSel = week === selected;
					const n = list.filter((g) => g.done_at).length;
					return (
						<button
							key={week}
							type="button"
							aria-pressed={isSel}
							aria-label={`${relativeWeek(week, current) ?? "Week"}, ${weekLabel(week, week_start)}: ${list.length ? `${n} of ${list.length} done` : "no goals"}`}
							onClick={() => go(week)}
							className={cn(
								"grid gap-1.5 rounded-xl border bg-card px-2.5 py-2 text-left outline-none transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50",
								isSel && "border-primary bg-primary/5 ring-1 ring-primary",
								week > current && !isSel && "opacity-60",
							)}
						>
							<span className="flex items-center gap-1 text-xs font-semibold whitespace-nowrap">
								{weekFirstDay(week, week_start)}
								{week === current && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
							</span>
							<span className="text-[11px] text-muted-foreground tabular-nums">{list.length ? `${n}/${list.length}` : "–"}</span>
							<span className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
								<span className={cn("block h-full rounded-full", list.length && n === list.length ? "bg-emerald-500" : "bg-primary")} style={{ width: `${list.length ? (n / list.length) * 100 : 0}%` }} />
							</span>
						</button>
					);
				})}
			</nav>

			{loaded && selected === current && data.unfinished.length > 0 && (
				<section aria-label="Unfinished goals from last week" className="animate-rise flex flex-wrap items-center gap-3 rounded-xl bg-primary/8 px-4 py-3 text-sm ring-1 ring-primary/15">
					<CornerDownRight className="size-4 shrink-0 text-primary" aria-hidden />
					<p className="min-w-40 flex-1">
						<span className="font-semibold">
							{data.unfinished.length} {data.unfinished.length === 1 ? "goal is" : "goals are"} still open from last week.
						</span>{" "}
						<span className="text-muted-foreground">{data.unfinished.map((g) => g.title).join(", ")}</span>
					</p>
					<Button size="sm" variant="outline" disabled={moving} onClick={carryOver}>
						Move to this week
					</Button>
				</section>
			)}

			<div className="grid gap-4 md:gap-5 lg:grid-cols-5">
				<Card className="lg:col-span-3">
					<CardHeader>
						<CardTitle>{relative ?? weekLabel(selected, week_start)}</CardTitle>
						<CardDescription>
							{goals.length
								? `${done} of ${goals.length} done${relative ? ` · ${weekLabel(selected, week_start)}` : ""}`
								: selected < current
									? "This week has ended. You can still add what you did."
									: "Plan what you want to get done."}
						</CardDescription>
					</CardHeader>
					<CardContent>
						{!loaded && !data.weeks.some((w) => w.week === selected) ? (
							<Skeleton className="h-40" />
						) : (
							<GoalChecklist
								key={selected}
								period={period}
								goals={goals}
								moveOnLabel="Move to next week"
								placeholder="Two gym sessions, call the dentist…"
								emptyText={`No goals for ${period} yet. Three is a good number.`}
								detail={(g) =>
									g.month_goal_title && (
										<span className="hidden max-w-44 truncate rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground sm:inline" title={`Step towards ${g.month_goal_title}`}>
											<span className="sr-only">Step towards </span>
											{g.month_goal_title}
										</span>
									)
								}
								addFields={
									monthGoals.length > 0 && (
										<SelectField
											label="Towards"
											inline
											value={linked?.id ?? NO_LINK}
											onChange={(v) => setLink(v && v !== NO_LINK ? { week: selected, id: v } : null)}
											options={[{ value: NO_LINK, label: "No monthly goal" }, ...monthGoals.filter((m) => !m.done_at).map((m) => ({ value: m.id, label: m.title }))]}
										/>
									)
								}
								onAdd={(title: string, area: Area) =>
									// A step takes its monthly goal's area unless one was picked.
									createWeekGoal({ week: selected, title, area: area === "other" && linked ? linked.area : area, month_goal_id: linked?.id ?? null }).then(load, (e: Error) => {
										toast.error(e.message);
										throw e;
									})
								}
								onToggle={(g, on) => {
									patchGoal(g.id, (x) => ({ ...x, done_at: on ? new Date().toISOString() : null }));
									updateWeekGoal(g.id, { done: on }).then(() => on && toast.success(`"${g.title}" done`), fail);
								}}
								onMoveOn={(g) => {
									const to = addWeeks(g.week, 1);
									patchGoal(g.id, () => null);
									updateWeekGoal(g.id, { week: to }).then(() => {
										toast.success(`Moved to ${relativeWeek(to, current)?.toLowerCase() ?? weekLabel(to, week_start)}`);
										void load();
									}, fail);
								}}
								onDelete={(g) => {
									patchGoal(g.id, () => null);
									deleteWeekGoal(g.id).then(() => toast.success("Goal deleted"), fail);
								}}
							/>
						)}
					</CardContent>
				</Card>

				<Card className="lg:col-span-2">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<CalendarRange className="size-4 text-primary" aria-hidden />
							{monthsOfWeek(selected, week_start).map((m) => monthName(m)).join(" and ")}
						</CardTitle>
						<CardDescription>What this week can count towards.</CardDescription>
						<CardAction>
							<Button variant="ghost" size="sm" onClick={() => navigate("/months")}>
								Monthly goals <ArrowRight />
							</Button>
						</CardAction>
					</CardHeader>
					<CardContent>
						{!loaded ? (
							<Skeleton className="h-24" />
						) : monthGoals.length === 0 ? (
							<p className="text-sm text-muted-foreground">
								No monthly goals yet.{" "}
								<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/months")}>
									Set one
								</a>{" "}
								and link weekly steps to it.
							</p>
						) : (
							<ul className="grid gap-2.5 text-sm">
								{monthGoals.map((m) => {
									const steps = goals.filter((g) => g.month_goal_id === m.id);
									const Icon = m.done_at ? CircleCheck : Circle;
									return (
										<li key={m.id} className="flex items-start gap-2.5">
											<Icon className={cn("mt-0.5 size-4 shrink-0", m.done_at ? "text-primary" : "text-muted-foreground")} aria-hidden />
											<span className="min-w-0 flex-1">
												<span className={cn("wrap-anywhere", m.done_at && "text-muted-foreground line-through")}>{m.title}</span>
												{m.done_at && <span className="sr-only"> (done)</span>}
												{steps.length > 0 && (
													<span className="block text-xs text-muted-foreground tabular-nums">
														{steps.filter((g) => g.done_at).length} of {steps.length} {steps.length === 1 ? "step" : "steps"} done
													</span>
												)}
											</span>
										</li>
									);
								})}
							</ul>
						)}
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
