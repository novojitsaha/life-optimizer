// Add or edit a calendar event. A repeating event asks which occurrences a
// change applies to: this one, this and the following ones, or all of them.
// Imported (Google) events open read-only.
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { ExternalLink, MapPin, Repeat, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { CalendarEvent, EditScope, EventInput, Occurrence } from "@life-optimizer/shared/life";
import { createEvent, deleteEvent, getEvent, updateEvent } from "@/api";
import { addDays, daysBetween, shortDate, toWall } from "@/lib/dates";
import { Button, SelectField, TextField, inputClass, labelClass, segmentedClass, segmentedIndicatorClass, segmentedItemClass, dialogBackdropClass, dialogContentClass } from "./ui";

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

/** A weekly rule fixed to the start's weekday, so moving the start moves the series' day. */
const withWeekday = (rule: string, date: string) => (rule === "FREQ=WEEKLY" || rule === "FREQ=WEEKLY;INTERVAL=2" ? `${rule};BYDAY=${BYDAY[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]}` : rule);
const stripWeekday = (rule: string) => rule.replace(/^(FREQ=WEEKLY(?:;INTERVAL=2)?);BYDAY=(MO|TU|WE|TH|FR|SA|SU)$/, "$1");

function draftFrom(o: Occurrence | null, defaultDate: string, defaultTime: string | null, tz: string, rrule: string | null): Draft {
	if (!o) {
		const hour = defaultTime ?? "09:00";
		const endHour = `${String(Math.min(23, Number(hour.slice(0, 2)) + 1)).padStart(2, "0")}:${hour.slice(3)}`;
		return { title: "", allDay: false, date: defaultDate, startTime: hour, endDate: defaultDate, endTime: endHour, repeat: "", location: "", notes: "" };
	}
	const base = { title: o.title, location: o.location ?? "", notes: o.notes ?? "", repeat: rrule ? stripWeekday(rrule.replace(/^RRULE:/, "")) : "" };
	if (o.all_day) return { ...base, allDay: true, date: o.start, endDate: addDays(o.end, -1), startTime: "09:00", endTime: "10:00" };
	const s = toWall(o.start, tz);
	const e = toWall(o.end, tz);
	return { ...base, allDay: false, date: s.slice(0, 10), startTime: s.slice(11), endDate: e.slice(0, 10), endTime: e.slice(11) };
}

export function EventEditor({
	open,
	onOpenChange,
	occurrence,
	defaultDate,
	defaultTime = null,
	tz,
	onSaved,
}: {
	open: boolean;
	onOpenChange: (o: boolean) => void;
	occurrence: Occurrence | null;
	defaultDate: string;
	defaultTime?: string | null;
	tz: string;
	onSaved: () => void;
}) {
	const [event, setEvent] = useState<CalendarEvent | null>(null);
	const [d, setD] = useState<Draft>(() => draftFrom(occurrence, defaultDate, defaultTime, tz, null));
	const [initial, setInitial] = useState<Draft>(d);
	const [scope, setScope] = useState<EditScope>("this");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (!open) return;
		setScope("this");
		setEvent(null);
		const fresh = draftFrom(occurrence, defaultDate, defaultTime, tz, null);
		setD(fresh);
		setInitial(fresh);
		if (occurrence && !occurrence.read_only) {
			getEvent(occurrence.event_id).then((e) => {
				setEvent(e);
				const withRule = draftFrom(occurrence, defaultDate, defaultTime, tz, e.rrule);
				setD(withRule);
				setInitial(withRule);
			}, (e: Error) => toast.error(e.message));
		}
	}, [open, occurrence, defaultDate, defaultTime, tz]);

	const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
	const readOnly = !!occurrence?.read_only;
	const recurring = !!occurrence?.recurring;
	const customRule = d.repeat && !REPEATS.some((r) => r.value === d.repeat);
	const repeatOptions = customRule ? [...REPEATS, { value: d.repeat, label: "Custom (kept as is)" }] : REPEATS;

	const timesChanged = d.allDay !== initial.allDay || d.date !== initial.date || d.endDate !== initial.endDate || (!d.allDay && (d.startTime !== initial.startTime || d.endTime !== initial.endTime));

	function times(): Pick<EventInput, "all_day" | "start" | "end"> {
		// Editing the whole series moves its first occurrence by the same number of days.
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
		if (!d.title.trim()) return toast.error("Give the event a title.");
		if (d.allDay ? d.endDate < d.date : `${d.endDate}T${d.endTime}` <= `${d.date}T${d.startTime}`) return toast.error("The end must be after the start.");
		setBusy(true);
		try {
			const rrule = d.repeat ? withWeekday(d.repeat, d.date) : null;
			if (!occurrence) {
				await createEvent({ title: d.title.trim(), ...times(), timezone: tz, rrule, location: d.location || null, notes: d.notes || null } as EventInput);
				toast.success("Event added");
			} else {
				const patch: Partial<EventInput> = {};
				if (d.title !== initial.title) patch.title = d.title.trim();
				if (d.location !== initial.location) patch.location = d.location || null;
				if (d.notes !== initial.notes) patch.notes = d.notes || null;
				if (timesChanged) Object.assign(patch, times());
				if (d.repeat !== initial.repeat && (!recurring || scope !== "this")) patch.rrule = rrule;
				if (Object.keys(patch).length) await updateEvent(occurrence.event_id, patch, recurring ? scope : undefined, occurrence.occurrence_date);
				toast.success("Event saved");
			}
			onOpenChange(false);
			onSaved();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
		}
	};

	const remove = async () => {
		if (!occurrence) return;
		setBusy(true);
		try {
			await deleteEvent(occurrence.event_id, recurring ? scope : undefined, occurrence.occurrence_date);
			toast.success(recurring && scope === "this" ? "This occurrence was deleted" : "Event deleted");
			onOpenChange(false);
			onSaved();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
		}
	};

	if (readOnly && occurrence) {
		return (
			<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
				<DialogBackdrop className={dialogBackdropClass} />
				<DialogContent className={dialogContentClass}>
					<div className="grid gap-1">
						<DialogTitle className="text-lg font-semibold">{occurrence.title}</DialogTitle>
						<DialogDescription className="text-sm text-muted-foreground">
							{shortDate(occurrence.occurrence_date, { weekday: "long", day: "numeric", month: "long" })}
							{occurrence.all_day ? " · All day" : ` · ${toWall(occurrence.start, tz).slice(11)}–${toWall(occurrence.end, tz).slice(11)}`}
						</DialogDescription>
					</div>
					{occurrence.location && (
						<p className="flex items-center gap-2 text-sm">
							<MapPin className="size-4 text-muted-foreground" /> {occurrence.location}
						</p>
					)}
					{occurrence.notes && <p className="text-sm whitespace-pre-wrap text-muted-foreground">{occurrence.notes}</p>}
					<p className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
						<ExternalLink className="size-4 shrink-0" /> Imported from Google Calendar. Change it there; it syncs here every 30 minutes.
					</p>
					<div className="flex justify-end">
						<DialogClose render={<Button variant="outline" />}>Close</DialogClose>
					</div>
				</DialogContent>
			</Dialog>
		);
	}

	return (
		<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={dialogContentClass}>
				<div>
					<DialogTitle className="text-lg font-semibold">{occurrence ? "Edit event" : "New event"}</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">Times are in {tz.replace(/_/g, " ")}.</DialogDescription>
				</div>
				<form
					className="grid gap-4"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<TextField label="Title" value={d.title} onChange={(v) => set("title", v)} placeholder="Gym" required autoFocus={!occurrence} />
					<label className="flex items-center gap-2 text-sm font-medium">
						<Switch checked={d.allDay} onCheckedChange={(v) => set("allDay", v)} className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-input outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:bg-primary">
							<SwitchThumb className="block size-4 translate-x-0.5 rounded-full bg-background shadow transition-transform data-checked:translate-x-4.5" />
						</Switch>
						All day
					</label>
					<div className="grid grid-cols-2 gap-3">
						<DateTimeField label={d.allDay ? "First day" : "Starts"} type="date" value={d.date} onChange={(v) => setD((x) => ({ ...x, date: v, endDate: v > x.endDate || x.endDate === x.date ? v : x.endDate }))} />
						{!d.allDay && <DateTimeField label="Start time" type="time" value={d.startTime} onChange={(v) => set("startTime", v)} />}
						<DateTimeField label={d.allDay ? "Last day" : "Ends"} type="date" value={d.endDate} onChange={(v) => set("endDate", v)} />
						{!d.allDay && <DateTimeField label="End time" type="time" value={d.endTime} onChange={(v) => set("endTime", v)} />}
					</div>
					{!(recurring && scope === "this") && <SelectField label="Repeat" value={d.repeat} onChange={(v) => set("repeat", v ?? "")} options={repeatOptions} />}
					<TextField label="Location" value={d.location} onChange={(v) => set("location", v)} placeholder="Optional" />
					<Field className="grid gap-1.5">
						<FieldLabel className={labelClass}>Notes</FieldLabel>
						<textarea value={d.notes} onChange={(e) => set("notes", e.currentTarget.value)} rows={3} className={`${inputClass} h-auto py-1.5`} />
					</Field>
					{recurring && (
						<div className="grid gap-1.5">
							<span id="event-scope-label" className={`${labelClass} flex items-center gap-1.5`}>
								<Repeat className="size-3.5" /> Apply changes to
							</span>
							<SegmentedControl aria-labelledby="event-scope-label" value={scope} onValueChange={(v) => v && setScope(v as EditScope)} className={segmentedClass}>
								<SegmentedControlIndicator className={segmentedIndicatorClass} />
								<SegmentedControlItem value="this" className={segmentedItemClass}>
									This event
								</SegmentedControlItem>
								<SegmentedControlItem value="following" className={segmentedItemClass}>
									This and following
								</SegmentedControlItem>
								<SegmentedControlItem value="all" className={segmentedItemClass}>
									All
								</SegmentedControlItem>
							</SegmentedControl>
						</div>
					)}
					<div className="flex items-center gap-2">
						{occurrence && (
							<Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void remove()} data-agent-confirm="Deletes the event">
								<Trash2 /> {recurring ? (scope === "this" ? "Delete this one" : scope === "following" ? "Delete from here" : "Delete series") : "Delete"}
							</Button>
						)}
						<span className="flex-1" />
						<DialogClose render={<Button variant="outline" type="button" />}>Cancel</DialogClose>
						<Button type="submit" disabled={busy}>
							{occurrence ? "Save" : "Add event"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

function DateTimeField({ label, type, value, onChange }: { label: string; type: "date" | "time"; value: string; onChange: (v: string) => void }) {
	return (
		<Field className="grid gap-1.5">
			<FieldLabel className={labelClass}>{label}</FieldLabel>
			<Input type={type} value={value} onChange={(e) => e.currentTarget.value && onChange(e.currentTarget.value)} required className={inputClass} />
		</Field>
	);
}
