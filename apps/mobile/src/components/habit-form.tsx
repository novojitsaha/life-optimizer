// Add or edit a habit (sheet). `habit` null = add.
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { Habit, HabitInput } from "@life-optimizer/shared/life";
import { createHabit, listGoals, updateHabit } from "@/lib/api";
import { showError, success } from "@/lib/notify";
import { Field, Picker, Segmented, SelectRow, Sheet, Stepper, Txt, VStack, useColors } from "@/ui";
import { useOnChange } from "@/lib/use-on-change";

const DAYS = [
	{ bit: 1, label: "Mon" },
	{ bit: 2, label: "Tue" },
	{ bit: 4, label: "Wed" },
	{ bit: 8, label: "Thu" },
	{ bit: 16, label: "Fri" },
	{ bit: 32, label: "Sat" },
	{ bit: 64, label: "Sun" },
];
const SCHEDULES = [
	{ value: "daily", label: "Every day" },
	{ value: "weekdays", label: "On chosen days" },
	{ value: "per_week", label: "A number of times a week" },
] as const;

type Draft = { name: string; kind: "build" | "avoid"; schedule: "daily" | "weekdays" | "per_week"; weekdays: number; per_week: number; target_count: number; unit: string; goal_id: string | null };
const blank: Draft = { name: "", kind: "build", schedule: "daily", weekdays: 31, per_week: 3, target_count: 1, unit: "", goal_id: null };
const fromHabit = (h: Habit): Draft => ({ name: h.name, kind: h.kind, schedule: h.schedule, weekdays: h.weekdays ?? 31, per_week: h.per_week ?? 3, target_count: h.target_count, unit: h.unit ?? "", goal_id: h.goal_id });

export function HabitForm({ open, onClose, habit, onSaved }: { open: boolean; onClose: () => void; habit: Habit | null; onSaved: () => void }) {
	const c = useColors();
	const [d, setD] = useState<Draft>(blank);
	const [goals, setGoals] = useState<{ value: string; label: string }[]>([]);
	const [picking, setPicking] = useState<"schedule" | "goal" | null>(null);
	useOnChange([open, habit], () => {
		if (open) setD(habit ? fromHabit(habit) : blank);
	});
	useEffect(() => {
		if (!open) return;
		listGoals("active").then((r) => setGoals(r.goals.map((g) => ({ value: g.id, label: g.title }))), () => setGoals([]));
	}, [open, habit]);
	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

	const save = async () => {
		if (!d.name.trim()) return showError(new Error("Give the habit a name."));
		if (d.schedule === "weekdays" && !d.weekdays) return showError(new Error("Pick at least one weekday."));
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
		try {
			if (habit) await updateHabit(habit.id, body);
			else await createHabit(body);
			success();
			onClose();
			onSaved();
		} catch (e) {
			showError(e);
		}
	};

	return (
		<Sheet visible={open} title={habit ? "Edit habit" : "New habit"} onClose={onClose} action={{ title: habit ? "Save" : "Add", onPress: save }}>
			<VStack gap={16}>
				<Txt variant="small" muted>
					Build a habit you want to do, or avoid a vice. You tick it off each day.
				</Txt>
				<Field label="Name" value={d.name} onChangeText={(v) => set("name", v)} placeholder={d.kind === "avoid" ? "No sugar" : "Read 20 minutes"} autoFocus={!habit} />
				<Segmented
					value={d.kind}
					onChange={(v) => set("kind", v)}
					options={[
						{ value: "build", label: "Build a habit" },
						{ value: "avoid", label: "Avoid a vice" },
					]}
				/>
				<SelectRow label="When" value={SCHEDULES.find((s) => s.value === d.schedule)?.label} onPress={() => setPicking("schedule")} />
				{d.schedule === "weekdays" && (
					<View style={{ flexDirection: "row", gap: 4 }}>
						{DAYS.map((x) => {
							const on = !!(d.weekdays & x.bit);
							return (
								<Pressable
									key={x.bit}
									accessibilityRole="checkbox"
									accessibilityState={{ checked: on }}
									onPress={() => set("weekdays", d.weekdays ^ x.bit)}
									style={{ flex: 1, height: 36, borderRadius: 8, borderWidth: 1, borderColor: on ? c.primary : c.border, backgroundColor: on ? c.primary : c.card, alignItems: "center", justifyContent: "center" }}
								>
									<Text style={{ color: on ? c.primaryForeground : c.foreground, fontSize: 13 }}>{x.label}</Text>
								</Pressable>
							);
						})}
					</View>
				)}
				{d.schedule === "per_week" && <Stepper label="Times a week" value={d.per_week} onChange={(v) => set("per_week", v)} min={1} max={7} />}
				{d.kind === "build" && (
					<View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
						<Stepper label="Daily target" value={d.target_count} onChange={(v) => set("target_count", v)} min={1} max={100} hint="1 = a simple tick" />
						{d.target_count > 1 && (
							<View style={{ flex: 1 }}>
								<Field label="Unit" value={d.unit} onChangeText={(v) => set("unit", v)} placeholder="glasses" />
							</View>
						)}
					</View>
				)}
				{goals.length > 0 && <SelectRow label="Counts toward goal" value={goals.find((g) => g.value === d.goal_id)?.label} placeholder="No goal" onPress={() => setPicking("goal")} />}
			</VStack>
			<Picker visible={picking === "schedule"} title="When" options={[...SCHEDULES]} value={d.schedule} onPick={(v) => set("schedule", v)} onClose={() => setPicking(null)} />
			<Picker visible={picking === "goal"} title="Counts toward goal" options={[{ value: "", label: "No goal" }, ...goals]} value={d.goal_id ?? ""} onPick={(v) => set("goal_id", v || null)} onClose={() => setPicking(null)} />
		</Sheet>
	);
}
