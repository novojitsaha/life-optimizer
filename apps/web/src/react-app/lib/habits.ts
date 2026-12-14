import { toast } from "sonner";
import type { DayState, HabitWithStats } from "@life-optimizer/shared/life";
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
