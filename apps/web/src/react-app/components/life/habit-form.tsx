import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Habit, HabitInput } from "@life-optimizer/shared/life";
import { createHabit, listGoals, updateHabit } from "@/api";
import { Button, NumberField, SelectField, TextField, dialogBackdropClass, dialogContentClass, labelClass, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "./ui";

const DAYS = [
	{ bit: 1, label: "Mon" },
	{ bit: 2, label: "Tue" },
	{ bit: 4, label: "Wed" },
	{ bit: 8, label: "Thu" },
	{ bit: 16, label: "Fri" },
	{ bit: 32, label: "Sat" },
	{ bit: 64, label: "Sun" },
];

type Draft = Pick<HabitInput, "name" | "kind" | "schedule" | "target_count"> & { weekdays: number; per_week: number; unit: string; goal_id: string | null };

const blank: Draft = { name: "", kind: "build", schedule: "daily", weekdays: 31, per_week: 3, target_count: 1, unit: "", goal_id: null };

const fromHabit = (h: Habit): Draft => ({
	name: h.name,
	kind: h.kind,
	schedule: h.schedule,
	weekdays: h.weekdays ?? 31,
	per_week: h.per_week ?? 3,
	target_count: h.target_count,
	unit: h.unit ?? "",
	goal_id: h.goal_id,
});

/** Add or edit a habit. `habit` null = add. */
export function HabitForm({ open, onOpenChange, habit, onSaved }: { open: boolean; onOpenChange: (open: boolean) => void; habit: Habit | null; onSaved: () => void }) {
	const [d, setD] = useState<Draft>(blank);
	const [goals, setGoals] = useState<{ value: string; label: string }[]>([]);
	const [saving, setSaving] = useState(false);
	useEffect(() => {
		if (!open) return;
		setD(habit ? fromHabit(habit) : blank);
		listGoals("active").then((r) => setGoals(r.goals.map((g) => ({ value: g.id, label: g.title }))), () => setGoals([]));
	}, [open, habit]);
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

	const save = async () => {
		if (!d.name.trim()) return toast.error("Give the habit a name.");
		if (d.schedule === "weekdays" && !d.weekdays) return toast.error("Pick at least one weekday.");
		const body: Partial<HabitInput> = {
			name: d.name.trim(),
			kind: d.kind,
			schedule: d.schedule,
			weekdays: d.schedule === "weekdays" ? d.weekdays : null,
			per_week: d.schedule === "per_week" ? d.per_week : null,
			target_count: d.kind === "avoid" ? 1 : d.target_count,
			unit: d.kind === "avoid" || d.target_count <= 1 ? null : d.unit.trim() || null,
			goal_id: d.goal_id || null,
		};
		setSaving(true);
		try {
			if (habit) await updateHabit(habit.id, body);
			else await createHabit(body);
			toast.success(habit ? "Habit saved" : "Habit added");
			onOpenChange(false);
			onSaved();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setSaving(false);
		}
	};

	const dayValues = DAYS.filter((x) => d.weekdays & x.bit).map((x) => String(x.bit));
	return (
		<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={dialogContentClass}>
				<div>
					<DialogTitle className="text-lg font-semibold">{habit ? "Edit habit" : "New habit"}</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">Build a habit you want to do, or avoid a vice. You tick it off each day.</DialogDescription>
				</div>
				<form
					className="grid gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<TextField label="Name" value={d.name} onChange={(v) => set("name", v)} placeholder={d.kind === "avoid" ? "No sugar" : "Read 20 minutes"} required autoFocus />
					<div className="grid gap-1.5">
						<span className={labelClass} id="habit-kind-label">
							Kind
						</span>
						<SegmentedControl aria-labelledby="habit-kind-label" value={d.kind} onValueChange={(v) => v && set("kind", v as Draft["kind"])} className={segmentedClass}>
							<SegmentedControlIndicator className={segmentedIndicatorClass} />
							<SegmentedControlItem value="build" className={segmentedItemClass}>
								Build a habit
							</SegmentedControlItem>
							<SegmentedControlItem value="avoid" className={segmentedItemClass}>
								Avoid a vice
							</SegmentedControlItem>
						</SegmentedControl>
					</div>
					<SelectField
						label="When"
						value={d.schedule}
						onChange={(v) => v && set("schedule", v)}
						options={[
							{ value: "daily", label: "Every day" },
							{ value: "weekdays", label: "On chosen days" },
							{ value: "per_week", label: "A number of times a week" },
						]}
					/>
					{d.schedule === "weekdays" && (
						<ToggleGroup
							multiple
							aria-label="Days"
							value={dayValues}
							onValueChange={(v) => set("weekdays", v.reduce((m, x) => m | Number(x), 0))}
							className="flex flex-wrap gap-1"
						>
							{DAYS.map((x) => (
								<Toggle
									key={x.bit}
									value={String(x.bit)}
									className="h-8 w-11 rounded-lg border border-border text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-pressed:border-primary data-pressed:bg-primary data-pressed:text-primary-foreground"
								>
									{x.label}
								</Toggle>
							))}
						</ToggleGroup>
					)}
					{d.schedule === "per_week" && <NumberField label="Times a week" value={d.per_week} onChange={(v) => set("per_week", v ?? 1)} min={1} max={7} />}
					{d.kind === "build" && (
						<div className="grid grid-cols-2 gap-3">
							<NumberField label="Daily target" value={d.target_count} onChange={(v) => set("target_count", v ?? 1)} min={1} max={100} description="1 = a simple tick" />
							{d.target_count > 1 && <TextField label="Unit" value={d.unit} onChange={(v) => set("unit", v)} placeholder="glasses" />}
						</div>
					)}
					{goals.length > 0 && <SelectField label="Counts toward goal" value={d.goal_id} onChange={(v) => set("goal_id", v)} options={[{ value: "", label: "No goal" }, ...goals]} placeholder="No goal" />}
					<div className="flex justify-end gap-2 pt-1">
						<DialogClose render={<Button variant="outline" type="button" />}>Cancel</DialogClose>
						<Button type="submit" disabled={saving}>
							{habit ? "Save habit" : "Add habit"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
