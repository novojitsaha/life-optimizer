// The personal calendar: month, week and day views of your own events,
// repeating events and imported Google calendars, with a ring on each day for
// the habits done.
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import type { HabitDaySummary, Occurrence } from "@life-optimizer/shared/life";
import { getHabitDays, getLifeSettings, listEvents } from "@/lib/api";
import { addDays, addMonths, monthStart, shortDate, toWall, weekStart } from "@/lib/dates";
import { useLoad } from "@/lib/use-load";
import { EventEditor } from "@/components/event-editor";
import { MonthGrid } from "@/components/month-grid";
import { HeaderButton } from "@/components/nav";
import { Button, Card, Dot, HStack, Icon, Loaded, Screen, Segmented, Txt, VStack, useColors } from "@/ui";
import { Ring } from "@/ui/charts";
import { useOnChange } from "@/lib/use-on-change";

type ViewMode = "month" | "week" | "day";

function daysOf(o: Occurrence, tz: string): string[] {
	if (!o.all_day) return [toWall(o.start, tz).slice(0, 10)];
	const out: string[] = [];
	for (let d = o.start; d < o.end && out.length < 62; d = addDays(d, 1)) out.push(d);
	return out;
}
const timeOf = (o: Occurrence, tz: string) => (o.all_day ? "All day" : `${toWall(o.start, tz).slice(11)}–${toWall(o.end, tz).slice(11)}`);
const keyOf = (o: Occurrence) => `${o.event_id}|${o.occurrence_date}`;

