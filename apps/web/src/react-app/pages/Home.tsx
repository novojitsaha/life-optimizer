// Home: the whole life at a glance. A pulse row (habits, food, money, goals),
// what needs attention across every module, today's plan with habits to tick
// and meals to log, then money, goals and the last four weeks' consistency.
// Each section loads on its own, so one slow or failing module doesn't hold up
// the rest; each links on to its module's own page.
import { AlertTriangle, ArrowRight, BellRing, CalendarDays, Flame, MessageSquare, PiggyBank, Repeat, Salad, Target, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { BudgetOverview, Dashboard as MoneyData, RecurringOverview } from "@life-optimizer/shared/api";
import type { DayOverviewResponse, GoalWithProgress, HabitDaySummary, HabitWithStats } from "@life-optimizer/shared/life";
import type { DayStatus, WeeklyReview } from "@life-optimizer/shared/meals";
import { getBudgets, getDashboard, getHabitDays, getMealReview, getRecurring, getToday, listGoals } from "@/api";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryDot } from "@/components/category-badge";
import { AnimatedNumber } from "@/components/motion";
import { PageHeader } from "@/components/page-header";
import { HabitCheck, StreakBadge, type HabitChange } from "@/components/life/habit-check";
import { MealsToday } from "@/components/meals/meals-today";
import { addDays, weekStart } from "@/lib/dates";
import { optimistic, saveHabitChange } from "@/lib/habits";
import { cn } from "@/lib/utils";
import { money, monthLabel } from "@/format";
import { href } from "@/router";
import { eventTime, longDate, PaceBadge } from "@/pages/Today";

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

function greeting() {
	const h = new Date().getHours();
	return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Home() {
	const day = useLoad(() => getToday(), []);
	const fin = useLoad(() => getDashboard(null), []);
	const budgets = useLoad(getBudgets, []);
	const subs = useLoad(getRecurring, []);
	const goals = useLoad(() => listGoals("active"), []);
	const today = day.data?.today ?? null;
	const from = today ? addDays(weekStart(today), -21) : null;
	const habitDays = useLoad(today && from ? () => getHabitDays(from, today) : null, [today]);
	const review = useLoad(today ? () => getMealReview(weekStart(today)) : null, [today]);
	const [meals, setMeals] = useState<DayStatus | null>(null);

	const changeHabit = async (h: HabitWithStats, c: HabitChange) => {
		const d = day.data;
		if (!d) return;
		day.setData({ ...d, habits: d.habits.map((x) => (x.id === h.id ? optimistic(x, c) : x)) });
		await saveHabitChange(h, d.date, c);
		day.reload();
		habitDays.reload();
	};

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title={greeting()} description={day.data ? longDate(day.data.today) : " "} className="animate-none">
				<Button variant="outline" asChild>
					<a href={href("/chat")}>
						<MessageSquare /> Ask chat
					</a>
				</Button>
				<Button variant="outline" asChild>
					<a href={href("/today")}>
						<CalendarDays /> Plan the day
					</a>
				</Button>
			</PageHeader>

			<Pulse day={day.data} meals={meals} fin={fin.data} budgets={budgets.data} goals={goals.data?.goals ?? null} />

			<Attention day={day.data} meals={meals} fin={fin.data} budgets={budgets.data} subs={subs.data} goals={goals.data?.goals ?? null} />

			<div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[3fr_2fr]">
				<TodayCard day={day.data} error={day.error} onChange={(h, c) => void changeHabit(h, c)} />
				{day.data ? <MealsToday date={day.data.today} future={false} onDay={setMeals} /> : <Skeleton className="h-72" />}
			</div>

			<div className="grid items-start gap-4 md:gap-5 lg:grid-cols-3">
				<MoneyCard fin={fin.data} error={fin.error} budgets={budgets.data} subs={subs.data} />
				<GoalsCard goals={goals.data?.goals ?? null} error={goals.error} />
				<ConsistencyCard days={habitDays.data} from={from} today={today} review={review.data} />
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
		<span className="relative inline-flex size-12 shrink-0 items-center justify-center">
			<svg viewBox="0 0 52 52" className="absolute inset-0 -rotate-90" aria-hidden>
				<circle cx="26" cy="26" r={r} fill="none" stroke="currentColor" strokeWidth="5" className="text-muted" />
				<circle cx="26" cy="26" r={r} fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} className="transition-[stroke-dashoffset] duration-700 ease-out" />
			</svg>
			<span className="relative text-muted-foreground [&_svg]:size-4">{children}</span>
		</span>
	);
}

