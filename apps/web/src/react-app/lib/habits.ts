import { toast } from "sonner";
import type { DayState, HabitDaySummary, HabitWithStats } from "@life-optimizer/shared/life";
import { clearHabitLog, setHabitLog } from "@/api";
import type { HabitChange } from "@/components/life/habit-check";

/** The state a change shows right away, before the server answers. */
export function optimistic(h: HabitWithStats, c: HabitChange): HabitWithStats {
	const today: DayState = !c ? "open" : c.status === "done" ? ((c.count ?? h.target_count) >= h.target_count ? "done" : "open") : c.status;
	return { ...h, stats: { ...h.stats, today, today_count: c?.status === "done" ? (c.count ?? h.target_count) : 0 } };
}

export async function saveHabitChange(h: HabitWithStats, date: string, c: HabitChange): Promise<boolean> {
	try {
		if (c) await setHabitLog(h.id, date, c);
		else await clearHabitLog(h.id, date);
		return true;
	} catch (e) {
		toast.error((e as Error).message);
		return false;
	}
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function scheduleText(h: HabitWithStats): string {
	if (h.schedule === "per_week") return `${h.per_week}× a week`;
	if (h.schedule === "weekdays") return DAYS.filter((_, i) => ((h.weekdays ?? 127) >> i) & 1).join(", ");
	return "Every day";
}

export function completion(days: HabitDaySummary[]) {
	const due = days.reduce((n, d) => n + d.due, 0);
	const done = days.reduce((n, d) => n + d.done, 0);
	return { done, due, rate: due ? Math.round(100 * done / due) + "%" : "—" };
}

export function needsCheckIn(h: HabitWithStats) {
	return h.stats.due_today && h.stats.today === "open" &&
		(h.stats.week_done === null || h.per_week === null || h.stats.week_done < h.per_week);
}
