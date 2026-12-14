// The Plan tab: the week's plan as a card per day, cook sessions with a link
// into cooking mode, and the week in review once the week has started.
// Planning itself happens in the chat; these views read and confirm it.
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { CookSession, MealSlot, PlanView, WeeklyReview } from "@life-optimizer/shared/meals";
import { getCookSessions, getMealReview, scheduleCookSessions } from "@/lib/api";
import { shortDate } from "@/lib/dates";
import { money } from "@/lib/format";
import { showError, success } from "@/lib/notify";
import { Badge, Button, Card, Divider, Empty, HStack, Icon, ProgressBar, Stat, Txt, VStack, useColors } from "@/ui";
import { chatHref } from "../links";
import { SLOT_LABEL } from "../meals-today";

const SLOTS: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];

export function PlanWeek({ view, today, onConfirm }: { view: PlanView; today: string; onConfirm: () => Promise<void> }) {
	const c = useColors();
	if (!view.plan) {
		return (
			<Empty
				title="No plan for this week yet"
				body="Ask the assistant to plan your week. It reads your calendar, targets and recipes, and proposes meals you can swap before you confirm."
				action={<Button title="Plan in chat" onPress={() => router.push(chatHref(`Plan my meals for the week of ${view.week_start}`))} />}
			/>
		);
	}
	const general = view.warnings.filter((w) => !w.date);
	const status = view.plan.status;
	return (
		<VStack>
			<HStack wrap>
				<Badge tone={status === "confirmed" ? "primary" : "neutral"}>{status === "draft" ? "Draft" : status === "confirmed" ? "Confirmed" : "Closed"}</Badge>
				{view.budget != null && <Txt variant="small" muted>Budget €{view.budget}/week</Txt>}
			</HStack>
			<HStack>
				<Button title={status === "confirmed" ? "Refresh grocery list" : "Confirm and make list"} onPress={onConfirm} style={{ flex: 1 }} />
				<Button title="Change in chat" variant="secondary" onPress={() => router.push(chatHref())} />
			</HStack>
			{general.length > 0 && (
				<View style={{ backgroundColor: `${c.warning}1f`, borderRadius: 12, padding: 12, gap: 6 }} accessibilityLabel="Plan warnings">
					{general.map((w, i) => (
						<HStack key={i} style={{ alignItems: "flex-start" }}>
							<Icon ios="exclamationmark.triangle" android="warning" size={14} color={c.warning} />
							<Txt variant="small" style={{ flex: 1 }}>{w.message}</Txt>
						</HStack>
					))}
				</View>
			)}
			{view.days.map((d) => {
				const meals = view.slots.filter((s) => s.date === d.date);
				const hints = view.calendar.filter((h) => h.date === d.date);
				const warnings = view.warnings.filter((w) => w.date === d.date);
				const kcal = d.planned?.kcal ?? 0;
				return (
					<Card key={d.date} style={[{ gap: 8 }, d.date === today && { borderColor: c.primary, borderWidth: 1.5 }]}>
						<HStack>
							<Txt variant="label">{shortDate(d.date)}</Txt>
							{d.office_lunch && <Badge>Office lunch</Badge>}
						</HStack>
						<VStack gap={4}>
							{SLOTS.map((slot) => {
								const ms = meals.filter((m) => m.slot === slot);
								const hint = hints.find((h) => h.slot === slot);
								if (!ms.length && !hint) return slot === "snack" ? null : <Txt key={slot} variant="small" muted>{SLOT_LABEL[slot]}: –</Txt>;
								if (!ms.length) return <Txt key={slot} variant="small" muted>{SLOT_LABEL[slot]}: {hint!.reason}</Txt>;
								return ms.map((m) => (
									<Txt key={m.id} variant="small">
										<Txt variant="small" muted>{SLOT_LABEL[slot]}: </Txt>
										{m.kind === "out" ? `Eating out${m.note ? ` (${m.note})` : ""}` : m.kind === "free" ? "nothing planned" : `${m.recipe_title ?? "Leftovers"}${m.portions !== 1 ? ` ×${m.portions}` : ""}`}
										{m.per_portion && <Txt variant="caption" muted>{` · ${Math.round(m.per_portion.kcal * m.portions)} kcal`}</Txt>}
										{m.kind === "out" && m.kcal_est != null && <Txt variant="caption" muted>{` · ~${m.kcal_est} kcal`}</Txt>}
									</Txt>
								));
							})}
						</VStack>
						{d.target && (
							<VStack gap={4}>
								<HStack style={{ justifyContent: "space-between" }}>
									<Txt variant="caption" muted>
										{Math.round(kcal)} / {d.target.kcal} kcal{d.planned?.estimated ? " (est.)" : ""}
									</Txt>
									<Txt variant="caption" muted>
										{Math.round(d.planned?.protein_g ?? 0)} / {d.target.protein_g} g protein
									</Txt>
								</HStack>
								<ProgressBar value={Math.min(1, kcal / d.target.kcal)} />
							</VStack>
						)}
						{warnings.map((w, i) => (
							<Txt key={i} variant="caption" tone="warning">{w.message}</Txt>
						))}
					</Card>
				);
			})}
		</VStack>
	);
}

