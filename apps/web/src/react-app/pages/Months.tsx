// Monthly goals: a few things to get done each month, ticked off as they
// happen, plus a highlight per month. The recap tab sums up the year.
// URL: #/months?year=2026&month=2026-12&view=recap
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Textarea } from "@ui-sdk/react/textarea";
import { ChevronLeft, ChevronRight, PartyPopper, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { Area } from "@life-optimizer/shared/life";
import { nextMonth, yearRecap, type MonthGoal, type YearMonthsResponse } from "@life-optimizer/shared/months";
import { createMonthGoal, deleteMonthGoal, listMonths, saveHighlight, updateMonthGoal } from "@/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { Button, labelClass, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "@/components/life/ui";
import { GoalChecklist } from "@/components/goals/goal-checklist";
import { YearRecapView } from "@/components/months/year-recap";
import { monthName } from "@/format";
import { cn } from "@/lib/utils";
import { href, navigate } from "@/router";

type View = "months" | "recap";

export function Months({ params }: { params: URLSearchParams }) {
	const [data, setData] = useState<YearMonthsResponse | null>(null);
	const paramYear = Number(params.get("year"));
	const year = Number.isInteger(paramYear) && paramYear > 2000 ? paramYear : data ? Number(data.today.slice(0, 4)) : new Date().getFullYear();
	const view: View = params.get("view") === "recap" ? "recap" : "months";
	const currentMonth = data?.today.slice(0, 7) ?? "";
	const selected = params.get("month")?.startsWith(`${year}-`) ? params.get("month")! : currentMonth.startsWith(`${year}-`) ? currentMonth : `${year}-01`;

	const go = (p: { year?: number; month?: string | null; view?: View }) =>
		navigate("/months", { year: String(p.year ?? year), month: p.month === undefined ? params.get("month") : p.month, view: (p.view ?? view) === "recap" ? "recap" : null }, true);

	const load = useCallback(() => {
		listMonths(year).then(setData, (e: Error) => toast.error(e.message));
	}, [year]);
	useEffect(load, [load]);

	const loaded = data && data.year === year ? data : null;
	const entry = loaded?.months.find((m) => m.month === selected);
	const recap = useMemo(() => (loaded ? yearRecap(year, loaded.months, loaded.today) : null), [loaded, year]);
	const yearDone = loaded ? Number(loaded.today.slice(0, 4)) > year || loaded.today.slice(5, 7) === "12" : false;

	const patchGoal = (id: string, change: (g: MonthGoal) => MonthGoal | null) =>
		setData((d) => d && { ...d, months: d.months.map((m) => ({ ...m, goals: m.goals.flatMap((g) => (g.id === id ? (change(g) ?? []) : [g])) })) });
	const fail = (e: Error) => {
		toast.error(e.message);
		load();
	};

	const toggle = (g: MonthGoal, done: boolean) => {
		patchGoal(g.id, (x) => ({ ...x, done_at: done ? new Date().toISOString() : null }));
		updateMonthGoal(g.id, { done }).then(() => done && toast.success(`"${g.title}" done`), fail);
	};

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title="Monthly goals" description="Pick a few goals each month and tick them off. At the end of the year, see how many you completed." className="animate-none">
				<SegmentedControl aria-label="View" value={view} onValueChange={(v) => v && go({ view: v as View })} className={segmentedClass}>
					<SegmentedControlIndicator className={segmentedIndicatorClass} />
					<SegmentedControlItem value="months" className={segmentedItemClass}>
						Months
					</SegmentedControlItem>
					<SegmentedControlItem value="recap" className={segmentedItemClass}>
						Year recap
					</SegmentedControlItem>
				</SegmentedControl>
				<div className="flex items-center gap-1 rounded-xl border bg-card p-1" role="group" aria-label="Year">
					<Button variant="ghost" size="icon-sm" aria-label={`Show ${year - 1}`} onClick={() => go({ year: year - 1, month: null })}>
						<ChevronLeft />
					</Button>
					<span className="w-12 text-center text-sm font-semibold tabular-nums" aria-live="polite">
						{year}
					</span>
					<Button variant="ghost" size="icon-sm" aria-label={`Show ${year + 1}`} onClick={() => go({ year: year + 1, month: null })}>
						<ChevronRight />
					</Button>
				</div>
			</PageHeader>

			{!loaded || !recap ? (
				<div className="grid gap-4">
					<Skeleton className="h-20" />
					<Skeleton className="h-64" />
				</div>
			) : view === "recap" ? (
				<>
					<div className="animate-rise rounded-xl bg-primary/8 px-4 py-3 text-sm ring-1 ring-primary/15">
						<PartyPopper className="mr-2 inline size-4 text-primary" aria-hidden />
						{recap.total === 0
							? `Your ${year} recap fills in as you set and finish monthly goals.`
							: `In ${year} you completed ${recap.done} of ${recap.total} monthly goals${recap.perfect_months.length ? `, with ${recap.perfect_months.length} perfect month${recap.perfect_months.length === 1 ? "" : "s"}` : ""}.`}
					</div>
					<YearRecapView recap={recap} onPickMonth={(m) => go({ month: m, view: "months" })} />
				</>
			) : (
				<>
					{yearDone && recap.total > 0 && (
						<button
							type="button"
							onClick={() => go({ view: "recap" })}
							className="animate-rise flex w-full items-center gap-3 rounded-xl bg-gradient-to-r from-primary/12 to-amber-500/10 px-4 py-3 text-left text-sm ring-1 ring-primary/15 outline-none hover:ring-primary/30 focus-visible:ring-3 focus-visible:ring-ring/50"
						>
							<PartyPopper className="size-5 shrink-0 text-primary" aria-hidden />
							<span className="flex-1">
								<span className="font-semibold">Your {year} recap is ready.</span> You've completed {recap.done} of {recap.total} goals so far.
							</span>
							<ChevronRight className="size-4 text-muted-foreground" aria-hidden />
						</button>
					)}

					<nav aria-label={`Months of ${year}`} className="grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-12">
						{recap.months.map((m) => {
							const isSel = m.month === selected;
							return (
								<button
									key={m.month}
									type="button"
									aria-pressed={isSel}
									aria-label={`${monthName(m.month)}: ${m.total ? `${m.done} of ${m.total} done` : "no goals"}`}
									onClick={() => go({ month: m.month })}
									className={cn(
										"relative grid gap-1.5 rounded-xl border bg-card px-2.5 py-2 text-left outline-none transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50",
										isSel && "border-primary bg-primary/5 ring-1 ring-primary",
										!m.started && !isSel && "opacity-60",
									)}
								>
									<span className="flex items-center gap-1 text-xs font-semibold">
										{monthName(m.month, "short")}
										{m.month === currentMonth && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
									</span>
									<span className="text-[11px] text-muted-foreground tabular-nums">{m.total ? `${m.done}/${m.total}` : "–"}</span>
									<span className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
										<span className={cn("block h-full rounded-full", m.total && m.done === m.total ? "bg-emerald-500" : "bg-primary")} style={{ width: `${(m.rate ?? 0) * 100}%` }} />
									</span>
								</button>
							);
						})}
					</nav>

					<div className="grid gap-4 md:gap-5 lg:grid-cols-5">
						<Card className="lg:col-span-3">
							<CardHeader>
								<CardTitle>
									{monthName(selected)} {year}
								</CardTitle>
								<CardDescription>
									{entry?.goals.length
										? `${entry.goals.filter((g) => g.done_at).length} of ${entry.goals.length} done${selected < currentMonth ? " · this month has ended" : selected === currentMonth ? " · this month" : ""}`
										: selected < currentMonth
											? "This month has ended. You can still add what you did."
											: "Plan what you want to get done."}
								</CardDescription>
							</CardHeader>
							<CardContent>
								<GoalChecklist
									key={selected}
									period={monthName(selected)}
									goals={entry?.goals ?? []}
									moveOnLabel="Move to next month"
									placeholder="Run a 10K, read two books…"
									emptyText={`No goals for ${monthName(selected)} yet. Add two or three things you want to get done.`}
									detail={(g) =>
										g.steps && (
											<a href={href("/weeks")} className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums hover:text-foreground">
												{g.steps.done}/{g.steps.total} weekly {g.steps.total === 1 ? "step" : "steps"}
											</a>
										)
									}
									onAdd={(title: string, area: Area) =>
										createMonthGoal({ month: selected, title, area }).then(load, (e: Error) => {
											toast.error(e.message);
											throw e;
										})
									}
									onToggle={toggle}
									onMoveOn={(g) => {
										const to = nextMonth(g.month);
										patchGoal(g.id, () => null);
										updateMonthGoal(g.id, { month: to }).then(() => {
											toast.success(`Moved to ${monthName(to)}${to.startsWith(`${year}-`) ? "" : ` ${to.slice(0, 4)}`}`);
											load();
										}, fail);
									}}
									onDelete={(g) => {
										patchGoal(g.id, () => null);
										deleteMonthGoal(g.id).then(() => toast.success("Goal deleted"), fail);
									}}
								/>
							</CardContent>
						</Card>
						<HighlightCard key={selected} month={selected} initial={entry?.highlight ?? ""} onSaved={load} />
					</div>
				</>
			)}
		</div>
	);
}

function HighlightCard({ month, initial, onSaved }: { month: string; initial: string; onSaved: () => void }) {
	const [text, setText] = useState(initial);
	const [saving, setSaving] = useState(false);
	useEffect(() => setText(initial), [initial]);
	const dirty = text.trim() !== initial.trim();
	const save = async () => {
		setSaving(true);
		try {
			await saveHighlight(month, text.trim());
			toast.success(text.trim() ? "Highlight saved" : "Highlight cleared");
			onSaved();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setSaving(false);
		}
	};
	return (
		<Card className="lg:col-span-2">
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Sparkles className="size-4 text-amber-500" aria-hidden /> Highlight
				</CardTitle>
				<CardDescription>The moment that defined {monthName(month)}. It shows up in your year recap.</CardDescription>
			</CardHeader>
			<CardContent>
				<form
					className="grid gap-3"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<Field className="grid gap-1.5">
						<FieldLabel className={cn(labelClass, "sr-only")}>Highlight of {monthName(month)}</FieldLabel>
						<Textarea
							value={text}
							onChange={(e) => setText(e.currentTarget.value)}
							rows={4}
							maxLength={1000}
							placeholder="Finished my first half marathon…"
							className="min-h-24 w-full resize-y rounded-lg border border-input bg-transparent px-2.5 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
						/>
						<FieldDescription className="text-xs text-muted-foreground">{text.length}/1000</FieldDescription>
					</Field>
					<Button type="submit" size="sm" className="justify-self-end" disabled={!dirty || saving}>
						Save highlight
					</Button>
				</form>
			</CardContent>
		</Card>
	);
}
