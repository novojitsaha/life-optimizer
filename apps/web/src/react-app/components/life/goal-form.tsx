// Add or edit a goal. A goal can be a plain intention, a number you check in
// (weight, km run), the completion rate of its habits, or a money measure
// computed from your transactions.
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CATEGORIES } from "@life-optimizer/shared/categories";
import { AREAS, type FinanceRule, type Goal, type GoalInput, type GoalMetric } from "@life-optimizer/shared/life";
import { createGoal, updateGoal } from "@/api";
import { Button, NumberField, SelectField, TextField, dialogBackdropClass, dialogContentClass, inputClass, labelClass } from "./ui";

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

export function GoalForm({ open, onOpenChange, goal, today, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; goal: Goal | null; today: string; onSaved: () => void }) {
	const [d, setD] = useState<Draft>(() => draftOf(goal, today));
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		if (open) setD(draftOf(goal, today));
	}, [open, goal, today]);
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

	const save = async () => {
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
				d.metric === "finance"
					? { measure: d.measure, per: d.per, ...(d.measure === "category_spend" ? { category: d.category } : {}), ...(d.measure === "merchant_spend" ? { merchant: d.merchant.trim() } : {}) }
					: null,
			start_date: d.start_date,
			target_date: d.target_date || null,
		};
		setBusy(true);
		try {
			if (goal) await updateGoal(goal.id, body);
			else await createGoal(body);
			toast.success(goal ? "Goal saved" : "Goal added");
			onOpenChange(false);
			onSaved();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={`${dialogContentClass} max-w-lg`}>
				<div>
					<DialogTitle className="text-lg font-semibold">{goal ? "Edit goal" : "New goal"}</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">Give it a number and a date if you can, so the app can tell you whether you're on pace.</DialogDescription>
				</div>
				<form
					className="grid gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<TextField label="Goal" value={d.title} onChange={(v) => set("title", v)} placeholder="Run a half marathon" required autoFocus={!goal} />
					<TextField label="Why it matters" value={d.why} onChange={(v) => set("why", v)} placeholder="Optional" />
					<div className="grid grid-cols-2 gap-3">
						<SelectField label="Area" value={d.area} onChange={(v) => v && set("area", v)} options={AREAS.map((a) => ({ value: a, label: cap(a) }))} />
						<SelectField label="Horizon" value={d.horizon} onChange={(v) => v && set("horizon", v)} options={(["week", "month", "quarter", "year", "someday"] as const).map((h) => ({ value: h, label: cap(h) }))} />
					</div>
					<SelectField
						label="Measured by"
						value={d.metric}
						onChange={(v) => v && set("metric", v)}
						options={[
							{ value: "manual", label: "A number I check in" },
							{ value: "habits", label: "Its habits' completion rate" },
							{ value: "finance", label: "My transactions" },
							{ value: "none", label: "Not measured" },
						]}
					/>
					{d.metric === "finance" && (
						<div className="grid grid-cols-2 gap-3">
							<SelectField
								label="Measure"
								value={d.measure}
								onChange={(v) => v && set("measure", v)}
								options={[
									{ value: "category_spend", label: "Spend in a category" },
									{ value: "merchant_spend", label: "Spend at a merchant" },
									{ value: "total_spend", label: "Total spend" },
									{ value: "net_savings", label: "Net savings" },
									{ value: "income", label: "Income" },
								]}
							/>
							<SelectField
								label="Judged"
								value={d.per}
								onChange={(v) => v && set("per", v)}
								options={[
									{ value: "month", label: "Each month" },
									{ value: "goal_period", label: "In total since start" },
								]}
							/>
							{d.measure === "category_spend" && <SelectField label="Category" value={d.category || null} onChange={(v) => set("category", v ?? "")} options={CATEGORIES.map((c) => ({ value: c as string, label: c }))} placeholder="Choose a category" />}
							{d.measure === "merchant_spend" && <TextField label="Merchant" value={d.merchant} onChange={(v) => set("merchant", v)} placeholder="Albert Heijn" required />}
						</div>
					)}
					{d.metric !== "none" && (
						<div className="grid grid-cols-2 gap-3">
							<SelectField
								label="Direction"
								value={d.direction}
								onChange={(v) => v && set("direction", v)}
								options={[
									{ value: "at_least", label: "Reach at least" },
									{ value: "at_most", label: "Stay at most" },
								]}
							/>
							<NumberField label={d.metric === "habits" ? "Target (%)" : "Target"} value={d.target_value} onChange={(v) => set("target_value", v)} step={d.metric === "habits" ? 5 : 1} />
							{d.metric === "manual" && (
								<>
									<NumberField label="Starting value" value={d.baseline_value} onChange={(v) => set("baseline_value", v)} />
									<TextField label="Unit" value={d.unit} onChange={(v) => set("unit", v)} placeholder="kg" />
									<SelectField
										label="Progress is"
										value={d.aggregate}
										onChange={(v) => v && set("aggregate", v)}
										options={[
											{ value: "latest", label: "The latest check-in" },
											{ value: "sum", label: "The sum of check-ins" },
										]}
									/>
								</>
							)}
						</div>
					)}
					<div className="grid grid-cols-2 gap-3">
						<DateField label="Start" value={d.start_date} onChange={(v) => set("start_date", v)} required />
						<DateField label="Target date" value={d.target_date} onChange={(v) => set("target_date", v)} />
					</div>
					<div className="flex justify-end gap-2">
						<DialogClose render={<Button variant="outline" type="button" />}>Cancel</DialogClose>
						<Button type="submit" disabled={busy}>
							{goal ? "Save" : "Add goal"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function DateField({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
	return (
		<Field className="grid gap-1.5">
			<FieldLabel className={labelClass}>{label}</FieldLabel>
			<Input type="date" value={value} onChange={(e) => onChange(e.currentTarget.value)} required={required} className={inputClass} />
		</Field>
	);
}
