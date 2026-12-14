// Every habit with its streaks, rates and last 7 days. Add, edit, archive,
// and open a habit's history to tick past days.
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Ellipsis, Flame, Plus, Sparkles } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { HabitWithStats } from "@life-optimizer/shared/life";
import { deleteHabit, listHabits, updateHabit } from "@/api";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { HabitCheck, StreakBadge, WeekStrip, type HabitChange } from "@/components/life/habit-check";
import { HabitForm } from "@/components/life/habit-form";
import { HabitHistory } from "@/components/life/habit-history";
import { Button, menuItemClass, popupClass } from "@/components/life/ui";
import { percent } from "@/format";
import { optimistic, saveHabitChange } from "@/lib/habits";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function scheduleText(h: HabitWithStats): string {
	if (h.schedule === "per_week") return `${h.per_week}× a week`;
	if (h.schedule === "weekdays") return DAYS.filter((_, i) => ((h.weekdays ?? 127) >> i) & 1).join(", ");
	return "Every day";
}

export function Habits() {
	const [data, setData] = useState<{ today: string; habits: HabitWithStats[] } | null>(null);
	const [showArchived, setShowArchived] = useState(false);
	const [editing, setEditing] = useState<HabitWithStats | null | "new">(null);
	const [history, setHistory] = useState<HabitWithStats | null>(null);
	const load = useCallback(() => {
		listHabits(showArchived).then(setData, (e: Error) => toast.error(e.message));
	}, [showArchived]);
	useEffect(load, [load]);

	const change = async (h: HabitWithStats, c: HabitChange) => {
		if (!data) return;
		setData({ ...data, habits: data.habits.map((x) => (x.id === h.id ? optimistic(x, c) : x)) });
		await saveHabitChange(h, data.today, c);
		load();
	};

	const action = async (h: HabitWithStats, v: unknown) => {
		try {
			if (v === "edit") setEditing(h);
			else if (v === "history") setHistory(h);
			else if (v === "archive") {
				await updateHabit(h.id, { archived: !h.archived_at });
				toast.success(h.archived_at ? `"${h.name}" is back` : `"${h.name}" archived; its history is kept`);
				load();
			} else if (v === "delete") {
				const r = await deleteHabit(h.id);
				toast.success(r.result === "deleted" ? `"${h.name}" deleted` : `"${h.name}" has history, so it was archived instead`);
				load();
			}
		} catch (e) {
			toast.error((e as Error).message);
		}
	};

	const active = data?.habits.filter((h) => !h.archived_at) ?? [];
	const archived = data?.habits.filter((h) => h.archived_at) ?? [];

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title="Habits" description="Build good habits and keep away from vices. Tick each day; a streak counts the due days in a row, and an unticked day breaks it once it's over." className="animate-none">
				<label className="flex items-center gap-2 text-sm text-muted-foreground">
					<Switch checked={showArchived} onCheckedChange={setShowArchived} className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-input outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-primary">
						<SwitchThumb className="block size-4 translate-x-0.5 rounded-full bg-background shadow transition-transform data-checked:translate-x-4.5" />
					</Switch>
					Show archived
				</label>
				<Button onClick={() => setEditing("new")}>
					<Plus /> Add habit
				</Button>
			</PageHeader>

			{!data ? (
				<div className="grid gap-4 md:grid-cols-2">
					<Skeleton className="h-36" />
					<Skeleton className="h-36" />
				</div>
			) : active.length + archived.length === 0 ? (
				<EmptyState icon={Sparkles} title="No habits yet" description="Add a habit to build (gym, reading) or a vice to avoid (sugar, late-night scrolling).">
					<Button onClick={() => setEditing("new")}>
						<Plus /> Add habit
					</Button>
				</EmptyState>
			) : (
				<div className="stagger grid gap-4 md:grid-cols-2 md:gap-5">
					{[...active, ...archived].map((h) => (
						<Card key={h.id} className={h.archived_at ? "opacity-60" : undefined}>
							<CardContent className="space-y-3">
								<div className="flex items-start gap-3">
									<div className="min-w-0 flex-1">
										<h2 className="flex flex-wrap items-center gap-2 font-semibold">
											{h.name}
											<Badge variant="outline" className="font-normal">
												{h.kind === "avoid" ? "avoid" : "build"}
											</Badge>
											{h.archived_at && <Badge variant="secondary">archived</Badge>}
										</h2>
										<p className="text-xs text-muted-foreground">
											{scheduleText(h)}
											{h.target_count > 1 && ` · ${h.target_count} ${h.unit ?? ""} a day`}
											{h.goal_title && ` · toward "${h.goal_title}"`}
										</p>
									</div>
									<Menu onAction={(v) => void action(h, v)}>
										<MenuTrigger aria-label={`Actions for ${h.name}`} className={buttonVariants({ variant: "ghost", size: "icon-sm" })}>
											<Ellipsis />
										</MenuTrigger>
										<MenuContent side="bottom" align="end" sideOffset={4} className={popupClass}>
											<MenuItem value="history" className={menuItemClass}>
												History
											</MenuItem>
											<MenuItem value="edit" className={menuItemClass}>
												Edit
											</MenuItem>
											<MenuItem value="archive" className={menuItemClass}>
												{h.archived_at ? "Unarchive" : "Archive"}
											</MenuItem>
											<MenuItem value="delete" className={menuItemClass} data-agent-confirm={`Deletes the habit "${h.name}" (archives it if it has history)`}>
												Delete
											</MenuItem>
										</MenuContent>
									</Menu>
								</div>
								<dl className="grid grid-cols-3 gap-2 text-sm">
									<div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
										<dt className="text-[11px] text-muted-foreground">Streak</dt>
										<dd>
											<StreakBadge habit={h} />
										</dd>
									</div>
									<div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
										<dt className="text-[11px] text-muted-foreground">Best</dt>
										<dd className="text-xs tabular-nums">
											{h.stats.best_streak} {h.stats.streak_unit}s
										</dd>
									</div>
									<div className="rounded-lg bg-muted/50 px-2.5 py-1.5">
										<dt className="text-[11px] text-muted-foreground">Last 30 days</dt>
										<dd className="text-xs tabular-nums">{h.stats.rate_30 === null ? "–" : percent(h.stats.rate_30)}</dd>
									</div>
								</dl>
								{h.kind === "avoid" && h.stats.days_since_last_slip !== null && (
									<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
										<Flame className="size-3.5" aria-hidden="true" />
										{h.stats.last_slip ? `${h.stats.days_since_last_slip} ${h.stats.days_since_last_slip === 1 ? "day" : "days"} since the last slip` : `No slips since ${h.start_date}`}
									</p>
								)}
								<div className="flex flex-wrap items-center justify-between gap-2">
									<WeekStrip habit={h} />
									{!h.archived_at && <HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(c) => void change(h, c)} />}
								</div>
							</CardContent>
						</Card>
					))}
				</div>
			)}
			<HabitForm open={editing !== null} onOpenChange={(o) => !o && setEditing(null)} habit={editing === "new" ? null : editing} onSaved={load} />
			{history && data && <HabitHistory habit={history} today={data.today} open onOpenChange={(o) => !o && setHistory(null)} onChanged={load} />}
		</div>
	);
}
