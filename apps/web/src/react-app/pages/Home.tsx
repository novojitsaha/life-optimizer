// Independent requests keep daily actions available while longer-term trends load.
import { AlertTriangle, ArrowRight, BellRing, CalendarCheck2, CalendarDays, Flame, ArrowUpRight, Sparkles, PiggyBank, Repeat, Salad, Target, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { BudgetOverview, Dashboard as MoneyData, RecurringOverview } from "@life-optimizer/shared/api";
import type { DayOverviewResponse, GoalWithProgress, HabitDaySummary, HabitWithStats } from "@life-optimizer/shared/life";
import type { DayStatus, WeeklyReview } from "@life-optimizer/shared/meals";
import type { WeekGoal, WeeksResponse } from "@life-optimizer/shared/weeks";
import { getBudgets, getDashboard, getHabitDays, getLifeSettings, getMealReview, getRecurring, getToday, listGoals, listWeeks, updateWeekGoal } from "@/api";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryDot } from "@/components/category-badge";
import { AnimatedNumber } from "@/components/motion";
import { Reminders, type Reminder } from "@/components/reminders";
import { HabitCalendar } from "@/components/life/habit-trend";
import { NextStep } from "@/components/life/next-step";
import { Schedule } from "@/components/life/schedule";
import { AreaIcon } from "@/components/life/area-icon";
import { HabitCheck, StreakBadge, type HabitChange } from "@/components/life/habit-check";
import { GoalTick } from "@/components/goals/goal-checklist";
import { MealsToday } from "@/components/meals/meals-today";
import { addDays, longDate, timeLeft, weekStart, toWall, shortDate } from "@/lib/dates";
import { completion, needsCheckIn, optimistic, saveHabitChange, scheduleText } from "@/lib/habits";
import { weekLabel } from "@/lib/weeks";
import { cn } from "@/lib/utils";
import { money, monthLabel } from "@/format";
import { href } from "@/router";
import { PaceBadge } from "@/components/life/pace-badge";

