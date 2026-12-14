// One goal: progress, a chart of check-ins (or months for money goals), its
// habits, and checking in.
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import type { GoalCheckin } from "@life-optimizer/shared/life";
import { addCheckin, deleteCheckin, listCheckins, listGoals } from "@/lib/api";
import { shortDate } from "@/lib/dates";
import { attempt, confirm, success } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { PaceBadge } from "@/components/life";
import { GoalForm } from "@/components/goal-form";
import { NumberField } from "@/components/fields";
import { fmtGoal, goalSummary } from "@/components/goals";
import { HeaderButton } from "@/components/nav";
import { Button, Card, Divider, Field, HStack, Icon, Loaded, ProgressBar, Screen, Txt, VStack, useColors } from "@/ui";
import { LineChart } from "@/ui/charts";

export default function GoalScreen() {
	const c = useColors();
	const { id } = useLocalSearchParams<{ id: string }>();
	const goals = useLoad(() => listGoals("all"), []);
	const checkins = useLoad(() => listCheckins(id).then((cs) => [...cs].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)), [id]);
	const [value, setValue] = useState<number | null>(null);
	const [note, setNote] = useState("");
	const [editing, setEditing] = useState(false);
	const g = goals.data?.goals.find((x) => x.id === id);

	const series = useMemo(() => {
		if (!g) return [];
		if (g.months?.length) return g.months.map((m) => ({ x: m.month, value: m.value }));
		if (g.weeks?.length) return g.weeks.map((w) => ({ x: w.week, value: w.value }));
		let sum = 0;
		return (checkins.data ?? []).filter((ci) => ci.value !== null).map((ci: GoalCheckin) => ({ x: ci.date, value: g.aggregate === "sum" ? (sum += ci.value ?? 0) : (ci.value as number) }));
	}, [g, checkins.data]);

	const reload = () => {
		void goals.reload();
		void checkins.reload();
	};
	const submit = async () => {
		if (!g || !goals.data) return;
		const ok = await attempt(() => addCheckin(g.id, { date: goals.data!.today, value: g.metric === "manual" ? value : null, note: note.trim() || null }));
		if (ok) {
			success();
			setValue(null);
			setNote("");
			reload();
		}
	};

	return (
		<>
			<Stack.Screen options={{ title: g?.title ?? "Goal", headerLargeTitle: false, headerRight: () => (g ? <HeaderButton ios="pencil" android="edit" label="Edit goal" onPress={() => setEditing(true)} /> : null) }} />
			<Screen
				onRefresh={() => {
					void goals.refresh();
					void checkins.refresh();
				}}
				refreshing={goals.refreshing}
			>
				<Loaded load={goals}>
					{(data) =>
						!g ? (
							<Txt muted>This goal no longer exists.</Txt>
						) : (
							<VStack>
								<Card style={{ gap: 8 }}>
									<Txt variant="number">{goalSummary(g)}</Txt>
									<Txt variant="small" muted>
										{g.target_date && `By ${shortDate(g.target_date, { day: "numeric", month: "long", year: "numeric" })}`}
										{g.progress.as_of && ` · as of ${shortDate(g.progress.as_of.length === 7 ? `${g.progress.as_of}-01` : g.progress.as_of, g.progress.as_of.length === 7 ? { month: "long", year: "numeric" } : undefined)}`}
									</Txt>
									<HStack wrap>
										<PaceBadge pace={g.progress.pace} />
										{g.progress.expected !== null && (
											<Txt variant="small" muted style={{ flex: 1 }}>
												On a straight line you’d be at {fmtGoal(g, g.progress.expected)} today.
											</Txt>
										)}
									</HStack>
									{g.progress.fraction !== null && <ProgressBar value={g.progress.fraction} color={g.progress.pace === "behind" ? c.destructive : c.positive} height={8} />}
									{g.why && (
										<Txt variant="small" muted>
											{g.why}
										</Txt>
									)}
								</Card>
								{series.length >= 2 ? (
									<Card>
										<LineChart
											data={series}
											target={g.target_value}
											format={(n) => (g.metric === "finance" ? String(Math.round(n)) : String(Math.round(n * 10) / 10))}
											xLabel={(x) => (x.length === 7 ? shortDate(`${x}-01`, { month: "short", year: "2-digit" }) : shortDate(x, { day: "numeric", month: "short" }))}
										/>
									</Card>
								) : (
									g.metric !== "none" && (
										<Txt variant="small" muted>
											{g.metric === "manual" ? "Check in twice to see a chart." : "Not enough history for a chart yet."}
										</Txt>
									)
								)}
								{g.habits.length > 0 && (
									<Card style={{ gap: 6 }}>
										<Txt variant="label">Habits for this goal</Txt>
										{g.habits.map((h) => (
											<HStack key={h.id}>
												<Txt variant="small" style={{ flex: 1 }}>
													🔥 {h.name}
												</Txt>
												<Txt variant="small" muted>
													{h.rate_30 === null ? "–" : `${Math.round(h.rate_30 * 100)}% last 30 days`}
												</Txt>
											</HStack>
										))}
									</Card>
								)}
								<Card style={{ gap: 10 }}>
									<Txt variant="label">Check in today</Txt>
									{g.metric === "manual" && <NumberField label={g.unit ? `Value (${g.unit})` : "Value"} value={value} onChange={setValue} />}
									<Field label="Note" value={note} onChangeText={setNote} placeholder="How is it going?" />
									<Button title="Check in" onPress={submit} disabled={g.metric === "manual" ? value === null && !note.trim() : !note.trim()} />
								</Card>
								{checkins.data && checkins.data.length > 0 && (
									<Card style={{ paddingVertical: 4 }}>
										{[...checkins.data].reverse().map((ci, i) => (
											<View key={ci.id}>
												{i > 0 && <Divider />}
												<HStack style={{ paddingVertical: 9 }} gap={12}>
													<Txt variant="small" muted style={{ width: 56 }}>
														{shortDate(ci.date, { day: "numeric", month: "short" })}
													</Txt>
													{ci.value !== null && <Txt variant="label">{fmtGoal(g, ci.value)}</Txt>}
													<Txt variant="small" muted style={{ flex: 1 }} numberOfLines={2}>
														{ci.note}
													</Txt>
													<Pressable accessibilityLabel={`Delete check-in of ${ci.date}`} hitSlop={8} onPress={() => confirm("Delete check-in?", `The check-in of ${ci.date} will be removed.`, "Delete", () => void attempt(() => deleteCheckin(g.id, ci.id)).then(reload))}>
														<Icon ios="trash" android="delete" size={15} color={c.mutedForeground} />
													</Pressable>
												</HStack>
											</View>
										))}
									</Card>
								)}
								<GoalForm open={editing} onClose={() => setEditing(false)} goal={g} today={data.today} onSaved={reload} />
							</VStack>
						)
					}
				</Loaded>
			</Screen>
		</>
	);
}
