// The week's batch-cooking sessions on the Plan tab: when, what, how many
// portions and boxes to freeze, with a link into cooking mode. "Schedule"
// puts them in the calendar with the default rules; the chat moves them.
import { CalendarPlus, ChefHat, Snowflake } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { CookSession } from "@life-optimizer/shared/meals";
import { getCookSessions, scheduleCookSessions } from "@/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/life/ui";
import { shortDate } from "@/lib/dates";
import { href } from "@/router";

export function CookSessions({ week, hasPlan }: { week: string; hasPlan: boolean }) {
	const [sessions, setSessions] = useState<CookSession[] | null>(null);
	const [busy, setBusy] = useState(false);
	const load = useCallback(() => {
		getCookSessions(week).then(setSessions, (e: Error) => toast.error(e.message));
	}, [week]);
	useEffect(load, [load]);

	const schedule = async () => {
		setBusy(true);
		try {
			const s = await scheduleCookSessions(week);
			setSessions(s);
			toast.success(s.length ? `Added ${s.length} cook session${s.length > 1 ? "s" : ""} to the calendar` : "Nothing to batch-cook this week");
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
		}
	};

	if (!hasPlan || !sessions) return null;
	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
				<div>
					<CardTitle className="flex items-center gap-2">
						<ChefHat className="size-4 text-primary" aria-hidden="true" /> Cook sessions
					</CardTitle>
					<CardDescription>{sessions.length ? "Batch cooking blocks in your calendar" : "Batch-cook the week's repeated meals in a few sessions"}</CardDescription>
				</div>
				<Button variant="outline" size="sm" onClick={() => void schedule()} disabled={busy}>
					<CalendarPlus /> {sessions.length ? "Reschedule" : "Schedule"}
				</Button>
			</CardHeader>
			{sessions.length > 0 && (
				<CardContent>
					<ul className="grid gap-2 sm:grid-cols-2">
						{sessions.map((s) => (
							<li key={s.id} className="rounded-lg border p-3 text-sm">
								<div className="flex items-center justify-between gap-2">
									<span className="font-medium">
										{shortDate(s.date, { weekday: "short", day: "numeric", month: "short" })} · {s.start_time} · {s.minutes} min
									</span>
									{s.status === "done" && <Badge variant="secondary">Done</Badge>}
								</div>
								<ul className="mt-1 space-y-0.5 text-muted-foreground">
									{s.items.map((i) => (
										<li key={i.recipe_id}>
											{i.title} ×{i.portions}
											{i.freeze > 0 && (
												<span className="ml-1 inline-flex items-center gap-0.5">
													<Snowflake className="size-3" aria-hidden="true" /> freeze {i.freeze}
												</span>
											)}
										</li>
									))}
								</ul>
								<a href={href("/meals/cook", { session: s.id })} className="mt-2 inline-flex text-xs font-medium text-primary underline-offset-4 hover:underline">
									Open cooking mode
								</a>
							</li>
						))}
					</ul>
				</CardContent>
			)}
		</Card>
	);
}