/** Load once on mount (and on `reload`); errors are kept, not thrown. */
function useLoad<T>(fn: (() => Promise<T>) | null, deps: unknown[]) {
	const [data, setData] = useState<T | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [tick, setTick] = useState(0);
	useEffect(() => {
		if (!fn) return;
		let cancelled = false;
		fn().then(
			(d) => !cancelled && (setData(d), setError(null)),
			(e: Error) => !cancelled && setError(e.message),
		);
		return () => {
			cancelled = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [...deps, tick]);
	const reload = useCallback(() => setTick((t) => t + 1), []);
	return { data, error, reload, setData };
}

function greeting(h: number) {
	return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Home() {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	const day = useLoad(() => getToday(), []);
	const wall = day.data && toWall(new Date(now).toISOString(), day.data.timezone);
	const localDate = wall?.slice(0, 10);
	const reloadDay = day.reload;
	useEffect(() => {
		if (localDate && localDate !== day.data?.today) reloadDay();
	}, [localDate, day.data?.today, reloadDay]);
	const hour = wall ? Number(wall.slice(11, 13)) : new Date(now).getHours();
	const settings = useLoad(getLifeSettings, []);
	const fin = useLoad(() => getDashboard(null), []);
	const budgets = useLoad(getBudgets, []);
	const subs = useLoad(getRecurring, []);
	const goals = useLoad(() => listGoals("active"), []);
	const today = day.data?.today ?? null;
	const from = today ? addDays(weekStart(today, settings.data?.week_start), -21) : null;
	const habitDays = useLoad(today && from ? () => getHabitDays(from, today) : null, [from, today]);
	const review = useLoad(today ? () => getMealReview(weekStart(today)) : null, [today]);
	const week = useLoad(() => listWeeks(), [today]);
	const [meals, setMeals] = useState<DayStatus | null>(null);
	const [mealError, setMealError] = useState(false);

	const changeHabit = async (h: HabitWithStats, c: HabitChange) => {
		const d = day.data;
		if (!d) return;
		day.setData({ ...d, habits: d.habits.map((x) => (x.id === h.id ? optimistic(x, c) : x)) });
		await saveHabitChange(h, d.date, c);
		day.reload();
		habitDays.reload();
		if (h.goal_id) goals.reload();
	};

	const tickWeekGoal = (g: WeekGoal, done: boolean) => {
		week.setData((d) => d && { ...d, weeks: d.weeks.map((w) => ({ ...w, goals: w.goals.map((x) => (x.id === g.id ? { ...x, done_at: done ? new Date().toISOString() : null } : x)) })) });
		updateWeekGoal(g.id, { done }).catch((e: Error) => {
			toast.error(e.message);
			week.reload();
		});
	};

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<section className="welcome px-5 py-5 sm:px-8 sm:py-6 lg:px-9">
				<p className="flex min-h-5 items-center gap-2 text-[13px] font-medium opacity-85">
					<CalendarDays className="size-4" aria-hidden />
					{today && <time dateTime={today}>{longDate(today)}</time>}
				</p>
				<h1 className="mt-1.5">{greeting(hour)}</h1>
				<div className="mt-2 mb-4 flex h-5 items-center sm:max-w-[48%]">
					{day.data && <NextStep day={day.data} goals={goals.data?.goals ?? []} now={now} />}
				</div>
				<div className="flex flex-wrap gap-2.5">
					<Button asChild>
						<a href={href("/today")}>Plan my day <ArrowRight /></a>
					</Button>
					<Button variant="outline" className="border-black/10 bg-white/70 text-[#143e35] hover:bg-white hover:text-[#143e35] dark:border-white/15 dark:text-white" asChild>
						<a href={href("/chat")}><Sparkles /> Ask AI</a>
					</Button>
				</div>
			</section>

			<Pulse failed={{ habits: !!day.error, meals: !!day.error || mealError, money: !!fin.error, goals: !!goals.error }} day={day.data} meals={meals} fin={fin.data} budgets={budgets.data} goals={goals.data?.goals ?? null} />

			<Attention late={hour >= 17} day={day.data} meals={meals} fin={fin.data} budgets={budgets.data} subs={subs.data} goals={goals.data?.goals ?? null} />

			<WeekGoalsCard data={week.data} error={week.error} onTick={tickWeekGoal} />

			<div className="grid gap-4 md:gap-5 lg:grid-cols-2">
				{day.error ? <ErrorCard title="Today" error={day.error} /> : day.data ? (
					<>
						<DailyHabits day={day.data} onChange={(h, c) => void changeHabit(h, c)} />
						<Schedule key={today} day={day.data} weekStartsOn={settings.data?.week_start} />
					</>
				) : <><Skeleton className="h-80" /><Skeleton className="h-80" /></>}
				<GoalsCard goals={goals.data?.goals ?? null} error={goals.error} />
				{day.data && <MealsToday date={day.data.today} future={false} onDay={setMeals} onError={setMealError} showReminders={false} />}
				{day.data && (habitDays.error ? <ErrorCard title="Consistency" error={habitDays.error} /> :
					<ConsistencyCard days={habitDays.data} from={from} today={today} review={review.data} />)}
				<MoneyCard fin={fin.data} error={fin.error} budgets={budgets.data} subs={subs.data} />
			</div>
		</div>
	);
}

// --- Pulse ------------------------------------------------------------------

/** A progress ring, 0..1 (clamped), in the given CSS colour. */
function Ring({ value, color, children }: { value: number | null; color: string; children?: React.ReactNode }) {
	const r = 22;
	const c = 2 * Math.PI * r;
	const v = value === null ? 0 : Math.max(0, Math.min(1, value));
	return (
		<span aria-hidden style={{ color }} className="relative inline-flex size-9 @min-[185px]/tile:size-13 shrink-0 items-center justify-center transition-transform duration-300 group-hover/tile:scale-110">
			<svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90" aria-hidden>
				<circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeWidth="4" opacity=".18" />
				<circle cx="26" cy="26" r={r} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} className="transition-[stroke-dashoffset] duration-700 ease-out" />
			</svg>
			<span className="relative [&_svg]:size-4 @min-[185px]/tile:[&_svg]:size-5">{children}</span>
		</span>
	);
}

function PulseTile({ to, label, icon: Icon, ring, color, value, note, index, loading, failed }: { failed: boolean;  to: string; label: string; icon: React.ComponentType<{ className?: string }>; ring: number | null; color: string; value: React.ReactNode; note: React.ReactNode; index: number; loading?: boolean }) {
	return (
		<a
			href={to}
			data-slot="card"
			className="card-lift animate-rise group/tile @container/tile min-w-0 rounded-xl bg-card p-3 text-card-foreground sm:p-3.5 xl:p-5"
			style={{ "--i": index } as React.CSSProperties}
		>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0">
					<p className="text-xs font-medium text-muted-foreground @min-[150px]/tile:text-[13px]">{label}</p>
					{failed ? <p className="mt-1 text-sm">Unavailable</p> : loading ? <Skeleton className="my-1 h-7 w-20" /> : <div className="mt-1 text-[clamp(1.15rem,12cqw,1.85rem)] leading-tight font-semibold tracking-[-0.04em] tabular-nums wrap-anywhere">{value}</div>}
				</div>
				<span className="hidden @min-[135px]/tile:inline-flex">
					<Ring value={ring} color={color}><Icon /></Ring>
				</span>
			</div>
			<p className="mt-2 min-h-4 text-xs text-pretty wrap-anywhere text-muted-foreground">{failed ? "Open for details" : loading ? " " : note}</p>
		</a>
	);
}

function budgetMonth(fin: MoneyData | null, budgets: BudgetOverview | null) {
	if (!fin || !budgets || fin.period === "all") return null;
	return budgets.months.find((m) => m.month === fin.period) ?? null;
}

function Pulse({ day, meals, fin, budgets, goals, failed }: { failed: Record<"habits" | "meals" | "money" | "goals", boolean>; day: DayOverviewResponse | null; meals: DayStatus | null; fin: MoneyData | null; budgets: BudgetOverview | null; goals: GoalWithProgress[] | null }) {
	const due = day?.habits.filter((h) => h.stats.due_today && h.stats.today !== "skipped") ?? [];
	const done = due.filter((h) => h.stats.today === "done").length;
	const pending = due.filter(needsCheckIn).length;
	const best = day?.habits.reduce<HabitWithStats | null>((b, h) => (!b || h.stats.current_streak > b.stats.current_streak ? h : b), null);

	const bm = budgetMonth(fin, budgets);
	const spent = fin?.kpis.spent ?? 0;
	const budget = bm?.total.budget ?? null;

	const behind = goals?.filter((g) => g.progress.pace === "behind").length ?? 0;
	const onTrack = goals?.filter((g) => g.progress.pace && g.progress.pace !== "behind").length ?? 0;

	return (
		<div className="grid grid-cols-2 gap-3 xl:gap-5 lg:grid-cols-4">
			<PulseTile
				index={0}
				failed={failed.habits}
				to={href("/habits")}
				label="Habits today"
				icon={Flame}
				color="#e68136"
				loading={!day}
				ring={due.length ? done / due.length : null}
				value={
					<>
						{done}
						<span className="text-base font-normal tracking-normal text-muted-foreground"> / {due.length}</span>
					</>
				}
				note={best && best.stats.current_streak > 0 ? `Longest streak: ${best.name}, ${best.stats.current_streak} ${best.stats.streak_unit}${best.stats.current_streak === 1 ? "" : "s"}` : due.length ? done === due.length ? "All habits complete" : pending ? `${pending} remaining today` : "No more check-ins due" : "No habits due today"}
			/>
			<PulseTile
				index={1}
				failed={failed.meals}
				to={href("/meals")}
				label="Calories today"
				icon={Salad}
				color="#229577"
				loading={!meals}
				ring={meals?.target ? meals.eaten.kcal / meals.target.kcal : null}
				value={
					<>
						{Math.round(meals?.eaten.kcal ?? 0).toLocaleString()}
						<span className="text-base font-normal tracking-normal text-muted-foreground"> kcal</span>
					</>
				}
				note={meals?.target ? `${meals.target.kcal.toLocaleString()} kcal target` : "No calorie target set"}
			/>
			<PulseTile
				index={2}
				failed={failed.goals}
				to={href("/goals")}
				label="Goals on track"
				icon={Target}
				color="#9065cf"
				loading={!goals}
				ring={goals?.length ? onTrack / goals.length : null}
				value={
					<>
						{onTrack}
						<span className="text-base font-normal tracking-normal text-muted-foreground"> / {goals?.length ?? 0}</span>
					</>
				}
				note={!goals?.length ? "No active goals" : behind ? `${behind} behind pace` : onTrack === goals.length ? "All on track" : `${goals.length - onTrack} without a pace`}
			/>
			<PulseTile
				index={3}
				failed={failed.money}
				to={href("/money")}
				label={fin && fin.period !== "all" ? `Spent in ${monthLabel(fin.period, "short").split(" ")[0]}` : "Spent"}
				icon={Wallet}
				color={budget !== null && spent > budget ? "var(--negative)" : "#447ddd"}
				loading={!fin}
				ring={budget ? spent / budget : fin?.previous?.spent ? spent / fin.previous.spent : null}
				value={<AnimatedNumber value={spent} format={(n) => money(n, fin?.currency, { compact: n >= 10000 })} />}
				note={
					!fin?.months.length
						? "Upload a statement to start"
						: budget !== null
							? `${money(Math.abs(budget - spent), fin.currency)} ${spent > budget ? "over budget" : "left in budget"}`
							: fin.previous
								? `${money(fin.previous.spent, fin.currency)} the month before`
								: `Net ${money(fin.kpis.net, fin.currency)}`
				}
			/>
		</div>
	);
}

// --- Needs attention ----------------------------------------------------------

function Attention({ late, day, meals, fin, budgets, subs, goals }: { late: boolean; day: DayOverviewResponse | null; meals: DayStatus | null; fin: MoneyData | null; budgets: BudgetOverview | null; subs: RecurringOverview | null; goals: GoalWithProgress[] | null }) {
	const nudges = useMemo(() => {
		const out: Reminder[] = [];
		for (const b of meals?.brief ?? []) if (!b.startsWith("Meals today")) out.push({ key: `meal:${b}`, icon: BellRing, text: b, to: href("/meals"), tone: "brand" });
		// A streak of 3+ that breaks today unless the habit gets done.
		for (const h of day?.habits ?? [])
			if (late && h.kind === "build" && h.stats.due_today && h.stats.today === "open" && h.stats.current_streak >= 3)
				out.push({ key: `habit:${h.id}`, icon: Flame, text: `Keep your ${h.stats.current_streak}-${h.stats.streak_unit} streak: ${h.name}`, to: href("/today"), tone: "warning" });
		for (const g of goals ?? []) if (g.progress.pace === "behind") out.push({ key: `goal:${g.id}`, icon: Target, text: `${g.title} is behind pace${g.progress.days_left !== null ? `, ${timeLeft(g.progress.days_left)}` : ""}`, to: href("/goals", { goal: g.id }), tone: "warning" });
		const bm = budgetMonth(fin, budgets);
		for (const l of bm?.categories ?? []) if (l.over) out.push({ key: `budget:${l.category}`, icon: PiggyBank, text: `${l.category} is ${money(-l.diff, budgets?.currency)} over budget`, to: href("/budgets"), tone: "negative" });
		if (fin?.flagged.count) out.push({ key: "flagged", icon: AlertTriangle, text: `${fin.flagged.count} unusual ${fin.flagged.count === 1 ? "charge" : "charges"} to check`, to: href("/transactions", { month: fin.period === "all" ? null : fin.period, flagged: "1" }), tone: "warning" });
		for (const s of subs?.subscriptions ?? []) for (const w of s.warnings) out.push({ key: `sub:${s.id}:${w.code}`, icon: Repeat, text: `${s.merchant}: ${w.message}`, to: href("/subscriptions"), tone: "warning" });
		return out;
	}, [late, day, meals, fin, budgets, subs, goals]);

	return <Reminders items={nudges} />;
}

function habitDetail(h: HabitWithStats) {
	if (h.stats.today === "skipped") return "Excused";
	if (h.stats.today === "missed") return h.kind === "avoid" ? "Slipped" : "Missed";
	if (h.target_count > 1) return `${h.stats.today_count} of ${h.target_count} ${h.unit ?? ""}`;
	return h.stats.current_streak > 0 ? <StreakBadge habit={h} /> : h.goal_title ?? scheduleText(h);
}

function DailyHabits({ day, onChange }: { day: DayOverviewResponse; onChange: (h: HabitWithStats, c: HabitChange) => void }) {
	const due = day.habits.filter((h) => h.stats.due_today);
	const done = due.filter((h) => h.stats.today === "done").length;
	const scheduled = due.filter((h) => h.stats.today !== "skipped").length;
	return (
		<Card className="gap-3">
			<CardHeader>
				<CardTitle className="flex flex-wrap items-center gap-2">
					<Flame className="size-5 text-orange-500" aria-hidden /> Daily habits
					{due.length > 0 && <span aria-live="polite" className="rounded-full bg-muted px-2 py-1 text-xs font-medium tracking-normal text-muted-foreground">{scheduled ? `${done} of ${scheduled} done` : "All excused"}</span>}
				</CardTitle>
				<CardAction><a className="home-link" href={href("/habits")}>All habits <ArrowUpRight /></a></CardAction>
			</CardHeader>
			<CardContent>
				{due.length === 0 ? (
					<p className="py-6 text-center text-sm text-muted-foreground">
						No habits due today. <a className="home-link" href={href("/habits")}>Add a habit <ArrowUpRight /></a>
					</p>
				) : (
					<ul className="divide-y divide-border/70">
						{due.map((h) => (
							<li id={"daily-" + h.id} key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 last:pb-0">
								<div className="flex min-w-28 flex-1 items-center gap-3">
									<AreaIcon area={h.area} />
									<div className="min-w-0">
										<p className="font-medium wrap-anywhere">{h.name}</p>
										<div className="text-xs text-muted-foreground">
											{habitDetail(h)}
										</div>
									</div>
								</div>
								<HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(c) => onChange(h, c)} />
							</li>
						))}
					</ul>
				)}
			</CardContent>
		</Card>
	);
}

