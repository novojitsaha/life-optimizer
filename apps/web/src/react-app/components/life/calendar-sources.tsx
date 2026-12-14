// Google calendars imported by their secret iCal address. The import is
// one-way: events show here read-only and refresh every 30 minutes.
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { RefreshCw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { CalendarSourceInfo } from "@life-optimizer/shared/life";
import { addCalendar, deleteCalendar, listCalendars, syncCalendar } from "@/api";
import { Button, TextField, dialogBackdropClass, dialogContentClass } from "./ui";

const ago = (iso: string | null) => {
	if (!iso) return "never";
	const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
	return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
};

export function CalendarSources({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged: () => void }) {
	const [sources, setSources] = useState<CalendarSourceInfo[] | null>(null);
	const [name, setName] = useState("Google Calendar");
	const [url, setUrl] = useState("");
	const [busy, setBusy] = useState<string | null>(null);
	const load = useCallback(() => {
		listCalendars().then(setSources, (e: Error) => toast.error(e.message));
	}, []);
	useEffect(() => {
		if (open) load();
	}, [open, load]);

	const run = async (key: string, f: () => Promise<string>) => {
		setBusy(key);
		try {
			toast.success(await f());
			load();
			onChanged();
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(null);
		}
	};

	return (
		<Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
			<DialogBackdrop className={dialogBackdropClass} />
			<DialogContent className={`${dialogContentClass} max-w-lg`}>
				<div>
					<DialogTitle className="text-lg font-semibold">Imported calendars</DialogTitle>
					<DialogDescription className="text-sm text-muted-foreground">
						In Google Calendar, open Settings, choose the calendar, and copy <b>Secret address in iCal format</b>. Its events show here read-only and refresh every 30 minutes.
					</DialogDescription>
				</div>
				{sources && sources.length > 0 && (
					<ul className="grid gap-2">
						{sources.map((s) => (
							<li key={s.id} className="flex items-center gap-3 rounded-lg border p-3">
								<span aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ background: s.color ?? "var(--chart-2)" }} />
								<div className="min-w-0 flex-1">
									<p className="truncate text-sm font-medium">{s.name}</p>
									<p className="truncate text-xs text-muted-foreground">
										{s.event_count} events · synced {ago(s.last_synced_at)} · {s.url_hint}
									</p>
									{s.last_error && <p className="text-xs text-destructive">{s.last_error}</p>}
								</div>
								<Button variant="ghost" size="icon-sm" aria-label={`Sync ${s.name} now`} disabled={!!busy} onClick={() => void run(`sync-${s.id}`, async () => `${(await syncCalendar(s.id)).events} events synced`)}>
									<RefreshCw className={busy === `sync-${s.id}` ? "animate-spin" : undefined} />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={`Remove ${s.name}`}
									data-agent-confirm="Removes the calendar and its imported events"
									disabled={!!busy}
									onClick={() => void run(`del-${s.id}`, async () => (await deleteCalendar(s.id), `${s.name} removed`))}
								>
									<Trash2 />
								</Button>
							</li>
						))}
					</ul>
				)}
				<form
					className="grid gap-3 rounded-lg border border-dashed p-3"
					onSubmit={(e) => {
						e.preventDefault();
						void run("add", async () => {
							const r = await addCalendar({ name: name.trim() || "Google Calendar", url: url.trim() });
							setUrl("");
							return `Imported ${r.events} events`;
						});
					}}
				>
					<TextField label="Name" value={name} onChange={setName} />
					<TextField label="Secret iCal address" value={url} onChange={setUrl} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" required />
					<div className="flex justify-end gap-2">
						<DialogClose render={<Button variant="outline" type="button" />}>Close</DialogClose>
						<Button type="submit" disabled={!!busy || !url.trim()}>
							{busy === "add" ? "Importing…" : "Import"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
