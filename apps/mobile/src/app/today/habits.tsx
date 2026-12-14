// Every habit with its streaks, rates and last 7 days. Add, edit, archive,
// delete, and open a habit's history to tick past days.
import { Stack } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import type { HabitWithStats } from "@life-optimizer/shared/life";
import { deleteHabit, listHabits, updateHabit } from "@/lib/api";
import { percent } from "@/lib/format";
import { useLoad } from "@/lib/use-load";
import { attempt } from "@/lib/notify";
import { HabitCheck, StreakText, WeekStrip, optimistic, saveHabitChange, type HabitChange } from "@/components/life";
import { HabitForm } from "@/components/habit-form";
import { HabitHistory } from "@/components/habit-history";
import { HeaderButton } from "@/components/nav";
import { Badge, Button, Card, Empty, HStack, Icon, Loaded, Screen, SwitchRow, Txt, VStack, useColors } from "@/ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function scheduleText(h: HabitWithStats): string {
	if (h.schedule === "per_week") return `${h.per_week}× a week`;
	if (h.schedule === "weekdays") return DAYS.filter((_, i) => ((h.weekdays ?? 127) >> i) & 1).join(", ");
	return "Every day";
}

export default function HabitsScreen() {
	const c = useColors();
	const [showArchived, setShowArchived] = useState(false);
	const [editing, setEditing] = useState<HabitWithStats | null | "new">(null);
	const [history, setHistory] = useState<HabitWithStats | null>(null);
	const load = useLoad(() => listHabits(showArchived), [showArchived]);

	const change = async (h: HabitWithStats, ch: HabitChange) => {
		const data = load.data;
		if (!data) return;
		load.setData({ ...data, habits: data.habits.map((x) => (x.id === h.id ? optimistic(x, ch) : x)) });
		await saveHabitChange(h, data.today, ch);
		void load.reload();
	};

	const actions = (h: HabitWithStats) =>
		Alert.alert(h.name, undefined, [
			{ text: "History", onPress: () => setHistory(h) },
			{ text: "Edit", onPress: () => setEditing(h) },
			{ text: h.archived_at ? "Unarchive" : "Archive", onPress: () => void attempt(() => updateHabit(h.id, { archived: !h.archived_at })).then(() => load.reload()) },
			{
				text: "Delete",
				style: "destructive",
				onPress: () =>
					void attempt(async () => {
						const r = await deleteHabit(h.id);
						if (r.result === "archived") Alert.alert("Archived instead", `"${h.name}" has history, so it was archived instead.`);
					}).then(() => load.reload()),
			},
			{ text: "Cancel", style: "cancel" },
		]);

	return (
		<>
			<Stack.Screen options={{ title: "Habits", headerRight: () => <HeaderButton ios="plus" android="add" label="Add habit" onPress={() => setEditing("new")} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					Build good habits and keep away from vices. A streak counts the due days in a row; an unticked day breaks it once it’s over.
				</Txt>
				<Card>
					<SwitchRow label="Show archived" value={showArchived} onChange={setShowArchived} />
				</Card>
				<Loaded load={load}>
					{(data) =>
						data.habits.length === 0 ? (
							<Empty title="No habits yet" body="Add a habit to build (gym, reading) or a vice to avoid (sugar, late-night scrolling)." action={<Button title="Add habit" onPress={() => setEditing("new")} />} />
						) : (
							<VStack>
								{[...data.habits.filter((h) => !h.archived_at), ...data.habits.filter((h) => h.archived_at)].map((h) => (
									<Card key={h.id} style={{ gap: 10, opacity: h.archived_at ? 0.6 : 1 }}>
										<HStack style={{ alignItems: "flex-start" }}>
											<View style={{ flex: 1, gap: 2 }}>
												<HStack gap={6} wrap>
													<Txt variant="heading">{h.name}</Txt>
													<Badge>{h.kind}</Badge>
													{h.archived_at && <Badge tone="warning">archived</Badge>}
												</HStack>
												<Txt variant="caption" muted>
													{scheduleText(h)}
													{h.target_count > 1 && ` · ${h.target_count} ${h.unit ?? ""} a day`}
													{h.goal_title && ` · toward "${h.goal_title}"`}
												</Txt>
											</View>
											<Pressable accessibilityLabel={`Actions for ${h.name}`} onPress={() => actions(h)} hitSlop={10}>
												<Icon ios="ellipsis.circle" android="more_horiz" color={c.mutedForeground} />
											</Pressable>
										</HStack>
										<HStack gap={8}>
											{[
												{ label: "Streak", node: <StreakText habit={h} /> },
												{ label: "Best", node: <Txt variant="caption">{`${h.stats.best_streak} ${h.stats.streak_unit}s`}</Txt> },
												{ label: "Last 30 days", node: <Txt variant="caption">{h.stats.rate_30 === null ? "–" : percent(h.stats.rate_30)}</Txt> },
											].map((s) => (
												<View key={s.label} style={{ flex: 1, backgroundColor: c.muted, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 }}>
													<Txt variant="caption" muted style={{ fontSize: 11 }}>
														{s.label}
													</Txt>
													{s.node}
												</View>
											))}
										</HStack>
										{h.kind === "avoid" && h.stats.days_since_last_slip !== null && (
											<Txt variant="caption" muted>
												{h.stats.last_slip ? `${h.stats.days_since_last_slip} ${h.stats.days_since_last_slip === 1 ? "day" : "days"} since the last slip` : `No slips since ${h.start_date}`}
											</Txt>
										)}
										<HStack style={{ justifyContent: "space-between" }} wrap>
											<Pressable onPress={() => setHistory(h)} accessibilityLabel={`History of ${h.name}`}>
												<WeekStrip habit={h} />
											</Pressable>
											{!h.archived_at && <HabitCheck habit={h} state={h.stats.today} count={h.stats.today_count} onChange={(ch) => void change(h, ch)} />}
										</HStack>
									</Card>
								))}
							</VStack>
						)
					}
				</Loaded>
			</Screen>
			<HabitForm open={editing !== null} onClose={() => setEditing(null)} habit={editing === "new" ? null : editing} onSaved={() => void load.reload()} />
			{load.data && history && <HabitHistory habit={history} today={load.data.today} onClose={() => setHistory(null)} onChanged={() => void load.reload()} />}
		</>
	);
}