// --- Money ------------------------------------------------------------------

function MoneyCard({ fin, error, budgets, subs }: { fin: MoneyData | null; error: string | null; budgets: BudgetOverview | null; subs: RecurringOverview | null }) {
	if (error) return <ErrorCard title="Money" error={error} />;
	if (!fin) return <Skeleton className="h-80" />;
	const c = fin.currency;
	const months = fin.trend.slice(-6);
	const max = Math.max(...months.map((m) => Math.max(m.spent, m.income)), 1);
	const bm = budgetMonth(fin, budgets);
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Wallet className="size-4 text-primary" aria-hidden /> Money
				</CardTitle>
				<CardDescription>{fin.months.length ? `${monthLabel(fin.period)} · net ${money(fin.kpis.net, c, { sign: true })}` : "No statements yet"}</CardDescription>
				<CardAction>
					<Button variant="ghost" size="sm" asChild>
						<a href={href("/money")}>
							Overview <ArrowRight />
						</a>
					</Button>
				</CardAction>
			</CardHeader>
			<CardContent className="space-y-4">
				{!fin.months.length ? (
					<p className="text-sm text-muted-foreground">
						<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/statements")}>
							Upload a bank statement
						</a>{" "}
						to see spending here.
					</p>
				) : (
					<>
						<div>
							<div className="flex h-24 items-end gap-2" role="group" aria-label={`Spending and income, last ${months.length} months`}>
								{months.map((m) => (
									<a key={m.month} href={href("/money", { period: m.month })} className="group/bar flex h-full flex-1 flex-col items-center justify-end gap-1" aria-label={`${monthLabel(m.month)}, spent ${money(m.spent, c)}, income ${money(m.income, c)}`} title={`${monthLabel(m.month)}: spent ${money(m.spent, c)}, income ${money(m.income, c)}`}>
										<span className="flex w-full flex-1 items-end justify-center gap-0.5">
											<span className="w-1/3 rounded-t-sm bg-primary/30 transition-colors group-hover/bar:bg-primary/45" style={{ height: `${(m.income / max) * 100}%` }} />
											<span className={cn("w-1/3 rounded-t-sm transition-colors", m.month === fin.period ? "bg-primary" : "bg-primary/65 group-hover/bar:bg-primary/80")} style={{ height: `${(m.spent / max) * 100}%` }} />
										</span>
										<span className="text-[10px] text-muted-foreground">{monthLabel(m.month, "short").split(" ")[0]}</span>
									</a>
								))}
							</div>
							<p className="mt-1.5 flex gap-3 text-xs text-muted-foreground">
								<span className="inline-flex items-center gap-1.5">
									<span className="size-2 rounded-[2px] bg-primary" /> Spent
								</span>
								<span className="inline-flex items-center gap-1.5">
									<span className="size-2 rounded-[2px] bg-primary/30" /> Income
								</span>
							</p>
						</div>
						<ul className="space-y-1.5 text-sm">
							{fin.by_category.slice(0, 4).map((cat) => {
								const line = bm?.categories.find((l) => l.category === cat.category);
								return (
									<li key={cat.category}>
										<a href={href("/transactions", { month: fin.period === "all" ? null : fin.period, category: cat.category })} className="flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-accent/70">
											<CategoryDot category={cat.category} />
											<span className="min-w-0 flex-1 truncate">{cat.category}</span>
											<span className={cn("tabular-nums", line?.over && "text-negative")}>{money(cat.amount, c)}</span>
											{line && <span className="w-16 text-right text-xs text-muted-foreground tabular-nums">/ {money(line.budget, c, { compact: true })}</span>}
										</a>
									</li>
								);
							})}
						</ul>
						{subs && subs.subscriptions.length > 0 && (
							<a href={href("/subscriptions")} className="flex items-center gap-2 rounded-lg bg-muted/50 px-2.5 py-2 text-sm hover:bg-muted">
								<Repeat className="size-4 text-muted-foreground" aria-hidden />
								<span className="flex-1">{subs.subscriptions.length} subscriptions</span>
								<span className="tabular-nums">{money(subs.monthly_total, subs.currency)}/mo</span>
							</a>
						)}
					</>
				)}
			</CardContent>
		</Card>
	);
}

