// Form fields that need a picker: dates (month grid in a sheet) and numbers.
import { useState } from "react";
import { View } from "react-native";
import { shortDate } from "@/lib/dates";
import { Button, Card, Field, SelectRow, Sheet } from "@/ui";
import { MonthGrid } from "./month-grid";
import { useOnChange } from "@/lib/use-on-change";

export function DateField({ label, value, onChange, today, optional }: { label: string; value: string; onChange: (v: string) => void; today: string; optional?: boolean }) {
	const [open, setOpen] = useState(false);
	const [month, setMonth] = useState(value || today);
	return (
		<View style={{ flex: 1 }}>
			<SelectRow label={label} value={value ? shortDate(value, { day: "numeric", month: "short", year: "numeric" }) : ""} placeholder={optional ? "None" : "Choose"} onPress={() => (setMonth(value || today), setOpen(true))} />
			<Sheet visible={open} title={label} onClose={() => setOpen(false)}>
				<Card>
					<MonthGrid
						month={month}
						onMonthChange={setMonth}
						today={today}
						dayStyle={(d) => ({ selected: d === value })}
						onPressDay={(d) => {
							onChange(d);
							setOpen(false);
						}}
					/>
				</Card>
				{optional && value && (
					<Button
						title="Clear date"
						variant="secondary"
						onPress={() => {
							onChange("");
							setOpen(false);
						}}
					/>
				)}
			</Sheet>
		</View>
	);
}

/** A decimal number field; null when empty. */
export function NumberField({ label, value, onChange, placeholder }: { label: string; value: number | null; onChange: (v: number | null) => void; placeholder?: string }) {
	const [text, setText] = useState(value === null ? "" : String(value));
	useOnChange([value], () => setText((t) => (Number(t.replace(",", ".")) === value ? t : value === null ? "" : String(value))));
	return (
		<View style={{ flex: 1 }}>
			<Field
				label={label}
				value={text}
				placeholder={placeholder}
				keyboardType="decimal-pad"
				onChangeText={(t) => {
					setText(t);
					const n = Number(t.replace(",", "."));
					onChange(t.trim() === "" || !Number.isFinite(n) ? null : n);
				}}
			/>
		</View>
	);
}
