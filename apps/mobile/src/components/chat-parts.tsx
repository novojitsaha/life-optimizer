// How chat messages render: answers as Markdown, the model's reasoning
// collapsed, tool calls as small cards (expand for the raw data), and the
// assistant's changes (events, habit ticks, meals…) as cards with Undo.
import { getToolName, isReasoningUIPart, isTextUIPart, isToolUIPart, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from "ai";
import { useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { undoAiAction } from "@/lib/api";
import { monthLabel } from "@/lib/format";
import { showError } from "@/lib/notify";
import { Button, HStack, Icon, Txt, useColors } from "@/ui";
import { Markdown } from "@/ui/markdown";

type AnyToolPart = ToolUIPart | DynamicToolUIPart;

export const TOOL_LABELS: Record<string, string> = {
	get_overview: "Overview",
	search_transactions: "Searched transactions",
	spending_by_category: "Spending by category",
	compare_periods: "Compared months",
	merchant_detail: "Merchant details",
	subscriptions: "Subscriptions",
	budget_status: "Budgets",
	unusual_charges: "Unusual charges",
	get_digest: "Monthly summary",
	day_overview: "Day overview",
	get_agenda: "Calendar",
	habit_status: "Habits",
	habit_history: "Habit history",
	goal_status: "Goals",
	create_event: "Added to calendar",
	update_event: "Changed event",
	delete_event: "Deleted event",
	log_habit: "Logged habit",
	meal_profile: "Meal profile",
	suggest_targets: "Calculated targets",
	search_ingredients: "Searched ingredients",
	search_recipes: "Recipes",
	get_recipe: "Recipe",
	update_meal_profile: "Updated meal profile",
	log_weight: "Logged weight",
	set_nutrition_targets: "Set nutrition targets",
	add_ingredient: "Added ingredient",
	save_recipe: "Saved recipe",
	rate_recipe: "Updated recipe",
	meal_plan: "Meal plan",
	grocery_list: "Grocery list",
	propose_meal_plan: "Drafted meal plan",
	set_meal_slot: "Changed a meal",
	confirm_meal_plan: "Confirmed meal plan",
	search_products: "Store products",
	find_store_products: "Searched the store",
	link_product: "Linked product",
	meal_day: "Meals today",
	schedule_cook_sessions: "Scheduled cook sessions",
	record_batch: "Recorded batch",
	log_meal: "Logged meal",
	create_nutrition_goal: "Added nutrition goal",
	pantry: "Pantry",
	update_pantry: "Updated pantry",
	weekly_review: "Week in review",
};
const ACTIONS = new Set(["create_event", "update_event", "delete_event", "log_habit", "update_meal_profile", "log_weight", "set_nutrition_targets", "add_ingredient", "save_recipe", "rate_recipe", "propose_meal_plan", "set_meal_slot", "confirm_meal_plan", "link_product", "schedule_cook_sessions", "record_batch", "log_meal", "create_nutrition_goal", "update_pantry"]);

/* eslint-disable @typescript-eslint/no-explicit-any -- tool results are JSON from the worker */
type Out = any;

function describeInput(input: unknown): string | null {
	if (!input || typeof input !== "object") return null;
	const i = input as Record<string, unknown>;
	const bits: string[] = [];
	if (typeof i.merchant === "string") bits.push(i.merchant);
	if (typeof i.category === "string") bits.push(i.category);
	if (typeof i.month === "string") bits.push(monthLabel(i.month));
	if (typeof i.a === "string" && typeof i.b === "string") bits.push(`${monthLabel(i.a, "short")} vs ${monthLabel(i.b, "short")}`);
	if (typeof i.from === "string" || typeof i.to === "string") bits.push(`${i.from ?? "…"} to ${i.to ?? "…"}`);
	return bits.length ? bits.join(" · ") : null;
}

function ActionCard({ name, running, out, errorText }: { name: string; running: boolean; out: Out; errorText?: string }) {
	const c = useColors();
	const [undone, setUndone] = useState(false);
	const [busy, setBusy] = useState(false);
	const failed = !!errorText || (out && out.ok === false);
	const undo = async () => {
		setBusy(true);
		try {
			await undoAiAction(out.action_id);
			setUndone(true);
		} catch (e) {
			if ((e as Error).message === "Already undone.") setUndone(true);
			else showError(e);
		} finally {
			setBusy(false);
		}
	};
	return (
		<HStack style={{ borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, borderColor: failed ? c.destructive : `${c.primary}55`, backgroundColor: failed ? `${c.destructive}10` : `${c.primary}0c` }}>
			{running ? <ActivityIndicator size="small" color={c.primary} /> : <Icon ios="sparkles" android="auto_awesome" size={14} color={c.primary} />}
			<Txt variant="small" style={{ flex: 1, textDecorationLine: undone ? "line-through" : "none" }} muted={undone}>
				{running ? `${TOOL_LABELS[name]}…` : failed ? (errorText ?? out?.error ?? "Failed") : (out?.summary ?? TOOL_LABELS[name])}
			</Txt>
			{!running && !failed && out?.action_id && <Button title={undone ? "Undone" : "Undo"} variant="ghost" small disabled={busy || undone} onPress={undo} />}
		</HStack>
	);
}

function ToolCard({ part }: { part: AnyToolPart }) {
	const c = useColors();
	const [open, setOpen] = useState(false);
	const name = getToolName(part);
	const running = part.state === "input-streaming" || part.state === "input-available";
	const out = part.state === "output-available" ? (part.output as Out) : null;
	if (ACTIONS.has(name)) return <ActionCard name={name} running={running} out={out} errorText={part.state === "output-error" ? part.errorText : undefined} />;
	const period = describeInput(part.input);
	return (
		<View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.card, overflow: "hidden" }}>
			<Pressable disabled={part.state !== "output-available"} onPress={() => setOpen((o) => !o)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7 }}>
				{running ? <ActivityIndicator size="small" color={c.primary} /> : <Icon ios="wrench.and.screwdriver" android="build" size={12} color={c.primary} />}
				<Text style={{ fontSize: 12, fontWeight: "600", color: c.foreground }}>{TOOL_LABELS[name] ?? name}</Text>
				{period && (
					<Text style={{ fontSize: 12, color: c.mutedForeground, flex: 1 }} numberOfLines={1}>
						· {period}
					</Text>
				)}
				<View style={{ flex: period ? 0 : 1 }} />
				<Text style={{ fontSize: 12, color: c.mutedForeground }}>{running ? "Looking up…" : part.state === "output-error" ? "Failed" : open ? "Hide" : "Details"}</Text>
			</Pressable>
			{part.state === "output-error" && (
				<Txt variant="caption" tone="destructive" style={{ paddingHorizontal: 10, paddingBottom: 8 }}>
					{part.errorText}
				</Txt>
			)}
			{out && (out.error || out.message) && (
				<Txt variant="caption" muted style={{ paddingHorizontal: 10, paddingBottom: 8 }}>
					{out.error ?? out.message}
				</Txt>
			)}
			{open && (
				<Text selectable style={{ fontFamily: "Menlo", fontSize: 10, color: c.mutedForeground, padding: 10, borderTopWidth: 1, borderColor: c.border }}>
					{JSON.stringify({ input: part.input, output: part.output }, null, 1).slice(0, 6000)}
				</Text>
			)}
		</View>
	);
}