// --- This week's goals --------------------------------------------------------

function WeekGoalsCard({ data, error, onTick }: { data: WeeksResponse | null; error: string | null; onTick: (g: WeekGoal, done: boolean) => void }) {
	if (error) return <ErrorCard title="Weekly goals" error={error} />;
	if (!data) return <Skeleton className="h-32" />;
	const goals = data.weeks.find((w) => w.week === data.current)?.goals ?? [];
	const done = goals.filter((g) => g.done_at).length;
	return (
		<Card className="gap-3">
			<CardHeader>
				<CardTitle className="flex flex-wrap items-center gap-2">
					<CalendarCheck2 className="size-5 text-primary" aria-hidden /> This week's goals
					{goals.length > 0 && <span aria-live="polite" className="rounded-full bg-muted px-2 py-1 text-xs font-medium tracking-normal text-muted-foreground">{done} of {goals.length} done</span>}
				</CardTitle>
				<CardDescription>{weekLabel(data.current, data.week_start)}</CardDescription>
				<CardAction><a className="home-link" href={href("/weeks")}>Weekly goals <ArrowUpRight /></a></CardAction>
			</CardHeader>
			<CardContent>
				{goals.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						{data.unfinished.length > 0 ? `${data.unfinished.length} still open from last week. ` : "Nothing planned yet. "}
						<a className="home-link" href={href("/weeks")}>Plan this week <ArrowUpRight /></a>
					</p>
				) : (
					<ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
						{goals.map((g) => <li key={g.id} className="flex py-1"><GoalTick goal={g} onToggle={(d) => onTick(g, d)} /></li>)}
					</ul>
				)}
			</CardContent>
		</Card>
	);
}

