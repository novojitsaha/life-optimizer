// One day at a glance: tick the day's habits, see its events and the goals
// that need attention, and log the day's meals.
import { Stack, router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import type { DayOverviewResponse, HabitWithStats } from "@life-optimizer/shared/life";
import { createHabit, getToday } from "@/lib/api";
import { addDays } from "@/lib/dates";
import { useLoad } from "@/lib/use-load";
import { attempt } from "@/lib/notify";
import { HabitCheck, PaceBadge, StreakText, eventTime, goalValueText, longDate, optimistic, saveHabitChange, type HabitChange } from "@/components/life";
import { HabitForm } from "@/components/habit-form";
import { MealsToday } from "@/components/meals-today";
import { HeaderButton } from "@/components/nav";
import { goalHref } from "@/components/links";
import { Badge, Button, Card, Divider, HStack, Icon, ListRow, Loaded, Screen, Txt, VStack, useColors } from "@/ui";

const STARTERS = [
	{ name: "Read 20 minutes", kind: "build" as const, area: "learning" as const },
	{ name: "Move 30 minutes", kind: "build" as const, area: "fitness" as const },
	{ name: "No phone in bed", kind: "avoid" as const, area: "sleep" as const },
];

export default function TodayScreen() {
	const c = useColors();
	const [date, setDate] = useState<string | undefined>();
	const [adding, setAdding] = useState(false);
	const [version, setVersion] = useState(0);
	const day = useLoad(() => getToday(date), [date]);

	const change = async (d: DayOverviewResponse, h: HabitWithStats, ch: HabitChange) => {
		day.setData({ ...d, habits: d.habits.map((x) => (x.id === h.id ? optimistic(x, ch) : x)) });
		await saveHabitChange(h, d.date, ch);
		void day.reload();
	};
	const d = day.data;
	const title = d ? (d.is_today ? "Today" : longDate(d.date)) : "Today";

	return (
		<>
			<Stack.Screen
				options={{
					title,
					headerRight: () => <HeaderButton ios="plus" android="add" label="Add habit" onPress={() => setAdding(true)} />,
				}}
			/>
			<Screen
				onRefresh={() => {
					setVersion((v) => v + 1);
					void day.refresh();
				}}
				refreshing={day.refreshing}
			>
				<HStack>
					<Button title="‹" variant="secondary" small disabled={!d} onPress={() => d && setDate(addDays(d.date, -1))} />
					<View style={{ flex: 1, alignItems: "center" }}>
						<Txt variant="small" muted>
							{d ? (d.is_today ? longDate(d.date) : d.date > d.today ? "Upcoming" : "Past day") : ""}
						</Txt>
					</View>
					{d && !d.is_today && <Button title="Today" variant="secondary" small onPress={() => setDate(undefined)} />}
					<Button title="›" variant="secondary" small disabled={!d} onPress={() => d && setDate(addDays(d.date, 1))} />
				</HStack>
				<Loaded load={day}>
					{(d) => {
						const due = d.habits.filter((h) => h.stats.due_today);
						const other = d.habits.filter((h) => !h.stats.due_today);
						const doneCount = due.filter((h) => h.stats.today === "done").length;
						return (
							<VStack>
								<Card style={{ gap: 10 }}>
									<HStack>
										<Txt variant="heading">🔥 Habits</Txt>
										<View style={{ flex: 1 }} />
										<Button title="All habits" variant="ghost" small onPress={() => router.push("/today/habits")} />
									</HStack>
									<Txt variant="small" muted>
										{due.length ? `${doneCount} of ${due.length} done${d.is_today ? " so far" : ""}` : "Nothing due this day"}
									</Txt>
									{d.habits.length === 0 ? (
										<VStack gap={8}>
											<Txt variant="small" muted>
												Start with one small habit. You tick it off each day and build a streak.
											</Txt>
											<HStack wrap gap={6}>
												{STARTERS.map((s) => (
													<Button key={s.name} title={`+ ${s.name}`} variant="secondary" small onPress={() => attempt(() => createHabit(s)).then(() => day.reload())} />
												))}
												<Button title="+ Your own" small onPress={() => setAdding(true)} />
											</HStack>
										</VStack>
									) : (
										[...due, ...other].map((h, i) => (
											<View key={h.id} style={{ gap: 8 }}>
												{i > 0 && <Divider />}
												<HStack style={{ alignItems: "center" }}>
													<View style={{ flex: 1, minWidth: 0, gap: 2 }}>
														<HStack gap={6}>
															<Txt variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
																{h.name}
															</Txt>
															{h.kind === "avoid" && <Badge>avoid</Badge>}
														</HStack>
														<HStack gap={10} wrap>
															<StreakText habit={h} />
															{h.schedule === "per_week" && (
																<Txt variant="caption" muted>
																	{h.stats.week_done}/{h.per_week} this week
																</Txt>
															)}
															{h.target_count > 1 && (
																<Txt variant="caption" muted>
																	{h.stats.today_count}/{h.target_count} {h.unit ?? ""}
																</Txt>
															)}
															{!h.stats.due_today && (
																<Txt variant="caption" muted>
																	not due this day
																</Txt>
															)}
														</HStack>
													</View>
													<HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(ch) => void change(d, h, ch)} disabled={d.date > d.today} />
												</HStack>
											</View>
										))
									)}
								</Card>

								<MealsToday date={d.date} future={d.date > d.today} version={version} />

								<Card style={{ gap: 8 }}>
									<HStack>
										<Icon ios="calendar" android="calendar_month" size={15} color={c.primary} />
										<Txt variant="heading" style={{ flex: 1 }}>
											{d.is_today ? "Today's plan" : "Plan"}
										</Txt>
										<Button title="Open in calendar" variant="ghost" small onPress={() => router.navigate({ pathname: "/calendar", params: { date: d.date, view: "day" } })} />
									</HStack>
									{d.events.length === 0 ? (
										<Txt variant="small" muted>
											Nothing on the calendar. Ask the chat to plan something.
										</Txt>
									) : (
										d.events.map((e) => (
											<HStack key={`${e.event_id}|${e.occurrence_date}`} style={{ alignItems: "flex-start" }} gap={12}>
												<Txt variant="small" muted style={{ width: 92, fontVariant: ["tabular-nums"] }}>
													{eventTime(e, d.timezone)}
												</Txt>
												<View style={{ flex: 1 }}>
													<Txt variant="label">{e.title}</Txt>
													{e.location && (
														<Txt variant="caption" muted numberOfLines={1}>
															{e.location}
														</Txt>
													)}
												</View>
											</HStack>
										))
									)}
								</Card>

								<Card style={{ gap: 4, paddingHorizontal: 0, paddingBottom: 4 }}>
									<HStack style={{ paddingHorizontal: 14 }}>
										<Icon ios="target" android="target" size={15} color={c.primary} />
										<Txt variant="heading" style={{ flex: 1 }}>
											Goals to watch
										</Txt>
										<Button title="All goals" variant="ghost" small onPress={() => router.push("/today/goals")} />
									</HStack>
									<Txt variant="small" muted style={{ paddingHorizontal: 14 }}>
										Behind pace, or due within two weeks
									</Txt>
									{d.goals.length === 0 ? (
										<Txt variant="small" muted style={{ padding: 14 }}>
											All goals on track.
										</Txt>
									) : (
										d.goals.map((g) => (
											<ListRow
												key={g.id}
												title={g.title}
												subtitle={`${goalValueText(g)}${g.progress.days_left !== null ? ` · ${g.progress.days_left} days left` : ""}`}
												right={<PaceBadge pace={g.progress.pace} />}
												onPress={() => router.push(goalHref(g.id))}
											/>
										))
									)}
								</Card>
							</VStack>
						);
					}}
				</Loaded>
			</Screen>
			<HabitForm open={adding} onClose={() => setAdding(false)} habit={null} onSaved={() => void day.reload()} />
		</>
	);
}
