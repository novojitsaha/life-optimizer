// A month of days as a grid (habit history, calendar month view, date picker).
import { Pressable, Text, View } from "react-native";
import { addDays, addMonths, weekStart } from "@/lib/dates";
import { Icon, Txt, useColors } from "@/ui";
import type { ReactNode } from "react";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const monthTitle = (month: string) => new Date(`${month.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

/** The 6 weeks shown for `month` (any date in it). */
export function monthCells(month: string, startsOn: "monday" | "sunday" = "monday"): string[] {
	const first = weekStart(`${month.slice(0, 7)}-01`, startsOn);
	return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

export function MonthGrid({
	month,
	onMonthChange,
	today,
	onPressDay,
	dayStyle,
	renderBelow,
	startsOn = "monday",
	cellHeight = 44,
}: {
	month: string;
	onMonthChange: (month: string) => void;
	today: string;
	onPressDay?: (date: string) => void;
	/** Background / text colour / disabled per day. */
	dayStyle?: (date: string) => { bg?: string; fg?: string; disabled?: boolean; strike?: boolean; selected?: boolean };
	/** Extra content under the day number (dots, rings). */
	renderBelow?: (date: string) => ReactNode;
	startsOn?: "monday" | "sunday";
	cellHeight?: number;
}) {
	const c = useColors();
	const cells = monthCells(month, startsOn);
	const ym = month.slice(0, 7);
	const names = startsOn === "sunday" ? ["Sun", ...WEEKDAYS.slice(0, 6)] : WEEKDAYS;
	// Drop a 6th week that is entirely next month.
	const weeks = cells[35].slice(0, 7) !== ym ? 5 : 6;
	return (
		<View style={{ gap: 6 }}>
			<View style={{ flexDirection: "row", alignItems: "center" }}>
				<Pressable accessibilityLabel="Previous month" onPress={() => onMonthChange(addMonths(`${ym}-01`, -1))} hitSlop={10} style={{ padding: 6 }}>
					<Icon ios="chevron.left" android="chevron_left" color={c.primary} />
				</Pressable>
				<Txt variant="heading" style={{ flex: 1, textAlign: "center" }}>
					{monthTitle(month)}
				</Txt>
				<Pressable accessibilityLabel="Next month" onPress={() => onMonthChange(addMonths(`${ym}-01`, 1))} hitSlop={10} style={{ padding: 6 }}>
					<Icon ios="chevron.right" android="chevron_right" color={c.primary} />
				</Pressable>
			</View>
			<View style={{ flexDirection: "row" }}>
				{names.map((n) => (
					<Text key={n} style={{ flex: 1, textAlign: "center", fontSize: 11, color: c.mutedForeground }}>
						{n}
					</Text>
				))}
			</View>
			{Array.from({ length: weeks }, (_, w) => (
				<View key={w} style={{ flexDirection: "row" }}>
					{cells.slice(w * 7, w * 7 + 7).map((d) => {
						const s = dayStyle?.(d) ?? {};
						const outside = d.slice(0, 7) !== ym;
						return (
							<Pressable
								key={d}
								accessibilityLabel={d}
								accessibilityState={{ disabled: s.disabled, selected: s.selected }}
								disabled={s.disabled || !onPressDay}
								onPress={() => onPressDay?.(d)}
								style={({ pressed }) => ({ flex: 1, height: cellHeight, alignItems: "center", justifyContent: "flex-start", paddingTop: 4, opacity: pressed ? 0.6 : 1 })}
							>
								<View
									style={{
										width: 32,
										height: 28,
										borderRadius: 8,
										alignItems: "center",
										justifyContent: "center",
										backgroundColor: s.selected ? c.primary : s.bg,
										borderWidth: d === today ? 1 : 0,
										borderColor: c.primary,
									}}
								>
									<Text
										style={{
											fontSize: 14,
											fontVariant: ["tabular-nums"],
											color: s.selected ? c.primaryForeground : s.fg ?? (outside || s.disabled ? `${c.mutedForeground}80` : c.foreground),
											textDecorationLine: s.strike ? "line-through" : "none",
										}}
									>
										{Number(d.slice(8))}
									</Text>
								</View>
								{renderBelow?.(d)}
							</Pressable>
						);
					})}
				</View>
			))}
		</View>
	);
}