// --- Goals ------------------------------------------------------------------

function GoalsCard({ goals, error }: { goals: GoalWithProgress[] | null; error: string | null }) {
	if (error) return <ErrorCard title="Goals" error={error} />;
	if (!goals) return <Skeleton className="h-80" />;
	const RANK = { behind: 0, on_track: 1, ahead: 2, achieved: 3 } as const;
	const sorted = [...goals].sort((a, b) => (a.progress.pace ? RANK[a.progress.pace] : 1.5) - (b.progress.pace ? RANK[b.progress.pace] : 1.5));
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Target className="size-4 text-primary" aria-hidden /> Goals
				</CardTitle>
				<CardDescription>{goals.length ? `${goals.length} active · Behind pace first` : "Nothing you're working towards yet"}</CardDescription>
				<CardAction>
					<Button variant="ghost" size="sm" asChild>
						<a href={href("/goals")}>
							All goals <ArrowRight />
						</a>
					</Button>
				</CardAction>
			</CardHeader>
			<CardContent>
				{goals.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/chat", { q: "Help me set a goal for this quarter." })}>
							Set a goal with the chat
						</a>
						. Money, nutrition and habit goals track themselves.
					</p>
				) : (
					<ul className="space-y-3.5">
						{sorted.slice(0, 5).map((g) => {
							const f = g.progress.fraction;
							return (
								<li key={g.id}>
									<a href={href("/goals", { goal: g.id })} className="block rounded-md text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
										<span className="flex items-center justify-between gap-2">
											<span className="truncate font-medium hover:underline">{g.title}</span>
											<PaceBadge pace={g.progress.pace} />
										</span>
										<span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted">
											<span className={cn("animate-grow-x block h-full rounded-full", g.progress.pace === "behind" ? "bg-amber-500" : "bg-primary")} style={{ width: `${Math.max(0, Math.min(1, f ?? 0) * 100)}%` }} />
										</span>
										<span className="mt-1 block text-xs text-muted-foreground">
											{f !== null ? `${Math.round(f * 100)}%` : "No progress yet"}
											{g.progress.days_left !== null && ` · ${timeLeft(g.progress.days_left)}`}
										</span>
									</a>
								</li>
							);
						})}
					</ul>
				)}
			</CardContent>
		</Card>
	);
}

