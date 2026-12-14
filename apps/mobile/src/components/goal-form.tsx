// Add or edit a goal: a plain intention, a number you check in, its habits'
// completion rate, or a money measure computed from transactions.
import { useState } from "react";
import { View } from "react-native";
import { CATEGORIES } from "@life-optimizer/shared/categories";
import { AREAS, type FinanceRule, type Goal, type GoalInput, type GoalMetric } from "@life-optimizer/shared/life";
import { createGoal, updateGoal } from "@/lib/api";
import { showError, success } from "@/lib/notify";
import { Field, Picker, SelectRow, Sheet, Txt, VStack } from "@/ui";
import { DateField, NumberField } from "./fields";
import { useOnChange } from "@/lib/use-on-change";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

interface Draft {
	title: string;
	why: string;
	area: (typeof AREAS)[number];
	horizon: Goal["horizon"];
	metric: GoalMetric;
	direction: "at_least" | "at_most";
	baseline_value: number | null;
	target_value: number | null;
	unit: string;
	aggregate: Goal["aggregate"];
	measure: FinanceRule["measure"];
	category: string;
	merchant: string;
	per: "month" | "goal_period";
	start_date: string;
	target_date: string;
}

function draftOf(g: Goal | null, today: string): Draft {
	const rule: Partial<FinanceRule> = g?.finance_rule ? JSON.parse(g.finance_rule) : {};
	return {
		title: g?.title ?? "",
		why: g?.why ?? "",
		area: (g?.area as Draft["area"]) ?? "other",
		horizon: g?.horizon ?? "quarter",
		metric: g?.metric ?? "manual",
		direction: g?.direction ?? "at_least",
		baseline_value: g?.baseline_value ?? null,
		target_value: g?.target_value ?? null,
		unit: g?.unit ?? "",
		aggregate: g?.aggregate ?? "latest",
		measure: rule.measure ?? "category_spend",
		category: rule.category ?? "",
		merchant: rule.merchant ?? "",
		per: rule.per ?? "month",
		start_date: g?.start_date ?? today,
		target_date: g?.target_date ?? "",
	};
}

const OPTIONS = {
	area: AREAS.map((a) => ({ value: a, label: cap(a) })),
	horizon: (["week", "month", "quarter", "year", "someday"] as const).map((h) => ({ value: h, label: cap(h) })),
	metric: [
		{ value: "manual", label: "A number I check in" },
		{ value: "habits", label: "Its habits' completion rate" },
		{ value: "finance", label: "My transactions" },
		{ value: "none", label: "Not measured" },
		// Nutrition goals are created in chat (create_nutrition_goal); shown when editing one.
		{ value: "nutrition", label: "My meal log" },
	],
	measure: [
		{ value: "category_spend", label: "Spend in a category" },
		{ value: "merchant_spend", label: "Spend at a merchant" },
		{ value: "total_spend", label: "Total spend" },
		{ value: "net_savings", label: "Net savings" },
		{ value: "income", label: "Income" },
	],
	per: [
		{ value: "month", label: "Each month" },
		{ value: "goal_period", label: "In total since start" },
	],
	direction: [
		{ value: "at_least", label: "Reach at least" },
		{ value: "at_most", label: "Stay at most" },
	],
	aggregate: [
		{ value: "latest", label: "The latest check-in" },
		{ value: "sum", label: "The sum of check-ins" },
	],
	category: CATEGORIES.map((c) => ({ value: c as string, label: c })),
} as const;

type PickKey = keyof typeof OPTIONS;

