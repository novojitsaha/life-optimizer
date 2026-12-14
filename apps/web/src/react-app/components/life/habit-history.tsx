// A habit's history as a month calendar: pick a past day to tick it, pick it
// again to clear it. Days are coloured by what was logged.
import { Calendar, CalendarDay, CalendarGrid, CalendarHeading, CalendarNext, CalendarPrevious, CalendarWeekday, CalendarWeekdays, CalendarWeeks } from "@ui-sdk/react/calendar";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { HabitLog, HabitWithStats } from "@life-optimizer/shared/life";
import { clearHabitLog, getHabitLogs, setHabitLog } from "@/api";
import { cn } from "@/lib/utils";
import { Button, dialogBackdropClass, dialogContentClass } from "./ui";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function HabitHistory({ habit, today, open, onOpenChange, onChanged }: { habit: HabitWithStats; today: string; open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
	const [logs, setLogs] = useState<Map<string, HabitLog>>(new Map());
	const load = useCallback(() => {
		getHabitLogs(habit.id, addDays(today, -400), today).then((l) => setLogs(new Map(l.map((x) => [x.date, x]))), (e: Error) => toast.error(e.message));
	}, [habit.id, today]);
	useEffect(() => {
		if (open) load();
	}, [open, load]);

	const done = useMemo(() => [...logs.values()].filter((l) => l.status === "done" && l.count >= habit.target_count).map((l) => l.date).sort(), [logs, habit.target_count]);
	const avoid = habit.kind === "avoid";

	const change = async (next: string[]) => {
		const before = new Set(done);
		const after = new Set(next);
		const added = next.filter((d) => !before.has(d));
		const removed = done.filter((d) => !after.has(d));
		try {
			for (const d of added) await setHabitLog(habit.id, d, { status: "done" });
			for (const d of removed) await clearHabitLog(habit.id, d);
			load();
			onChanged();
		} catch (e) {
			toast.error((e as Error).message);
		}
	};

	return (
		<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={dialogContentClass}>
				<div>
					<DialogTitle className="text-lg font-semibold">{habit.name}: history</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">
						Choose a day to mark it {avoid ? "clean" : "done"}, or choose a marked day to clear it.
					</DialogDescription>
				</div>
				<Calendar
					mode="multiple"
					value={done}
					onValueChange={(v) => void change(v as string[])}
					today={today}
					weekStartsOn={1}
					unavailable={[{ after: today }, { before: habit.start_date }]}
					className="grid gap-2"
				>
					<div className="flex items-center justify-between">
						<CalendarPrevious render={<Button variant="ghost" size="icon-sm" />} aria-label="Previous month">
							<ChevronLeft aria-hidden="true" />
						</CalendarPrevious>
						<CalendarHeading className="text-sm font-medium" />
						<CalendarNext render={<Button variant="ghost" size="icon-sm" />} aria-label="Next month">
							<ChevronRight aria-hidden="true" />
						</CalendarNext>
					</div>
					<CalendarGrid className="w-full border-collapse">
						<CalendarWeekdays>{(i) => <CalendarWeekday index={i} className="pb-1 text-xs font-normal text-muted-foreground" />}</CalendarWeekdays>
						<CalendarWeeks>
							{(cell) => (
								<CalendarDay
									value={cell.date}
									className={cn(
										"relative mx-auto flex size-9 items-center justify-center rounded-lg text-sm tabular-nums outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50",
										"data-outside:text-muted-foreground/40 data-unavailable:cursor-default data-unavailable:text-muted-foreground/40 data-unavailable:hover:bg-transparent",
										"data-selected:bg-emerald-500/20 data-selected:font-medium data-selected:text-emerald-800 dark:data-selected:text-emerald-200",
										"data-today:ring-1 data-today:ring-primary",
										logs.get(cell.date)?.status === "missed" && "bg-destructive/15 text-destructive",
										logs.get(cell.date)?.status === "skipped" && "bg-muted text-muted-foreground line-through",
									)}
								/>
							)}
						</CalendarWeeks>
					</CalendarGrid>
				</Calendar>
				<div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
					<span className="flex items-center gap-1">
						<span aria-hidden="true" className="size-3 rounded bg-emerald-500/30" /> {avoid ? "Clean" : "Done"}
					</span>
					<span className="flex items-center gap-1">
						<span aria-hidden="true" className="size-3 rounded bg-destructive/20" /> {avoid ? "Slipped" : "Missed"}
					</span>
					<span className="flex items-center gap-1">
						<span aria-hidden="true" className="size-3 rounded bg-muted" /> Excused
					</span>
					<span className="ml-auto">
						Best streak: {habit.stats.best_streak} {habit.stats.streak_unit}s
					</span>
				</div>
				<div className="flex justify-end">
					<DialogClose render={<Button variant="outline" />}>Close</DialogClose>
				</div>
			</DialogContent>
		</Dialog>
	);
}