// --- Consistency: 4-week habit heatmap + this week's eating -------------------

function ConsistencyCard({ days, from, today, review }: { days: HabitDaySummary[] | null; from: string | null; today: string | null; review: WeeklyReview | null }) {
	if (!days || !from || !today) return <Skeleton className="h-80" />;
	const { done, due, rate } = completion(days);
	const s = review?.summary;
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Flame className="size-4 text-primary" aria-hidden /> Consistency
				</CardTitle>
				<CardDescription>{due ? `${done} of ${due} check-ins completed (${rate})` : "No habits due"} · {shortDate(from, { month: "short", day: "numeric" })} to today</CardDescription>
				<CardAction><a className="home-link" href={href("/habits")}>Habits <ArrowUpRight /></a></CardAction>
			</CardHeader>
			<CardContent className="space-y-4">
				<HabitCalendar days={days} from={from} today={today} />
				{s && (
					<div className="space-y-1.5 border-t pt-3 text-sm">
						<p className="flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
							<Salad className="size-3.5" aria-hidden /> Eating this week
						</p>
						<Row label="Days on target" value={s.days_logged ? `${s.days_on_target} of ${s.days_logged} logged` : "Nothing logged yet"} />
						{s.avg_kcal !== null && <Row label="Average" value={`${Math.round(s.avg_kcal).toLocaleString()} kcal${s.target_kcal ? ` / ${s.target_kcal.toLocaleString()}` : ""}`} />}
						{s.planned_meals > 0 && <Row label="Ate as planned" value={`${s.eaten_as_planned} of ${s.planned_meals} meals`} />}
						{review.eating_out.restaurants + review.eating_out.delivery_orders > 0 && <Row label="Eating out" value={money(review.eating_out.restaurant_spend + review.eating_out.delivery_spend)} />}
					</div>
				)}
			</CardContent>
		</Card>
	);
}

function Row({ label, value }: { label: string; value: string }) {
	return (
		<p className="flex justify-between gap-3">
			<span className="text-muted-foreground">{label}</span>
			<span className="text-right tabular-nums">{value}</span>
		</p>
	);
}

function ErrorCard({ title, error }: { title: string; error: string }) {
	useEffect(() => {
		toast.error(`${title}: ${error}`);
	}, [title, error]);
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				<CardDescription className="text-destructive">Couldn't load: {error}</CardDescription>
			</CardHeader>
		</Card>
	);
}
