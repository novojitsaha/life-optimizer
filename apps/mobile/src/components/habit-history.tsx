// A habit's history as a month calendar: tap a past day to tick it, tap a
// ticked day to clear it.
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { HabitLog, HabitWithStats } from "@life-optimizer/shared/life";
import { clearHabitLog, getHabitLogs, setHabitLog } from "@/lib/api";
import { addDays } from "@/lib/dates";
import { showError, tick } from "@/lib/notify";
import { Card, Dot, HStack, Sheet, Txt, useColors } from "@/ui";
import { MonthGrid } from "./month-grid";
import { useOnChange } from "@/lib/use-on-change";

export function HabitHistory({ habit, today, onClose, onChanged }: { habit: HabitWithStats | null; today: string; onClose: () => void; onChanged: () => void }) {
	const c = useColors();
	const [logs, setLogs] = useState<Map<string, HabitLog>>(new Map());
	const [month, setMonth] = useState(today);
	const load = useCallback(() => {
		if (!habit) return;
		getHabitLogs(habit.id, addDays(today, -400), today).then((l) => setLogs(new Map(l.map((x) => [x.date, x]))), showError);
	}, [habit, today]);
	useOnChange([today], () => setMonth(today));
	useEffect(load, [load]);
	if (!habit) return null;
	const avoid = habit.kind === "avoid";

	const toggle = async (d: string) => {
		tick();
		const l = logs.get(d);
		const done = l?.status === "done" && l.count >= habit.target_count;
		try {
			if (done) await clearHabitLog(habit.id, d);
			else await setHabitLog(habit.id, d, { status: "done" });
			load();
			onChanged();
		} catch (e) {
			showError(e);
		}
	};

	return (
		<Sheet visible title={`${habit.name}: history`} onClose={onClose}>
			<Txt variant="small" muted>
				Tap a day to mark it {avoid ? "clean" : "done"}, or tap a marked day to clear it.
			</Txt>
			<Card>
				<MonthGrid
					month={month}
					onMonthChange={setMonth}
					today={today}
					onPressDay={(d) => void toggle(d)}
					dayStyle={(d) => {
						const l = logs.get(d);
						const disabled = d > today || d < habit.start_date;
						if (l?.status === "done" && l.count >= habit.target_count) return { bg: `${c.positive}33`, fg: c.positive, disabled };
						if (l?.status === "missed") return { bg: `${c.destructive}26`, fg: c.destructive, disabled };
						if (l?.status === "skipped") return { bg: c.muted, strike: true, disabled };
						return { disabled };
					}}
				/>
			</Card>
			<HStack gap={14} wrap>
				<HStack gap={4}>
					<Dot color={`${c.positive}55`} size={12} />
					<Txt variant="caption" muted>
						{avoid ? "Clean" : "Done"}
					</Txt>
				</HStack>
				<HStack gap={4}>
					<Dot color={`${c.destructive}40`} size={12} />
					<Txt variant="caption" muted>
						{avoid ? "Slipped" : "Missed"}
					</Txt>
				</HStack>
				<HStack gap={4}>
					<Dot color={c.muted} size={12} />
					<Txt variant="caption" muted>
						Excused
					</Txt>
				</HStack>
				<View style={{ flex: 1 }} />
				<Txt variant="caption" muted>
					Best streak: {habit.stats.best_streak} {habit.stats.streak_unit}s
				</Txt>
			</HStack>
		</Sheet>
	);
}