function Reasoning({ text, active }: { text: string; active: boolean }) {
	const c = useColors();
	const [open, setOpen] = useState(false);
	return (
		<View>
			<Pressable onPress={() => setOpen((o) => !o)}>
				<Txt variant="caption" muted>
					{active ? "Thinking…" : "Thought process"} {open ? "▾" : "▸"}
				</Txt>
			</Pressable>
			{(open || active) && (
				<Txt variant="caption" muted style={{ borderLeftWidth: 2, borderColor: `${c.primary}55`, paddingLeft: 8, marginTop: 4 }}>
					{text}
				</Txt>
			)}
		</View>
	);
}

type Group = { kind: "text"; text: string } | { kind: "reasoning"; text: string; streaming: boolean } | { kind: "tools"; parts: AnyToolPart[] };

function groupParts(parts: UIMessage["parts"]): Group[] {
	const out: Group[] = [];
	for (const p of parts) {
		const prev = out[out.length - 1];
		if (isToolUIPart(p)) {
			if (prev?.kind === "tools") prev.parts.push(p);
			else out.push({ kind: "tools", parts: [p] });
		} else if (isReasoningUIPart(p)) {
			if (!p.text.trim()) continue;
			if (prev?.kind === "reasoning") {
				prev.text += `\n\n${p.text}`;
				prev.streaming = p.state === "streaming";
			} else out.push({ kind: "reasoning", text: p.text, streaming: p.state === "streaming" });
		} else if (isTextUIPart(p)) {
			if (!p.text) continue;
			if (prev?.kind === "text") prev.text += `\n\n${p.text}`;
			else out.push({ kind: "text", text: p.text });
		}
	}
	return out;
}

export const messageText = (m: UIMessage) => m.parts.filter(isTextUIPart).map((p) => p.text).join("\n\n");

export function MessageView({ message, streaming }: { message: UIMessage; streaming: boolean }) {
	const c = useColors();
	if (message.role === "user") {
		return (
			<View style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.primary, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 9 }}>
				<Text selectable style={{ color: c.primaryForeground, fontSize: 15 }}>
					{messageText(message)}
				</Text>
			</View>
		);
	}
	return (
		<View style={{ gap: 8 }}>
			{groupParts(message.parts).map((g, i) =>
				g.kind === "tools" ? (
					<View key={i} style={{ gap: 6 }}>
						{g.parts.map((p) => (
							<ToolCard key={p.toolCallId} part={p} />
						))}
					</View>
				) : g.kind === "reasoning" ? (
					<Reasoning key={i} text={g.text} active={streaming && g.streaming} />
				) : (
					<Markdown key={i}>{g.text}</Markdown>
				),
			)}
		</View>
	);
}
