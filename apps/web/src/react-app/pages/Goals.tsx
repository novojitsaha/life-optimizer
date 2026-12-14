// Goals with their progress and pace. A goal's detail shows its history
// (check-ins, or months for money goals), lets you check in, and lists the
// habits that feed it.
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Ellipsis, Flame, Plus, Target, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import type { GoalCheckin, GoalWithProgress } from "@life-optimizer/shared/life";
import { addCheckin, deleteCheckin, deleteGoal, listCheckins, listGoals, updateGoal } from "@/api";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { AreaIcon } from "@/components/life/area-icon";
import { timeLeft } from "@/lib/dates";
import { PageHeader } from "@/components/page-header";
import { GoalForm } from "@/components/life/goal-form";
import { Button, NumberField, TextField, dialogBackdropClass, dialogContentClass, menuItemClass, popupClass, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "@/components/life/ui";
import { money } from "@/format";
import { shortDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { PaceBadge } from "@/components/life/pace-badge";
import { navigate } from "@/router";

type Filter = "active" | "closed" | "all";

function fmt(g: GoalWithProgress, v: number | null): string {
	if (v === null) return "–";
	if (g.metric === "finance") return money(v);
	if (g.metric === "habits") return `${Math.round(v)}%`;
	return `${Math.round(v * 100) / 100}${g.unit ? ` ${g.unit}` : ""}`;
}

function summary(g: GoalWithProgress): string {
	if (g.metric === "none") return g.target_date ? `By ${shortDate(g.target_date, { day: "numeric", month: "short", year: "numeric" })}` : "No target";
	const target = g.target_value === null ? "" : ` / ${g.direction === "at_most" ? "≤ " : ""}${fmt(g, g.target_value)}`;
	return `${fmt(g, g.progress.current)}${target}`;
}

function ProgressBar({ g }: { g: GoalWithProgress }) {
	const f = g.progress.fraction;
	if (f === null) return null;
	const pct = Math.max(0, Math.min(1, f)) * 100;
	return (
		<div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={`${g.title} progress`} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
			<div className={cn("h-full rounded-full transition-all", g.progress.pace === "behind" ? "bg-amber-500" : "bg-emerald-500")} style={{ width: `${pct}%` }} />
		</div>
	);
}

export function Goals({ params }: { params: URLSearchParams }) {
	const [data, setData] = useState<{ today: string; goals: GoalWithProgress[] } | null>(null);
	const [filter, setFilter] = useState<Filter>("active");
	const [editing, setEditing] = useState<GoalWithProgress | "new" | null>(null);
	const load = useCallback(() => {
		listGoals("all").then(setData, (e: Error) => toast.error(e.message));
	}, []);
	useEffect(load, [load]);

	const openId = params.get("goal");
	const open = data?.goals.find((g) => g.id === openId) ?? null;
	const shown = useMemo(
		() => (data?.goals ?? []).filter((g) => (filter === "all" ? true : filter === "active" ? g.status === "active" || g.status === "paused" : g.status === "achieved" || g.status === "dropped")),
		[data, filter],
	);

	const setStatus = (g: GoalWithProgress, status: GoalWithProgress["status"]) =>
		updateGoal(g.id, { status }).then(() => {
			toast.success(status === "achieved" ? `"${g.title}" achieved` : status === "active" ? "Goal resumed" : `Goal ${status}`);
			load();
		}, (e: Error) => toast.error(e.message));

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title="Goals" description="See how your progress compares with your target dates." className="animate-none">
				<SegmentedControl aria-label="Show goals" value={filter} onValueChange={(v) => v && setFilter(v as Filter)} className={segmentedClass}>
					<SegmentedControlIndicator className={segmentedIndicatorClass} />
					<SegmentedControlItem value="active" className={segmentedItemClass}>
						Active
					</SegmentedControlItem>
					<SegmentedControlItem value="closed" className={segmentedItemClass}>
						Closed
					</SegmentedControlItem>
					<SegmentedControlItem value="all" className={segmentedItemClass}>
						All
					</SegmentedControlItem>
				</SegmentedControl>
				<Button onClick={() => setEditing("new")} disabled={!data}>
					<Plus /> Add goal
				</Button>
			</PageHeader>

			{!data ? (
				<div className="grid gap-4 md:grid-cols-2">
					<Skeleton className="h-44" />
					<Skeleton className="h-44" />
				</div>
			) : shown.length === 0 ? (
				<EmptyState icon={Target} title={filter === "active" ? "No active goals" : "Nothing here"} description="Add a goal, then link habits to it or check in a number now and then.">
					<Button onClick={() => setEditing("new")}>
						<Plus /> Add goal
					</Button>
				</EmptyState>
			) : (
				<div className="grid gap-4 lg:grid-cols-2 md:gap-5">
					{shown.map((g) => (
						<Card key={g.id} className={cn("gap-3", g.status !== "active" && "opacity-75")}>
							<CardHeader>
								<CardTitle className="flex items-center gap-3">
									<AreaIcon area={g.area} />
									<button type="button" className="min-w-0 flex-1 text-left underline-offset-4 outline-none hover:underline focus-visible:underline" onClick={() => navigate("/goals", { goal: g.id }, true)}>
										{g.title}
									</button>
									<Menu>
										<MenuTrigger aria-label={`Actions for ${g.title}`} className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "-mt-1")}>
											<Ellipsis />
										</MenuTrigger>
										<MenuContent align="end" sideOffset={4} className={popupClass}>
											<MenuItem className={menuItemClass} onClick={() => navigate("/goals", { goal: g.id }, true)}>
												Details and check-ins
											</MenuItem>
											<MenuItem className={menuItemClass} onClick={() => setEditing(g)}>
												Edit
											</MenuItem>
											{g.status !== "achieved" && (
												<MenuItem className={menuItemClass} onClick={() => void setStatus(g, "achieved")}>
													Mark achieved
												</MenuItem>
											)}
											{g.status === "active" ? (
												<MenuItem className={menuItemClass} onClick={() => void setStatus(g, "paused")}>
													Pause
												</MenuItem>
											) : (
												<MenuItem className={menuItemClass} onClick={() => void setStatus(g, "active")}>
													{g.status === "paused" ? "Resume" : "Reopen"}
												</MenuItem>
											)}
											{g.status !== "dropped" && (
												<MenuItem className={menuItemClass} onClick={() => void setStatus(g, "dropped")}>
													Drop
												</MenuItem>
											)}
											<MenuItem
												className={cn(menuItemClass, "text-destructive")}
												data-agent-confirm="Deletes the goal and its check-ins"
												onClick={() =>
													deleteGoal(g.id).then(() => {
														toast.success("Goal deleted");
														load();
													}, (e: Error) => toast.error(e.message))
												}
											>
												<Trash2 /> Delete
											</MenuItem>
										</MenuContent>
									</Menu>
								</CardTitle>
								<CardDescription className="mt-2 flex flex-wrap items-center gap-1.5">
									<Badge variant="outline" className="font-normal capitalize">
										{g.area}
									</Badge>
									{g.status !== "active" && (
										<Badge variant="secondary" className="font-normal capitalize">
											{g.status}
										</Badge>
									)}
									<PaceBadge pace={g.progress.pace} />
									{g.progress.days_left !== null && g.status === "active" && <span className="text-xs">{timeLeft(g.progress.days_left)}</span>}
								</CardDescription>
							</CardHeader>
							<CardContent className="grid gap-2.5">
								<div className="flex flex-wrap items-baseline justify-between gap-2">
									<span className="text-2xl font-semibold tracking-tight tabular-nums">{summary(g)}</span>
									{g.progress.expected !== null && g.status === "active" && <span className="text-xs text-muted-foreground">Expected {fmt(g, g.progress.expected)}</span>}
								</div>
								<ProgressBar g={g} />
								{g.why && <p className="text-sm text-muted-foreground">{g.why}</p>}
								{g.habits.length > 0 && (
									<ul className="grid gap-1 text-xs text-muted-foreground">
										{g.habits.map((h) => (
											<li key={h.id} className="flex items-center gap-1.5">
												<Flame className="size-3.5 text-orange-500" aria-hidden="true" />
												<span className="truncate">{h.name}</span>
												<span className="ml-auto tabular-nums">
													{h.rate_30 === null ? "–" : `${Math.round(h.rate_30 * 100)}%`} · {h.current_streak} {h.streak_unit}
													{h.current_streak === 1 ? "" : "s"}
												</span>
											</li>
										))}
									</ul>
								)}
								{g.metric === "manual" && g.status === "active" && (
									<Button variant="outline" size="sm" className="justify-self-start" onClick={() => navigate("/goals", { goal: g.id }, true)}>
										<Plus /> Check in
									</Button>
								)}
							</CardContent>
						</Card>
					))}
				</div>
			)}

			{data && <GoalForm open={!!editing} onOpenChange={(o) => !o && setEditing(null)} goal={editing === "new" ? null : editing} today={data.today} onSaved={load} />}
			{open && data && <GoalDetail goal={open} today={data.today} onClose={() => navigate("/goals", {}, true)} onChanged={load} />}
		</div>
	);
}