export function CookSessions({ week, hasPlan }: { week: string; hasPlan: boolean }) {
	const c = useColors();
	const [sessions, setSessions] = useState<CookSession[] | null>(null);
	const load = useCallback(() => {
		getCookSessions(week).then(setSessions, showError);
	}, [week]);
	useEffect(load, [load]);

	const schedule = async () => {
		try {
			const s = await scheduleCookSessions(week);
			setSessions(s);
			success();
		} catch (e) {
			showError(e);
		}
	};

	if (!hasPlan || !sessions) return null;
	return (
		<Card style={{ gap: 10 }}>
			<HStack style={{ justifyContent: "space-between" }}>
				<HStack>
					<Icon ios="frying.pan" android="skillet" size={15} color={c.primary} />
					<Txt variant="heading">Cook sessions</Txt>
				</HStack>
				<Button title={sessions.length ? "Reschedule" : "Schedule"} variant="secondary" small onPress={schedule} />
			</HStack>
			<Txt variant="small" muted>{sessions.length ? "Batch cooking blocks in your calendar" : "Batch-cook the week's repeated meals in a few sessions"}</Txt>
			{sessions.map((s, idx) => (
				<View key={s.id} style={{ gap: 4 }}>
					{idx > 0 && <Divider />}
					<HStack style={{ justifyContent: "space-between" }}>
						<Txt variant="label">
							{shortDate(s.date)} · {s.start_time} · {s.minutes} min
						</Txt>
						{s.status === "done" && <Badge tone="positive">Done</Badge>}
					</HStack>
					{s.items.map((i) => (
						<Txt key={i.recipe_id} variant="small" muted>
							{i.title} ×{i.portions}
							{i.freeze > 0 && ` · freeze ${i.freeze}`}
						</Txt>
					))}
					<Button title="Open cooking mode" variant="ghost" small style={{ alignSelf: "flex-start", paddingHorizontal: 0 }} onPress={() => router.push({ pathname: "/meals/cook", params: { session: s.id } })} />
				</View>
			))}
		</Card>
	);
}

export function WeekReview({ week }: { week: string }) {
	const c = useColors();
	const [r, setR] = useState<WeeklyReview | null>(null);
	useEffect(() => {
		getMealReview(week).then(setR, showError);
	}, [week]);
	if (!r || !r.days.length) return null;
	const s = r.summary;
	const out = r.eating_out.restaurants + r.eating_out.delivery_orders;
	const stats: { label: string; value: string; sub?: string }[] = [
		{ label: "Days on target", value: `${s.days_on_target} / ${r.days.length}`, sub: `${s.days_logged} days logged` },
		{ label: "Average kcal", value: s.avg_kcal != null ? s.avg_kcal.toLocaleString() : "–", sub: s.target_kcal ? `target ${s.target_kcal.toLocaleString()}` : undefined },
		{ label: "Average protein", value: s.avg_protein_g != null ? `${s.avg_protein_g} g` : "–", sub: s.target_protein_g ? `target ${s.target_protein_g} g` : undefined },
		{ label: "Meals as planned", value: `${s.eaten_as_planned} / ${s.planned_meals}`, sub: `${s.skipped} skipped, ${s.off_plan.length} off-plan` },
		{ label: "Groceries", value: money(r.groceries.spend), sub: r.groceries.budget != null ? (r.groceries.over_by != null && r.groceries.over_by > 0 ? `${money(r.groceries.over_by)} over budget` : `budget ${money(r.groceries.budget)}`) : undefined },
		{ label: "Eating out", value: money(r.eating_out.restaurant_spend + r.eating_out.delivery_spend), sub: `${out} time${out === 1 ? "" : "s"}${r.eating_out.delivery_orders ? `, ${r.eating_out.delivery_orders} delivered` : ""}` },
		{ label: "Boxes wasted", value: String(r.wasted_boxes.reduce((a, b) => a + b.portions, 0)), sub: r.wasted_boxes.map((b) => b.title).join(", ") || undefined },
		{ label: "Weight", value: r.weight.end != null ? `${r.weight.end} kg` : "–", sub: r.weight.change != null ? `${r.weight.change > 0 ? "+" : ""}${r.weight.change} kg this week` : undefined },
	];
	return (
		<Card style={{ gap: 10 }}>
			<HStack>
				<Icon ios="checklist" android="fact_check" size={15} color={c.primary} />
				<Txt variant="heading">Week in review</Txt>
			</HStack>
			<Txt variant="small" muted>{r.days.length < 7 ? `So far, ${r.days.length} of 7 days` : "Monday to Sunday"}</Txt>
			<View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
				{stats.map((x) => (
					<View key={x.label} style={{ width: "48%" }}>
						<Stat label={x.label} value={x.value} sub={x.sub} />
					</View>
				))}
			</View>
			<Button title="Review in chat" variant="secondary" onPress={() => router.push(chatHref(`Review my week of meals (week of ${r.week_start}) and help me plan next week.`))} />
			{r.recipes_to_rate.length > 0 && (
				<Button
					title={`Rate what you ate: ${r.recipes_to_rate.map((x) => x.title).join(", ")}`}
					variant="ghost"
					small
					style={{ alignSelf: "flex-start", paddingHorizontal: 0 }}
					onPress={() => router.push(chatHref(`Let me rate the recipes I ate this week: ${r.recipes_to_rate.map((x) => x.title).join(", ")}`))}
				/>
			)}
		</Card>
	);
}