function PulseTile({ to, label, icon: Icon, ring, color, value, note, index, loading }: { to: string; label: string; icon: React.ComponentType<{ className?: string }>; ring: number | null; color: string; value: React.ReactNode; note: React.ReactNode; index: number; loading?: boolean }) {
	return (
		<a
			href={to}
			data-slot="card"
			className="card-lift animate-rise group/tile flex items-center gap-3.5 rounded-xl bg-card p-4 text-card-foreground ring-1 ring-foreground/10 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
			style={{ "--i": index } as React.CSSProperties}
		>
			<Ring value={ring} color={color}>
				<Icon />
			</Ring>
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-medium text-muted-foreground">{label}</p>
				{loading ? <Skeleton className="my-1 h-7 w-20" /> : <div className="text-2xl font-semibold tracking-tight tabular-nums">{value}</div>}
				<p className="line-clamp-2 text-xs text-pretty text-muted-foreground">{loading ? " " : note}</p>
			</div>
			<ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/tile:opacity-100" aria-hidden />
		</a>
	);
}

function budgetMonth(fin: MoneyData | null, budgets: BudgetOverview | null) {
	if (!fin || !budgets || fin.period === "all") return null;
	return budgets.months.find((m) => m.month === fin.period) ?? null;
}

function Pulse({ day, meals, fin, budgets, goals }: { day: DayOverviewResponse | null; meals: DayStatus | null; fin: MoneyData | null; budgets: BudgetOverview | null; goals: GoalWithProgress[] | null }) {
	const due = day?.habits.filter((h) => h.stats.due_today) ?? [];
	const done = due.filter((h) => h.stats.today === "done").length;
	const best = day?.habits.reduce<HabitWithStats | null>((b, h) => (!b || h.stats.current_streak > b.stats.current_streak ? h : b), null);

	const bm = budgetMonth(fin, budgets);
	const spent = fin?.kpis.spent ?? 0;
	const budget = bm?.total.budget ?? null;

	const onTrack = goals?.filter((g) => g.progress.pace !== "behind").length ?? 0;

	return (
		<div className="grid gap-4 sm:grid-cols-2 md:gap-5 xl:grid-cols-4">
			<PulseTile
				index={0}
				to={href("/habits")}
				label="Habits today"
				icon={Flame}
				color="var(--chart-1)"
				loading={!day}
				ring={due.length ? done / due.length : null}
				value={
					<>
						{done}
						<span className="text-base font-normal text-muted-foreground">/{due.length}</span>
					</>
				}
				note={best && best.stats.current_streak > 0 ? `Longest streak: ${best.name}, ${best.stats.current_streak} ${best.stats.streak_unit}s` : due.length ? "Tick them off below" : "No habits due today"}
			/>
			<PulseTile
				index={1}
				to={href("/meals")}
				label="Eaten today"
				icon={Salad}
				color="var(--positive)"
				loading={!meals}
				ring={meals?.target ? meals.eaten.kcal / meals.target.kcal : null}
				value={
					<>
						{Math.round(meals?.eaten.kcal ?? 0).toLocaleString()}
						<span className="text-base font-normal text-muted-foreground"> kcal</span>
					</>
				}
				note={meals?.target ? `of ${meals.target.kcal.toLocaleString()} · ${Math.round(meals.eaten.protein_g)}/${meals.target.protein_g} g protein` : "No calorie target set"}
			/>
			<PulseTile
				index={2}
				to={href("/money")}
				label={fin && fin.period !== "all" ? `Spent in ${monthLabel(fin.period, "short").split(" ")[0]}` : "Spent"}
				icon={Wallet}
				color={budget !== null && spent > budget ? "var(--negative)" : "var(--chart-3, var(--primary))"}
				loading={!fin}
				ring={budget ? spent / budget : fin?.previous?.spent ? spent / fin.previous.spent : null}
				value={<AnimatedNumber value={spent} format={(n) => money(n, fin?.currency, { compact: n >= 10000 })} />}
				note={
					!fin?.months.length
						? "Upload a statement to start"
						: budget !== null
							? `${spent > budget ? "Over" : "Left"}: ${money(Math.abs(budget - spent), fin.currency)} of ${money(budget, fin.currency)} budget`
							: fin.previous
								? `${money(fin.previous.spent, fin.currency)} the month before`
								: `Net ${money(fin.kpis.net, fin.currency)}`
				}
			/>
			<PulseTile
				index={3}
				to={href("/goals")}
				label="Goals"
				icon={Target}
				color="var(--chart-4, var(--primary))"
				loading={!goals}
				ring={goals?.length ? onTrack / goals.length : null}
				value={
					<>
						{onTrack}
						<span className="text-base font-normal text-muted-foreground">/{goals?.length ?? 0}</span>
					</>
				}
				note={!goals?.length ? "No active goals" : goals.length - onTrack ? `On track · ${goals.length - onTrack} behind pace` : "All on track"}
			/>
		</div>
	);
}

