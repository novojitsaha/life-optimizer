// Add or edit a calendar event (sheet). A repeating event asks which
// occurrences a change applies to. Imported (Google) events open read-only.
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { CalendarEvent, EditScope, EventInput, Occurrence } from "@life-optimizer/shared/life";
import { createEvent, deleteEvent, getEvent, updateEvent } from "@/lib/api";
import { addDays, daysBetween, shortDate, toWall } from "@/lib/dates";
import { confirm, showError, success } from "@/lib/notify";
import { Button, Card, Field, Picker, Segmented, SelectRow, Sheet, SwitchRow, Txt, VStack } from "@/ui";
import { DateField } from "./fields";
import { useOnChange } from "@/lib/use-on-change";

const REPEATS = [
	{ value: "", label: "Does not repeat" },
	{ value: "FREQ=DAILY", label: "Every day" },
	{ value: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", label: "Every weekday (Mon–Fri)" },
	{ value: "FREQ=WEEKLY", label: "Every week" },
	{ value: "FREQ=WEEKLY;INTERVAL=2", label: "Every 2 weeks" },
	{ value: "FREQ=MONTHLY", label: "Every month" },
	{ value: "FREQ=YEARLY", label: "Every year" },
];
const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

interface Draft {
	title: string;
	allDay: boolean;
	date: string;
	startTime: string;
	endDate: string;
	endTime: string;
	repeat: string;
	location: string;
	notes: string;
}

const withWeekday = (rule: string, date: string) => (rule === "FREQ=WEEKLY" || rule === "FREQ=WEEKLY;INTERVAL=2" ? `${rule};BYDAY=${BYDAY[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]}` : rule);
const stripWeekday = (rule: string) => rule.replace(/^(FREQ=WEEKLY(?:;INTERVAL=2)?);BYDAY=(MO|TU|WE|TH|FR|SA|SU)$/, "$1");
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function draftFrom(o: Occurrence | null, defaultDate: string, tz: string, rrule: string | null): Draft {
	if (!o) return { title: "", allDay: false, date: defaultDate, startTime: "09:00", endDate: defaultDate, endTime: "10:00", repeat: "", location: "", notes: "" };
	const base = { title: o.title, location: o.location ?? "", notes: o.notes ?? "", repeat: rrule ? stripWeekday(rrule.replace(/^RRULE:/, "")) : "" };
	if (o.all_day) return { ...base, allDay: true, date: o.start, endDate: addDays(o.end, -1), startTime: "09:00", endTime: "10:00" };
	const s = toWall(o.start, tz);
	const e = toWall(o.end, tz);
	return { ...base, allDay: false, date: s.slice(0, 10), startTime: s.slice(11), endDate: e.slice(0, 10), endTime: e.slice(11) };
}

export function EventEditor({ open, onClose, occurrence, defaultDate, today, tz, onSaved }: { open: boolean; onClose: () => void; occurrence: Occurrence | null; defaultDate: string; today: string; tz: string; onSaved: () => void }) {
	const [event, setEvent] = useState<CalendarEvent | null>(null);
	const [d, setD] = useState<Draft>(() => draftFrom(occurrence, defaultDate, tz, null));
	const [initial, setInitial] = useState<Draft>(d);
	const [scope, setScope] = useState<EditScope>("this");
	const [picking, setPicking] = useState(false);

	useOnChange([open, occurrence, defaultDate, tz], () => {
		if (!open) return;
		setScope("this");
		setEvent(null);
		const fresh = draftFrom(occurrence, defaultDate, tz, null);
		setD(fresh);
		setInitial(fresh);
	});
	useEffect(() => {
		if (!open) return;
		if (occurrence && !occurrence.read_only) {
			getEvent(occurrence.event_id).then((e) => {
				setEvent(e);
				const withRule = draftFrom(occurrence, defaultDate, tz, e.rrule);
				setD(withRule);
				setInitial(withRule);
			}, showError);
		}
	}, [open, occurrence, defaultDate, tz]);

	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
	const readOnly = !!occurrence?.read_only;
	const recurring = !!occurrence?.recurring;
	const customRule = d.repeat && !REPEATS.some((r) => r.value === d.repeat);
	const repeatOptions = customRule ? [...REPEATS, { value: d.repeat, label: "Custom (kept as is)" }] : REPEATS;
	const timesChanged = d.allDay !== initial.allDay || d.date !== initial.date || d.endDate !== initial.endDate || (!d.allDay && (d.startTime !== initial.startTime || d.endTime !== initial.endTime));

	function times(): Pick<EventInput, "all_day" | "start" | "end"> {
		let date = d.date;
		let endDate = d.endDate;
		if (occurrence && recurring && scope === "all" && event) {
			const shift = daysBetween(occurrence.occurrence_date, d.date);
			const first = event.all_day ? event.start : toWall(event.start, event.timezone).slice(0, 10);
			date = addDays(first, shift);
			endDate = addDays(date, daysBetween(d.date, d.endDate));
		}
		return d.allDay ? { all_day: true, start: date, end: endDate } : { all_day: false, start: `${date}T${d.startTime}`, end: `${endDate}T${d.endTime}` };
	}

	const save = async () => {
		if (!d.title.trim()) return showError(new Error("Give the event a title."));
		if (!d.allDay && (!TIME.test(d.startTime) || !TIME.test(d.endTime))) return showError(new Error("Write times as HH:MM, for example 09:30."));
		if (d.allDay ? d.endDate < d.date : `${d.endDate}T${d.endTime}` <= `${d.date}T${d.startTime}`) return showError(new Error("The end must be after the start."));
		try {
			const rrule = d.repeat ? withWeekday(d.repeat, d.date) : null;
			if (!occurrence) {
				await createEvent({ title: d.title.trim(), ...times(), timezone: tz, rrule, location: d.location || null, notes: d.notes || null } as EventInput);
			} else {
				const patch: Partial<EventInput> = {};
				if (d.title !== initial.title) patch.title = d.title.trim();
				if (d.location !== initial.location) patch.location = d.location || null;
				if (d.notes !== initial.notes) patch.notes = d.notes || null;
				if (timesChanged) Object.assign(patch, times());
				if (d.repeat !== initial.repeat && (!recurring || scope !== "this")) patch.rrule = rrule;
				if (Object.keys(patch).length) await updateEvent(occurrence.event_id, patch, recurring ? scope : undefined, occurrence.occurrence_date);
			}
			success();
			onClose();
			onSaved();
		} catch (e) {
			showError(e);
		}
	};

	const remove = () => {
		if (!occurrence) return;
		const label = recurring ? (scope === "this" ? "Delete this one" : scope === "following" ? "Delete from here" : "Delete series") : "Delete";
		confirm(`${label}?`, `"${occurrence.title}" will be removed from the calendar.`, label, async () => {
			try {
				await deleteEvent(occurrence.event_id, recurring ? scope : undefined, occurrence.occurrence_date);
				onClose();
				onSaved();
			} catch (e) {
				showError(e);
			}
		});
	};

	if (readOnly && occurrence) {
		return (
			<Sheet visible={open} title={occurrence.title} onClose={onClose}>
				<Txt variant="small" muted>
					{shortDate(occurrence.occurrence_date, { weekday: "long", day: "numeric", month: "long" })}
					{occurrence.all_day ? " · All day" : ` · ${toWall(occurrence.start, tz).slice(11)}–${toWall(occurrence.end, tz).slice(11)}`}
				</Txt>
				{occurrence.location && <Txt>📍 {occurrence.location}</Txt>}
				{occurrence.notes && <Txt muted>{occurrence.notes}</Txt>}
				<Card>
					<Txt variant="small" muted>
						Imported from Google Calendar. Change it there; it syncs here every 30 minutes.
					</Txt>
				</Card>
			</Sheet>
		);
	}

	return (
		<Sheet visible={open} title={occurrence ? "Edit event" : "New event"} onClose={onClose} action={{ title: occurrence ? "Save" : "Add", onPress: save }}>
			<VStack gap={14}>
				<Txt variant="small" muted>
					Times are in {tz.replace(/_/g, " ")}.
				</Txt>
				<Field label="Title" value={d.title} onChangeText={(v) => set("title", v)} placeholder="Gym" autoFocus={!occurrence} />
				<Card style={{ paddingVertical: 10 }}>
					<SwitchRow label="All day" value={d.allDay} onChange={(v) => set("allDay", v)} />
				</Card>
				<View style={{ flexDirection: "row", gap: 10 }}>
					<DateField label={d.allDay ? "First day" : "Starts"} value={d.date} today={today} onChange={(v) => setD((x) => ({ ...x, date: v, endDate: v > x.endDate || x.endDate === x.date ? v : x.endDate }))} />
					{!d.allDay && (
						<View style={{ flex: 1 }}>
							<Field label="Start time" value={d.startTime} onChangeText={(v) => set("startTime", v)} placeholder="09:00" keyboardType="numbers-and-punctuation" maxLength={5} />
						</View>
					)}
				</View>
				<View style={{ flexDirection: "row", gap: 10 }}>
					<DateField label={d.allDay ? "Last day" : "Ends"} value={d.endDate} today={today} onChange={(v) => set("endDate", v)} />
					{!d.allDay && (
						<View style={{ flex: 1 }}>
							<Field label="End time" value={d.endTime} onChangeText={(v) => set("endTime", v)} placeholder="10:00" keyboardType="numbers-and-punctuation" maxLength={5} />
						</View>
					)}
				</View>
				{!(recurring && scope === "this") && <SelectRow label="Repeat" value={repeatOptions.find((r) => r.value === d.repeat)?.label} onPress={() => setPicking(true)} />}
				<Field label="Location" value={d.location} onChangeText={(v) => set("location", v)} placeholder="Optional" />
				<Field label="Notes" value={d.notes} onChangeText={(v) => set("notes", v)} multiline />
				{recurring && (
					<VStack gap={6}>
						<Txt variant="small" muted>
							Apply changes to
						</Txt>
						<Segmented
							value={scope}
							onChange={setScope}
							options={[
								{ value: "this", label: "This event" },
								{ value: "following", label: "And following" },
								{ value: "all", label: "All" },
							]}
						/>
					</VStack>
				)}
				{occurrence && <Button title={recurring ? (scope === "this" ? "Delete this one" : scope === "following" ? "Delete from here" : "Delete series") : "Delete event"} variant="destructive" onPress={remove} />}
			</VStack>
			<Picker visible={picking} title="Repeat" options={repeatOptions} value={d.repeat} onPick={(v) => set("repeat", v)} onClose={() => setPicking(false)} />
		</Sheet>
	);
}
