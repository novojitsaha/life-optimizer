// Goals with their progress and pace. Tap one for its history and check-ins.
import { Stack, router } from "expo-router";
import { useMemo, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import type { GoalWithProgress } from "@life-optimizer/shared/life";
import { deleteGoal, listGoals, updateGoal } from "@/lib/api";
import { attempt, confirm } from "@/lib/notify";
import { useLoad } from "@/lib/use-load";
import { PaceBadge } from "@/components/life";
import { GoalForm } from "@/components/goal-form";
import { fmtGoal, goalSummary } from "@/components/goals";
import { HeaderButton } from "@/components/nav";
import { goalHref } from "@/components/links";
import { Badge, Button, Card, Empty, HStack, Icon, Loaded, ProgressBar, Screen, Segmented, Txt, VStack, useColors } from "@/ui";

type Filter = "active" | "closed" | "all";

export default function GoalsScreen() {
	const c = useColors();
	const [filter, setFilter] = useState<Filter>("active");
	const [editing, setEditing] = useState<GoalWithProgress | "new" | null>(null);
	const load = useLoad(() => listGoals("all"), []);
	const shown = useMemo(
		() => (load.data?.goals ?? []).filter((g) => (filter === "all" ? true : filter === "active" ? g.status === "active" || g.status === "paused" : g.status === "achieved" || g.status === "dropped")),
		[load.data, filter],
	);
	const setStatus = (g: GoalWithProgress, status: GoalWithProgress["status"]) => attempt(() => updateGoal(g.id, { status })).then(() => load.reload());

	const actions = (g: GoalWithProgress) =>
		Alert.alert(g.title, undefined, [
			{ text: "Edit", onPress: () => setEditing(g) },
			...(g.status !== "achieved" ? [{ text: "Mark achieved", onPress: () => void setStatus(g, "achieved") }] : []),
			g.status === "active" ? { text: "Pause", onPress: () => void setStatus(g, "paused") } : { text: g.status === "paused" ? "Resume" : "Reopen", onPress: () => void setStatus(g, "active") },
			...(g.status !== "dropped" ? [{ text: "Drop", onPress: () => void setStatus(g, "dropped") }] : []),
			{ text: "Delete", style: "destructive" as const, onPress: () => confirm("Delete goal?", "Deletes the goal and its check-ins.", "Delete", () => void attempt(() => deleteGoal(g.id)).then(() => load.reload())) },
			{ text: "Cancel", style: "cancel" as const },
		]);

	return (
		<>
			<Stack.Screen options={{ title: "Goals", headerRight: () => <HeaderButton ios="plus" android="add" label="Add goal" onPress={() => setEditing("new")} /> }} />
			<Screen onRefresh={load.refresh} refreshing={load.refreshing}>
				<Txt variant="small" muted>
					What you’re working toward. Measured goals show whether you’re ahead or behind a straight line from start to target date.
				</Txt>
				<Segmented
					value={filter}
					onChange={setFilter}
					options={[
						{ value: "active", label: "Active" },
						{ value: "closed", label: "Closed" },
						{ value: "all", label: "All" },
					]}
				/>
				<Loaded load={load}>
					{() =>
						shown.length === 0 ? (
							<Empty title={filter === "active" ? "No active goals" : "Nothing here"} body="Add a goal, then link habits to it or check in a number now and then." action={<Button title="Add goal" onPress={() => setEditing("new")} />} />
						) : (
							<VStack>
								{shown.map((g) => (
									<Card key={g.id} onPress={() => router.push(goalHref(g.id))} style={{ gap: 8, opacity: g.status === "active" ? 1 : 0.75 }}>
										<HStack style={{ alignItems: "flex-start" }}>
											<Txt variant="heading" style={{ flex: 1 }}>
												{g.title}
											</Txt>
											<Pressable accessibilityLabel={`Actions for ${g.title}`} onPress={() => actions(g)} hitSlop={10}>
												<Icon ios="ellipsis.circle" android="more_horiz" color={c.mutedForeground} />
											</Pressable>
										</HStack>
										<HStack gap={6} wrap>
											<Badge>{g.area}</Badge>
											{g.status !== "active" && <Badge tone="warning">{g.status}</Badge>}
											<PaceBadge pace={g.progress.pace} />
											{g.progress.days_left !== null && g.status === "active" && (
												<Txt variant="caption" muted>
													{g.progress.days_left >= 0 ? `${g.progress.days_left} days left` : "past target date"}
												</Txt>
											)}
										</HStack>
										<HStack style={{ alignItems: "baseline", justifyContent: "space-between" }}>
											<Txt variant="number" style={{ fontSize: 19 }}>
												{goalSummary(g)}
											</Txt>
											{g.progress.expected !== null && g.status === "active" && (
												<Txt variant="caption" muted>
													pace: {fmtGoal(g, g.progress.expected)}
												</Txt>
											)}
										</HStack>
										{g.progress.fraction !== null && <ProgressBar value={g.progress.fraction} color={g.progress.pace === "behind" ? c.destructive : c.positive} height={8} />}
										{g.why && (
											<Txt variant="small" muted>
												{g.why}
											</Txt>
										)}
										{g.habits.map((h) => (
											<HStack key={h.id} gap={6}>
												<Txt variant="caption" style={{ flex: 1 }} numberOfLines={1}>
													🔥 {h.name}
												</Txt>
												<Txt variant="caption" muted>
													{h.rate_30 === null ? "–" : `${Math.round(h.rate_30 * 100)}%`} · {h.current_streak} {h.streak_unit}
													{h.current_streak === 1 ? "" : "s"}
												</Txt>
											</HStack>
										))}
									</Card>
								))}
							</VStack>
						)
					}
				</Loaded>
				<View />
			</Screen>
			{load.data && <GoalForm open={!!editing} onClose={() => setEditing(null)} goal={editing === "new" ? null : editing} today={load.data.today} onSaved={() => void load.reload()} />}
		</>
	);
}