// --- Needs attention ----------------------------------------------------------

interface Nudge {
	key: string;
	icon: React.ComponentType<{ className?: string }>;
	text: string;
	to: string;
	tone: "warning" | "negative" | "brand";
}

function Attention({ day, meals, fin, budgets, subs, goals }: { day: DayOverviewResponse | null; meals: DayStatus | null; fin: MoneyData | null; budgets: BudgetOverview | null; subs: RecurringOverview | null; goals: GoalWithProgress[] | null }) {
	const nudges = useMemo(() => {
		const out: Nudge[] = [];
		for (const b of meals?.brief ?? []) if (!b.startsWith("Meals today")) out.push({ key: `meal:${b}`, icon: BellRing, text: b, to: href("/meals"), tone: "brand" });
		// A streak of 3+ that breaks today unless the habit gets done.
		const late = new Date().getHours() >= 17;
		for (const h of day?.habits ?? [])
			if (late && h.kind === "build" && h.stats.due_today && h.stats.today === "open" && h.stats.current_streak >= 3)
				out.push({ key: `habit:${h.id}`, icon: Flame, text: `Keep your ${h.stats.current_streak}-${h.stats.streak_unit} streak: ${h.name}`, to: href("/today"), tone: "warning" });
		for (const g of goals ?? []) if (g.progress.pace === "behind") out.push({ key: `goal:${g.id}`, icon: Target, text: `${g.title} is behind pace${g.progress.days_left !== null ? `, ${g.progress.days_left} days left` : ""}`, to: href("/goals", { goal: g.id }), tone: "warning" });
		const bm = budgetMonth(fin, budgets);
		for (const l of bm?.categories ?? []) if (l.over) out.push({ key: `budget:${l.category}`, icon: PiggyBank, text: `${l.category} is ${money(-l.diff, budgets?.currency)} over budget`, to: href("/budgets"), tone: "negative" });
		if (fin?.flagged.count) out.push({ key: "flagged", icon: AlertTriangle, text: `${fin.flagged.count} unusual ${fin.flagged.count === 1 ? "charge" : "charges"} to check`, to: href("/transactions", { month: fin.period === "all" ? null : fin.period, flagged: "1" }), tone: "warning" });
		for (const s of subs?.subscriptions ?? []) for (const w of s.warnings) out.push({ key: `sub:${s.id}:${w.code}`, icon: Repeat, text: `${s.merchant}: ${w.message}`, to: href("/subscriptions"), tone: "warning" });
		return out;
	}, [day, meals, fin, budgets, subs, goals]);

	if (!nudges.length) return null;
	const TONE = { warning: "text-warning", negative: "text-negative", brand: "text-primary" };
	return (
		<Card size="sm" className="gap-2">
			<CardHeader>
				<CardTitle className="text-sm">Needs your attention</CardTitle>
			</CardHeader>
			<CardContent>
				<ul className="grid gap-x-6 gap-y-1 md:grid-cols-2">
					{nudges.slice(0, 8).map((n) => (
						<li key={n.key}>
							<a href={n.to} className="flex items-start gap-2 rounded-md px-1.5 py-1 text-sm transition-colors hover:bg-accent/70">
								<n.icon className={cn("mt-0.5 size-4 shrink-0", TONE[n.tone])} />
								<span className="min-w-0">{n.text}</span>
							</a>
						</li>
					))}
				</ul>
			</CardContent>
		</Card>
	);
}

// --- Today: plan + habits ---------------------------------------------------