function GoalDetail({ goal: g, today, onClose, onChanged }: { goal: GoalWithProgress; today: string; onClose: () => void; onChanged: () => void }) {
	const [checkins, setCheckins] = useState<GoalCheckin[] | null>(null);
	const [value, setValue] = useState<number | null>(null);
	const [note, setNote] = useState("");
	const load = useCallback(() => {
		listCheckins(g.id).then((cs) => setCheckins([...cs].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)), (e: Error) => toast.error(e.message));
	}, [g.id]);
	useEffect(load, [load]);

	const series = useMemo(() => {
		if (g.months?.length) return g.months.map((m) => ({ x: m.month, value: m.value }));
		let sum = 0;
		return (checkins ?? [])
			.filter((c) => c.value !== null)
			.map((c) => ({ x: c.date, value: g.aggregate === "sum" ? (sum += c.value ?? 0) : (c.value as number) }));
	}, [g, checkins]);
	const config = { value: { label: g.metric === "finance" ? "Value" : g.unit || "Value", color: "var(--chart-1)" } } satisfies ChartConfig;

	const submit = async () => {
		try {
			await addCheckin(g.id, { date: today, value: g.metric === "manual" ? value : null, note: note.trim() || null });
			setValue(null);
			setNote("");
			load();
			onChanged();
			toast.success("Checked in");
		} catch (e) {
			toast.error((e as Error).message);
		}
	};

	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={`${dialogContentClass} max-w-xl`}>
				<div>
					<DialogTitle className="text-lg font-semibold">{g.title}</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">
						{summary(g)}
						{g.target_date && ` by ${shortDate(g.target_date, { day: "numeric", month: "long", year: "numeric" })}`}
						{g.progress.as_of && ` · as of ${shortDate(g.progress.as_of.length === 7 ? `${g.progress.as_of}-01` : g.progress.as_of, g.progress.as_of.length === 7 ? { month: "long", year: "numeric" } : undefined)}`}
					</DialogDescription>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<PaceBadge pace={g.progress.pace} />
					{g.progress.expected !== null && <span className="text-sm text-muted-foreground">On a straight line you'd be at {fmt(g, g.progress.expected)} today.</span>}
				</div>
				<ProgressBar g={g} />
				{series.length >= 2 ? (
					<ChartContainer config={config} className="aspect-auto h-48 w-full">
						<LineChart data={series} margin={{ left: 4, right: 8, top: 8 }}>
							<CartesianGrid vertical={false} />
							<XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} tickFormatter={(x: string) => (x.length === 7 ? shortDate(`${x}-01`, { month: "short" }) : shortDate(x, { day: "numeric", month: "short" }))} />
							<YAxis tickLine={false} axisLine={false} width={44} domain={["auto", "auto"]} />
							{g.target_value !== null && <ReferenceLine y={g.target_value} stroke="var(--muted-foreground)" strokeDasharray="4 4" label={{ value: "target", position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} />}
							<ChartTooltip cursor={false} content={<ChartTooltipContent formatter={(v) => fmt(g, Number(v))} />} />
							<Line dataKey="value" type="monotone" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 3 }} />
						</LineChart>
					</ChartContainer>
				) : (
					g.metric !== "none" && <p className="text-sm text-muted-foreground">{g.metric === "manual" ? "Check in twice to see a chart." : "Not enough history for a chart yet."}</p>
				)}
				{g.habits.length > 0 && (
					<div className="grid gap-1">
						<p className="text-sm font-medium">Habits for this goal</p>
						{g.habits.map((h) => (
							<p key={h.id} className="flex items-center gap-2 text-sm">
								<Flame className="size-3.5 text-orange-500" aria-hidden="true" />
								{h.name}
								<span className="ml-auto text-muted-foreground tabular-nums">{h.rate_30 === null ? "–" : `${Math.round(h.rate_30 * 100)}% last 30 days`}</span>
							</p>
						))}
					</div>
				)}
				<form
					className="grid gap-3 rounded-lg border border-dashed p-3"
					onSubmit={(e) => {
						e.preventDefault();
						void submit();
					}}
				>
					<p className="text-sm font-medium">Check in today</p>
					<div className={cn("grid gap-3", g.metric === "manual" && "sm:grid-cols-2")}>
						{g.metric === "manual" && <NumberField label={g.unit ? `Value (${g.unit})` : "Value"} value={value} onChange={setValue} step={0.1} />}
						<TextField label="Note" value={note} onChange={setNote} placeholder="How is it going?" />
					</div>
					<Button type="submit" size="sm" className="justify-self-end" disabled={g.metric === "manual" ? value === null && !note.trim() : !note.trim()}>
						Check in
					</Button>
				</form>
				{checkins && checkins.length > 0 && (
					<ul className="grid max-h-48 gap-1 overflow-y-auto text-sm">
						{[...checkins].reverse().map((c) => (
							<li key={c.id} className="flex items-center gap-3 rounded-md px-1 py-1 hover:bg-muted/50">
								<span className="w-20 shrink-0 text-muted-foreground tabular-nums">{shortDate(c.date, { day: "numeric", month: "short" })}</span>
								{c.value !== null && <span className="shrink-0 font-medium tabular-nums">{fmt(g, c.value)}</span>}
								<span className="min-w-0 flex-1 truncate text-muted-foreground">{c.note}</span>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Delete check-in of ${c.date}`}
									data-agent-confirm="Deletes this check-in"
									onClick={() =>
										deleteCheckin(g.id, c.id).then(() => {
											load();
											onChanged();
										}, (e: Error) => toast.error(e.message))
									}
								>
									<Trash2 />
								</Button>
							</li>
						))}
					</ul>
				)}
				<div className="flex justify-end">
					<DialogClose render={<Button variant="outline" />}>Close</DialogClose>
				</div>
			</DialogContent>
		</Dialog>
	);
}
