// The day's meals on Today: what's planned for each meal, one tap to log it as
// eaten or skipped (Undo removes the log), and kcal/protein eaten vs target.
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { DaySlot, DayStatus, MealSlot } from "@life-optimizer/shared/meals";
import { deleteMealLog, getMealDay, logMeal } from "@/lib/api";
import { showError, success } from "@/lib/notify";
import { Button, Card, Divider, HStack, Icon, ListRow, Loading, ProgressBar, Txt, VStack, useColors } from "@/ui";
import { chatHref } from "./links";

export const SLOT_LABEL: Record<MealSlot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
export const kcal = (n: number | null | undefined) => (n == null ? "" : `${Math.round(n).toLocaleString()} kcal`);

function plannedText(s: DaySlot): string {
	const p = s.planned;
	if (!p) return "Nothing planned";
	if (p.kind === "out") return p.note ?? "Eating out";
	if (p.kind === "free") return "Free";
	return `${p.title ?? "Planned meal"}${p.portions !== 1 ? ` ×${p.portions}` : ""}`;
}

export function MealsToday({ date, future, version = 0 }: { date: string; future: boolean; version?: number }) {
	const c = useColors();
	const [day, setDay] = useState<DayStatus | null>(null);
	const [busy, setBusy] = useState<MealSlot | null>(null);
	const load = useCallback(() => {
		getMealDay(date).then(setDay, showError);
	}, [date]);
	useEffect(load, [load, version]);

	const log = async (s: DaySlot, status: "eaten" | "skipped") => {
		setBusy(s.slot);
		try {
			setDay(await logMeal({ date, slot: s.slot, status }));
			success();
		} catch (e) {
			showError(e);
		} finally {
			setBusy(null);
		}
	};
	const undo = async (s: DaySlot) => {
		setBusy(s.slot);
		try {
			let d: DayStatus | null = null;
			for (const l of s.logs) d = await deleteMealLog(l.id);
			if (d) setDay(d);
		} catch (e) {
			showError(e);
		} finally {
			setBusy(null);
		}
	};

	if (!day) return <Card><Loading /></Card>;
	const brief = (day.brief ?? []).filter((l) => !l.startsWith("Meals today") && !l.startsWith("Cook session"));
	const planned = day.slots.some((s) => s.planned);

	return (
		<Card style={{ gap: 10 }}>
			<HStack>
				<Icon ios="fork.knife" android="restaurant" size={15} color={c.primary} />
				<Txt variant="heading">Meals</Txt>
			</HStack>
			{day.target ? (
				<VStack gap={6}>
					<Txt variant="small" muted>
						{Math.round(day.eaten.kcal).toLocaleString()} of {day.target.kcal.toLocaleString()} kcal · {Math.round(day.eaten.protein_g)} of {day.target.protein_g} g protein
					</Txt>
					<ProgressBar value={day.eaten.kcal / day.target.kcal} />
				</VStack>
			) : (
				<Button title="Set your targets in chat" variant="ghost" small style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => router.push(chatHref("Help me set my calorie and protein targets."))} />
			)}
			{brief.length > 0 && (
				<View style={{ backgroundColor: `${c.warning}1f`, borderRadius: 10, padding: 10, gap: 4 }}>
					{brief.map((b) => (
						<HStack key={b} style={{ alignItems: "flex-start" }}>
							<Icon ios="bell" android="notifications" size={13} color={c.warning} />
							<Txt variant="small" style={{ flex: 1 }}>
								{b}
							</Txt>
						</HStack>
					))}
				</View>
			)}
			{day.cook_sessions.map((s) => (
				<Card key={s.id} style={{ padding: 0, backgroundColor: c.muted }}>
					<ListRow
						left={<Icon ios="frying.pan" android="skillet" size={16} color={c.primary} />}
						title={`Cook at ${s.start_time}`}
						subtitle={`${s.items.map((i) => i.title).join(" + ")}${s.status === "done" ? " · Done" : ""}`}
						onPress={() => router.push({ pathname: "/meals/cook", params: { session: s.id } })}
					/>
				</Card>
			))}
			{!planned && !day.slots.some((s) => s.logs.length) ? (
				<HStack>
					<Txt variant="small" muted>
						No meals planned.
					</Txt>
					<Button title="Plan the week" variant="ghost" small onPress={() => router.navigate("/meals")} />
				</HStack>
			) : (
				day.slots.map((s, i) => {
					const logged = s.logs[0];
					const extra = s.logs.length > 1 ? ` +${s.logs.length - 1}` : "";
					return (
						<View key={s.slot} style={{ gap: 6 }}>
							{i > 0 && <Divider />}
							<HStack style={{ alignItems: "center" }}>
								<View style={{ flex: 1, minWidth: 0 }}>
									<Txt variant="caption" muted>
										{SLOT_LABEL[s.slot]}
									</Txt>
									<Txt variant="label" numberOfLines={1} muted={logged?.status === "skipped"} style={logged?.status === "skipped" ? { textDecorationLine: "line-through" } : undefined}>
										{logged?.description ?? plannedText(s)}
										{extra}
									</Txt>
									<Txt variant="caption" muted>
										{logged
											? logged.status === "eaten"
												? `Eaten · ${kcal(s.logs.reduce((a, l) => a + (l.kcal ?? 0), 0))}${logged.accuracy === "estimate" ? " (estimate)" : ""}`
												: "Skipped"
											: s.planned?.per_portion
												? kcal(s.planned.per_portion.kcal * s.planned.portions)
												: s.planned?.kcal_est
													? `~${kcal(s.planned.kcal_est)}`
													: ""}
									</Txt>
								</View>
								{logged ? (
									<Button title="Undo" variant="ghost" small loading={busy === s.slot} onPress={() => undo(s)} />
								) : (
									s.planned &&
									s.planned.kind !== "free" &&
									!future && (
										<HStack gap={4}>
											<Button title="Eaten" small disabled={busy === s.slot} onPress={() => log(s, "eaten")} />
											<Button title="Skip" small variant="secondary" disabled={busy === s.slot} onPress={() => log(s, "skipped")} />
										</HStack>
									)
								)}
							</HStack>
						</View>
					);
				})
			)}
			{!future && <Button title="Ate something else? Tell the chat" variant="ghost" small style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => router.push(chatHref())} />}
		</Card>
	);
}