export default function CalendarScreen() {
	const c = useColors();
	const params = useLocalSearchParams<{ date?: string; view?: string }>();
	const settings = useLoad(() => getLifeSettings(), []);
	const [view, setView] = useState<ViewMode>("month");
	const [date, setDate] = useState<string | null>(null);
	const [editing, setEditing] = useState<{ occurrence: Occurrence | null; date: string } | null>(null);
	const syncParams = () => {
		if (params.date) setDate(params.date);
		if (params.view === "day" || params.view === "week" || params.view === "month") setView(params.view);
	};
	useOnChange([params.date, params.view], syncParams);
	const today = settings.data?.today ?? null;
	const startsOn = settings.data?.week_start ?? "monday";
	const current = date ?? today;

	const range = useMemo(() => {
		if (!current) return null;
		if (view === "day") return { from: current, to: current };
		if (view === "week") {
			const from = weekStart(current, startsOn);
			return { from, to: addDays(from, 6) };
		}
		const from = weekStart(monthStart(current), startsOn);
		return { from, to: addDays(from, 41) };
	}, [current, view, startsOn]);

	const data = useLoad(async () => {
		if (!range) return null;
		const [ev, habits] = await Promise.all([listEvents(range.from, range.to), getHabitDays(range.from, range.to).catch(() => [] as HabitDaySummary[])]);
		return { tz: ev.timezone, events: ev.occurrences, habits: new Map(habits.map((h) => [h.date, h])) };
	}, [range?.from, range?.to]);

	const tz = data.data?.tz ?? settings.data?.timezone ?? "UTC";
	const byDay = useMemo(() => {
		const m = new Map<string, Occurrence[]>();
		for (const o of data.data?.events ?? []) for (const d of daysOf(o, tz)) m.set(d, [...(m.get(d) ?? []), o]);
		return m;
	}, [data.data, tz]);

	const step = (n: number) => void (current && setDate(view === "month" ? addMonths(current, n) : addDays(current, view === "week" ? 7 * n : n)));
	const open = (o: Occurrence) => setEditing({ occurrence: o, date: o.occurrence_date });
	const add = (d: string) => setEditing({ occurrence: null, date: d });

	const title = !current
		? "Calendar"
		: view === "month"
			? new Date(`${current}T12:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })
			: view === "week" && range
				? `${shortDate(range.from, { day: "numeric", month: "short" })} – ${shortDate(range.to, { day: "numeric", month: "short" })}`
				: shortDate(current, { weekday: "short", day: "numeric", month: "short" });

	const ring = (d: string, size = 14) => {
		const s = data.data?.habits.get(d);
		return s && s.due ? <Ring value={s.done / s.due} size={size} /> : null;
	};

	const agenda = (d: string) => {
		const list = byDay.get(d) ?? [];
		const h = data.data?.habits.get(d);
		return (
			<Card style={{ gap: 8 }}>
				<Txt variant="heading">{d === today ? "Today" : shortDate(d, { weekday: "long", day: "numeric", month: "long" })}</Txt>
				<Pressable onPress={() => router.navigate("/today")}>
					<HStack gap={6}>
						{ring(d)}
						<Txt variant="small" muted>
							{h?.due ? `${h.done} of ${h.due} habits done` : "No habits due"}
						</Txt>
					</HStack>
				</Pressable>
				{list.length === 0 ? (
					<Txt variant="small" muted>
						Nothing planned. Add an event, or ask the chat to plan your day.
					</Txt>
				) : (
					list.map((o) => (
						<Pressable key={keyOf(o)} onPress={() => open(o)} style={({ pressed }) => ({ flexDirection: "row", gap: 10, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: pressed ? c.muted : o.all_day ? c.accent : c.card })}>
							<Txt variant="small" muted style={{ width: 92, fontVariant: ["tabular-nums"] }}>
								{timeOf(o, tz)}
							</Txt>
							<View style={{ flex: 1 }}>
								<HStack gap={6}>
									<Dot color={o.color ?? (o.read_only ? c.positive : c.primary)} />
									<Txt variant="label" style={{ flex: 1 }} numberOfLines={2}>
										{o.title}
									</Txt>
									{o.recurring && <Icon ios="repeat" android="repeat" size={12} color={c.mutedForeground} />}
								</HStack>
								{o.location && (
									<Txt variant="caption" muted numberOfLines={1}>
										{o.location}
									</Txt>
								)}
								{o.read_only && (
									<Txt variant="caption" muted>
										Google Calendar
									</Txt>
								)}
							</View>
						</Pressable>
					))
				)}
				<Button title="Add event" variant="secondary" small style={{ alignSelf: "flex-start" }} onPress={() => add(d)} />
			</Card>
		);
	};

	return (
		<>
			<Stack.Screen
				options={{
					title,
					headerRight: () => (
						<HStack gap={14}>
							<HeaderButton ios="calendar.badge.plus" android="event_upcoming" label="Imported calendars" onPress={() => router.push("/calendar/sources")} />
							<HeaderButton ios="plus" android="add" label="New event" onPress={() => current && add(current)} />
						</HStack>
					),
				}}
			/>
			<Screen onRefresh={data.refresh} refreshing={data.refreshing}>
				<Segmented
					value={view}
					onChange={setView}
					options={[
						{ value: "month", label: "Month" },
						{ value: "week", label: "Week" },
						{ value: "day", label: "Day" },
					]}
				/>
				<HStack>
					<Button title="‹" variant="secondary" small onPress={() => step(-1)} />
					<View style={{ flex: 1 }} />
					<Button title="Today" variant="secondary" small disabled={!today || current === today} onPress={() => setDate(null)} />
					<View style={{ flex: 1 }} />
					<Button title="›" variant="secondary" small onPress={() => step(1)} />
				</HStack>
				<Loaded load={settings}>
					{() =>
						!current || !range ? null : view === "month" ? (
							<VStack>
								<Card>
									<MonthGrid
										month={current}
										onMonthChange={(m) => setDate(m)}
										today={today ?? ""}
										startsOn={startsOn}
										cellHeight={54}
										onPressDay={(d) => setDate(d)}
										dayStyle={(d) => ({ selected: d === current })}
										renderBelow={(d) => (
											<View style={{ flexDirection: "row", alignItems: "center", gap: 2, marginTop: 3, height: 14 }}>
												{(byDay.get(d) ?? []).slice(0, 3).map((o) => (
													<Dot key={keyOf(o)} color={o.color ?? (o.read_only ? c.positive : c.primary)} size={5} />
												))}
												{ring(d, 11)}
											</View>
										)}
									/>
								</Card>
								{agenda(current)}
							</VStack>
						) : view === "week" ? (
							<VStack gap={8}>
								{Array.from({ length: 7 }, (_, i) => addDays(range.from, i)).map((d) => (
									<Card key={d} style={{ gap: 6, borderColor: d === today ? c.primary : c.border }}>
										<HStack>
											<Pressable onPress={() => (setDate(d), setView("day"))} style={{ flex: 1 }}>
												<Txt variant="label" tone={d === today ? "primary" : undefined}>
													{shortDate(d)}
												</Txt>
											</Pressable>
											{ring(d, 16)}
											<Pressable accessibilityLabel={`Add event on ${shortDate(d)}`} onPress={() => add(d)} hitSlop={8}>
												<Icon ios="plus.circle" android="add_circle" size={18} color={c.primary} />
											</Pressable>
										</HStack>
										{(byDay.get(d) ?? []).map((o) => (
											<Pressable key={keyOf(o)} onPress={() => open(o)}>
												<HStack gap={6}>
													<Dot color={o.color ?? (o.read_only ? c.positive : c.primary)} size={6} />
													{!o.all_day && (
														<Txt variant="caption" muted style={{ fontVariant: ["tabular-nums"] }}>
															{toWall(o.start, tz).slice(11)}
														</Txt>
													)}
													<Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>
														{o.title}
													</Txt>
												</HStack>
											</Pressable>
										))}
									</Card>
								))}
							</VStack>
						) : (
							agenda(current)
						)
					}
				</Loaded>
			</Screen>
			<EventEditor open={!!editing} onClose={() => setEditing(null)} occurrence={editing?.occurrence ?? null} defaultDate={editing?.date ?? current ?? ""} today={today ?? ""} tz={tz} onSaved={() => void data.reload()} />
		</>
	);
}