export function GoalForm({ open, onClose, goal, today, onSaved }: { open: boolean; onClose: () => void; goal: Goal | null; today: string; onSaved: () => void }) {
	const [d, setD] = useState<Draft>(() => draftOf(goal, today));
	const [picking, setPicking] = useState<PickKey | null>(null);
	useOnChange([open, goal, today], () => {
		if (open) setD(draftOf(goal, today));
	});
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
	const label = (k: PickKey) => (OPTIONS[k] as readonly { value: string; label: string }[]).find((o) => o.value === d[k as keyof Draft])?.label;

	const save = async () => {
		if (!d.title.trim()) return showError(new Error("Give the goal a name."));
		const measured = d.metric !== "none";
		const body: Partial<GoalInput> = {
			title: d.title.trim(),
			why: d.why.trim() || null,
			area: d.area,
			horizon: d.horizon,
			metric: d.metric,
			direction: measured ? d.direction : null,
			baseline_value: measured ? d.baseline_value : null,
			target_value: measured ? d.target_value : null,
			unit: d.metric === "habits" ? "%" : d.metric === "finance" ? null : d.unit.trim() || null,
			aggregate: d.aggregate,
			finance_rule:
				d.metric === "finance" ? { measure: d.measure, per: d.per, ...(d.measure === "category_spend" ? { category: d.category } : {}), ...(d.measure === "merchant_spend" ? { merchant: d.merchant.trim() } : {}) } : null,
			start_date: d.start_date,
			target_date: d.target_date || null,
		};
		// Leave a nutrition goal's rule as it is.
		if (d.metric === "nutrition") delete body.finance_rule;
		try {
			if (goal) await updateGoal(goal.id, body);
			else await createGoal(body);
			success();
			onClose();
			onSaved();
		} catch (e) {
			showError(e);
		}
	};

	const row = (k: PickKey, title: string, placeholder?: string) => (
		<View style={{ flex: 1 }}>
			<SelectRow label={title} value={label(k)} placeholder={placeholder} onPress={() => setPicking(k)} />
		</View>
	);
	const metricOptions = OPTIONS.metric.filter((o) => o.value !== "nutrition" || goal?.metric === "nutrition");

	return (
		<Sheet visible={open} title={goal ? "Edit goal" : "New goal"} onClose={onClose} action={{ title: goal ? "Save" : "Add", onPress: save }}>
			<VStack gap={14}>
				<Txt variant="small" muted>
					Give it a number and a date if you can, so the app can tell you whether you’re on pace.
				</Txt>
				<Field label="Goal" value={d.title} onChangeText={(v) => set("title", v)} placeholder="Run a half marathon" autoFocus={!goal} />
				<Field label="Why it matters" value={d.why} onChangeText={(v) => set("why", v)} placeholder="Optional" />
				<View style={{ flexDirection: "row", gap: 10 }}>
					{row("area", "Area")}
					{row("horizon", "Horizon")}
				</View>
				{row("metric", "Measured by")}
				{d.metric === "finance" && (
					<>
						<View style={{ flexDirection: "row", gap: 10 }}>
							{row("measure", "Measure")}
							{row("per", "Judged")}
						</View>
						{d.measure === "category_spend" && row("category", "Category", "Choose a category")}
						{d.measure === "merchant_spend" && <Field label="Merchant" value={d.merchant} onChangeText={(v) => set("merchant", v)} placeholder="Albert Heijn" />}
					</>
				)}
				{d.metric !== "none" && (
					<>
						<View style={{ flexDirection: "row", gap: 10 }}>
							{row("direction", "Direction")}
							<NumberField label={d.metric === "habits" ? "Target (%)" : "Target"} value={d.target_value} onChange={(v) => set("target_value", v)} />
						</View>
						{d.metric === "manual" && (
							<>
								<View style={{ flexDirection: "row", gap: 10 }}>
									<NumberField label="Starting value" value={d.baseline_value} onChange={(v) => set("baseline_value", v)} />
									<View style={{ flex: 1 }}>
										<Field label="Unit" value={d.unit} onChangeText={(v) => set("unit", v)} placeholder="kg" />
									</View>
								</View>
								{row("aggregate", "Progress is")}
							</>
						)}
					</>
				)}
				<View style={{ flexDirection: "row", gap: 10 }}>
					<DateField label="Start" value={d.start_date} onChange={(v) => set("start_date", v)} today={today} />
					<DateField label="Target date" value={d.target_date} onChange={(v) => set("target_date", v)} today={today} optional />
				</View>
			</VStack>
			{picking && (
				<Picker
					visible
					title={picking === "metric" ? "Measured by" : cap(picking)}
					options={(picking === "metric" ? metricOptions : OPTIONS[picking]) as { value: string; label: string }[]}
					value={d[picking as keyof Draft] as string}
					onPick={(v) => set(picking as keyof Draft, v as never)}
					onClose={() => setPicking(null)}
				/>
			)}
		</Sheet>
	);
}
