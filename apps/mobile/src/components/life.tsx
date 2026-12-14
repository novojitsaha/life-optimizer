// Habit and goal building blocks shared by Today, Habits and Goals.
import { Alert, Pressable, Text, View } from "react-native";
import type { DayState, HabitLogStatus, HabitWithStats, Occurrence } from "@life-optimizer/shared/life";
import { clearHabitLog, setHabitLog } from "@/lib/api";
import { toWall } from "@/lib/dates";
import { showError, tick } from "@/lib/notify";
import { Badge, Icon, Txt, useColors } from "@/ui";

export type HabitChange = { status: HabitLogStatus; count?: number } | null;

export const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

export function eventTime(o: Occurrence, tz: string): string {
	if (o.all_day) return "All day";
	return `${toWall(o.start, tz).slice(11)}–${toWall(o.end, tz).slice(11)}`;
}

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
		showError(e);
		return false;
	}
}

export function streakText(h: HabitWithStats): string {
	const n = h.stats.current_streak;
	return `${n} ${h.stats.streak_unit}${n === 1 ? "" : "s"}`;
}

export function StreakText({ habit }: { habit: HabitWithStats }) {
	const c = useColors();
	const n = habit.stats.current_streak;
	return (
		<Text style={{ fontSize: 12, color: n > 0 ? (c.dark ? "#fb923c" : "#ea580c") : c.mutedForeground, fontVariant: ["tabular-nums"] }}>
			🔥 {streakText(habit)}
		</Text>
	);
}

function Toggle({ label, on, onPress, tone, disabled }: { label: string; on: boolean; onPress: () => void; tone: "positive" | "negative"; disabled?: boolean }) {
	const c = useColors();
	const color = c[tone];
	return (
		<Pressable
			accessibilityRole="togglebutton"
			accessibilityState={{ checked: on, disabled }}
			disabled={disabled}
			onPress={() => {
				tick();
				onPress();
			}}
			style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, height: 34, borderRadius: 9, borderWidth: 1, borderColor: on ? color : c.border, backgroundColor: on ? `${color}22` : c.card, opacity: disabled ? 0.45 : 1 }}
		>
			<Icon ios={tone === "positive" ? "checkmark" : "xmark"} android={tone === "positive" ? "check" : "close"} size={13} color={on ? color : c.mutedForeground} />
			<Text style={{ color: on ? color : c.foreground, fontWeight: "500", fontSize: 13 }}>{label}</Text>
		</Pressable>
	);
}

/** Tick a habit for one day: Done toggle, Clean/Slipped for avoid habits, a counter for count habits; long-press / ⋯ for more. */
export function HabitCheck({ habit, state, count, onChange, disabled }: { habit: HabitWithStats; state: DayState; count: number; onChange: (c: HabitChange) => void; disabled?: boolean }) {
	const c = useColors();
	const more = () =>
		Alert.alert(habit.name, undefined, [
			{ text: "Excuse this day", onPress: () => onChange({ status: "skipped", count: 0 }) },
			...(habit.kind === "build" ? [{ text: "Mark missed", onPress: () => onChange({ status: "missed", count: 0 }) }] : []),
			{ text: "Clear", onPress: () => onChange(null) },
			{ text: "Cancel", style: "cancel" as const },
		]);
	let control;
	if (habit.kind === "avoid") {
		control = (
			<>
				<Toggle label="Clean" tone="positive" on={state === "done"} disabled={disabled} onPress={() => onChange(state === "done" ? null : { status: "done" })} />
				<Toggle label="Slipped" tone="negative" on={state === "missed"} disabled={disabled} onPress={() => onChange(state === "missed" ? null : { status: "missed" })} />
			</>
		);
	} else if (habit.target_count > 1) {
		const set = (n: number) => {
			tick();
			onChange(n > 0 ? { status: "done", count: n } : null);
		};
		control = (
			<View style={{ flexDirection: "row", alignItems: "center", height: 34, borderRadius: 9, borderWidth: 1, borderColor: state === "done" ? c.positive : c.border, backgroundColor: state === "done" ? `${c.positive}18` : c.card, opacity: disabled ? 0.45 : 1 }}>
				<Pressable accessibilityLabel={`One less for ${habit.name}`} disabled={disabled || count <= 0} onPress={() => set(count - 1)} style={{ width: 34, alignItems: "center" }}>
					<Icon ios="minus" android="remove" size={13} />
				</Pressable>
				<Text style={{ minWidth: 26, textAlign: "center", color: c.foreground, fontVariant: ["tabular-nums"] }}>{count}</Text>
				<Pressable accessibilityLabel={`One more for ${habit.name}`} disabled={disabled} onPress={() => set(count + 1)} style={{ width: 34, alignItems: "center" }}>
					<Icon ios="plus" android="add" size={13} />
				</Pressable>
			</View>
		);
	} else {
		control = <Toggle label="Done" tone="positive" on={state === "done"} disabled={disabled} onPress={() => onChange(state === "done" ? null : { status: "done" })} />;
	}
	return (
		<View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
			{control}
			<Pressable accessibilityLabel={`More for ${habit.name}`} disabled={disabled} onPress={more} hitSlop={8} style={{ padding: 4, opacity: disabled ? 0.4 : 1 }}>
				<Icon ios="ellipsis" android="more_horiz" size={16} color={c.mutedForeground} />
			</Pressable>
		</View>
	);
}

const STATE_WORD: Record<DayState, string> = { done: "done", partial: "partly done", missed: "missed", unlogged: "not ticked", skipped: "excused", open: "open", not_due: "not due" };

/** The last 7 days as small squares. */
export function WeekStrip({ habit }: { habit: HabitWithStats }) {
	const c = useColors();
	const color = (s: DayState) =>
		({ done: c.positive, partial: `${c.positive}66`, missed: `${c.destructive}b0`, unlogged: `${c.destructive}40`, skipped: `${c.mutedForeground}50`, open: "transparent", not_due: c.muted })[s];
	const word = (s: DayState) => (habit.kind === "avoid" && s === "missed" ? "slipped" : habit.kind === "avoid" && s === "done" ? "clean" : STATE_WORD[s]);
	return (
		<View accessible accessibilityLabel={habit.stats.last_7.map((d) => `${d.date}: ${word(d.state)}`).join(", ")} style={{ flexDirection: "row", gap: 3 }}>
			{habit.stats.last_7.map((d) => (
				<View key={d.date} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: color(d.state), borderWidth: d.state === "open" ? 1 : 0, borderColor: c.border }} />
			))}
		</View>
	);
}

const PACE_LABEL = { ahead: "Ahead", on_track: "On track", behind: "Behind", achieved: "Achieved" } as const;

export function PaceBadge({ pace }: { pace: keyof typeof PACE_LABEL | null }) {
	if (!pace) return null;
	return <Badge tone={pace === "behind" ? "negative" : pace === "achieved" || pace === "ahead" ? "positive" : "neutral"}>{PACE_LABEL[pace]}</Badge>;
}

export function goalValueText(g: { progress: { current: number | null }; target_value: number | null; unit: string | null }): string {
	if (g.progress.current === null || g.target_value === null) return "No progress logged";
	return `${Math.round(g.progress.current * 10) / 10} of ${g.target_value}${g.unit ? (g.unit === "%" ? "%" : ` ${g.unit}`) : ""}`;
}

export { Txt };