function TodayCard({ day, error, onChange }: { day: DayOverviewResponse | null; error: string | null; onChange: (h: HabitWithStats, c: HabitChange) => void }) {
	const [now] = useState(() => Date.now());
	if (error) return <ErrorCard title="Today" error={error} />;
	if (!day) return <Skeleton className="h-72" />;
	const due = day.habits.filter((h) => h.stats.due_today);
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<CalendarDays className="size-4 text-primary" aria-hidden /> Today
				</CardTitle>
				<CardDescription>
					{day.events.length ? `${day.events.length} ${day.events.length === 1 ? "event" : "events"}` : "Nothing on the calendar"} · {due.length ? `${due.filter((h) => h.stats.today === "done").length} of ${due.length} habits done` : "no habits due"}
				</CardDescription>
				<CardAction>
					<Button variant="ghost" size="sm" asChild>
						<a href={href("/calendar", { date: day.today, view: "day" })}>
							Calendar <ArrowRight />
						</a>
					</Button>
				</CardAction>
			</CardHeader>
			<CardContent className="grid gap-5 md:grid-cols-[2fr_3fr]">
				<section aria-label="Schedule">
					<h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Schedule</h3>
					{day.events.length === 0 ? (
						<p className="text-sm text-muted-foreground">A free day. Ask the chat to block time for what matters.</p>
					) : (
						<ol className="relative space-y-2.5 border-l pl-4">
							{day.events.map((e) => {
								const past = !e.all_day && Date.parse(e.end) < now;
								const live = !e.all_day && Date.parse(e.start) <= now && !past;
								return (
									<li key={`${e.event_id}|${e.occurrence_date}`} className={cn("relative text-sm", past && "opacity-55")}>
										<span className={cn("absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-card", live ? "bg-primary ring-4 ring-primary/20" : "bg-muted-foreground/40")} style={e.color && !live ? { background: e.color } : undefined} aria-hidden />
										<p className="text-xs text-muted-foreground tabular-nums">
											{eventTime(e, day.timezone)}
											{live && <span className="ml-1.5 font-medium text-primary">now</span>}
										</p>
										<p className="font-medium">{e.title}</p>
										{e.location && <p className="truncate text-xs text-muted-foreground">{e.location}</p>}
									</li>
								);
							})}
						</ol>
					)}
				</section>
				<section aria-label="Habits">
					<h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Habits</h3>
					{due.length === 0 ? (
						<p className="text-sm text-muted-foreground">
							Nothing due.{" "}
							<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/habits")}>
								Add a habit
							</a>
						</p>
					) : (
						<ul className="divide-y">
							{due.map((h) => (
								<li key={h.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 first:pt-0 last:pb-0">
									<div className="min-w-[8rem] flex-1">
										<p className="text-sm font-medium">{h.name}</p>
										<div className="text-xs text-muted-foreground">
											<StreakBadge habit={h} />
										</div>
									</div>
									<HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(c) => onChange(h, c)} />
								</li>
							))}
						</ul>
					)}
				</section>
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
							<div className="flex h-24 items-end gap-2" role="img" aria-label={`Spending and income, last ${months.length} months`}>
								{months.map((m) => (
									<a key={m.month} href={href("/money", { period: m.month })} className="group/bar flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${monthLabel(m.month)}: spent ${money(m.spent, c)}, income ${money(m.income, c)}`}>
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
				<CardDescription>{goals.length ? `${goals.length} active, the ones needing help first` : "Nothing you're working towards yet"}</CardDescription>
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
											<span className={cn("block h-full rounded-full", g.progress.pace === "behind" ? "bg-warning" : "bg-primary")} style={{ width: `${Math.max(2, Math.min(1, f ?? 0) * 100)}%` }} />
										</span>
										<span className="mt-1 block text-xs text-muted-foreground">
											{f !== null ? `${Math.round(f * 100)}%` : "No progress yet"}
											{g.progress.days_left !== null && ` · ${g.progress.days_left} days left`}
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
	const byDate = new Map(days.map((d) => [d.date, d]));
	const cells = Array.from({ length: 28 }, (_, i) => addDays(from, i));
	const scored = days.filter((d) => d.due > 0 && d.date <= today);
	const rate = scored.length ? scored.reduce((a, d) => a + d.done / d.due, 0) / scored.length : null;
	const s = review?.summary;
	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Flame className="size-4 text-primary" aria-hidden /> Consistency
				</CardTitle>
				<CardDescription>{rate !== null ? `${Math.round(rate * 100)}% of due habits done, last 4 weeks` : "Habits done, last 4 weeks"}</CardDescription>
			</CardHeader>
			<CardContent className="space-y-4">
				<div>
					<div className="mb-1 grid grid-cols-7 gap-1.5 text-center text-[10px] text-muted-foreground" aria-hidden>
						{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
							<span key={i}>{d}</span>
						))}
					</div>
					<div className="grid grid-cols-7 gap-1.5" role="img" aria-label="Habit completion per day for the last four weeks">
						{cells.map((d) => {
							const x = byDate.get(d);
							const future = d > today;
							const r = x && x.due ? x.done / x.due : null;
							return (
								<span
									key={d}
									title={future ? d : x?.due ? `${d}: ${x.done} of ${x.due}` : `${d}: nothing due`}
									className={cn("aspect-square rounded-[5px]", future ? "border border-dashed border-border" : r === null ? "bg-muted/60" : "bg-primary", d === today && "ring-2 ring-ring/60 ring-offset-1 ring-offset-card")}
									style={r !== null && !future ? { opacity: 0.18 + r * 0.82 } : undefined}
								/>
							);
						})}
					</div>
				</div>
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
