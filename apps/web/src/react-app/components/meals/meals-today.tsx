// The day's meals on Today: what's planned for each meal, one tap to log it as
// eaten or skipped (Undo removes the log), and kcal/protein eaten vs target.
// Off-plan meals are logged in the chat, which estimates their macros.
// Buttons are plain buttons in reading order; each log result is announced in
// a polite live region.
import { BellRing, ChefHat, Check, MessageSquare, SkipForward, Undo2, Utensils } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { DaySlot, DayStatus, MealSlot } from "@life-optimizer/shared/meals";
import { deleteMealLog, getMealDay, logMeal } from "@/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/life/ui";
import { href } from "@/router";

const LABEL: Record<MealSlot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
const kcal = (n: number | null | undefined) => (n == null ? "" : `${Math.round(n).toLocaleString()} kcal`);

function plannedText(s: DaySlot): string {
	const p = s.planned;
	if (!p) return "Nothing planned";
	if (p.kind === "out") return p.note ?? "Eating out";
	if (p.kind === "free") return "Free";
	return `${p.title ?? "Planned meal"}${p.portions !== 1 ? ` ×${p.portions}` : ""}`;
}

/** `onDay` hears every new day status (load and each log), e.g. for a summary elsewhere on the page. */
export function MealsToday({ date, future, onDay, onError, showReminders = true }: { onError?: (failed: boolean) => void; showReminders?: boolean; date: string; future: boolean; onDay?: (d: DayStatus) => void }) {
	const [day, setDay] = useState<DayStatus | null>(null);
	const [error, setError] = useState(false);
	const [brief, setBrief] = useState<string[]>([]);
	const [busy, setBusy] = useState<MealSlot | null>(null);
	const [said, setSaid] = useState("");
	const load = useCallback(() => {
		getMealDay(date).then((d) => {
			setDay(d);
			setError(false);
			onError?.(false);
			setBrief((d.brief ?? []).filter((l) => !l.startsWith("Meals today") && !l.startsWith("Cook session")));
		}, () => {
			setError(true);
			onError?.(true);
		});
	}, [date, onError]);
	useEffect(load, [load]);
	const onDayRef = useRef(onDay);
	useEffect(() => {
		onDayRef.current = onDay;
	});
	useEffect(() => {
		if (day) onDayRef.current?.(day);
	}, [day]);

	const announce = (d: DayStatus, what: string) => setSaid(`${what}. ${Math.round(d.eaten.kcal)}${d.target ? ` of ${d.target.kcal}` : ""} kcal eaten.`);

	const log = async (s: DaySlot, status: "eaten" | "skipped") => {
		setBusy(s.slot);
		try {
			const d = await logMeal({ date, slot: s.slot, status });
			setDay(d);
			announce(d, `${LABEL[s.slot]} ${status === "eaten" ? "logged" : "skipped"}`);
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(null);
		}
	};
	const undo = async (s: DaySlot) => {
		setBusy(s.slot);
		try {
			let d: DayStatus | null = null;
			for (const l of s.logs) d = await deleteMealLog(l.id);
			if (d) {
				setDay(d);
				announce(d, `${LABEL[s.slot]} log removed`);
			}
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(null);
		}
	};

	if (error) return (
		<Card>
			<CardContent className="flex items-center justify-between gap-2">
				<p role="alert">Couldn’t load meals.</p>
				<Button variant="outline" onClick={load}>Try again</Button>
			</CardContent>
		</Card>
	);
	if (!day) return <Skeleton className="h-56" />;
	const planned = day.slots.some((s) => s.planned);
	const pct = day.target ? Math.min(100, (day.eaten.kcal / day.target.kcal) * 100) : 0;

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Utensils className="size-4 text-primary" aria-hidden="true" /> Meals
				</CardTitle>
				<CardDescription>
					{day.target ? (
						<>
							{Math.round(day.eaten.kcal).toLocaleString()} of {day.target.kcal.toLocaleString()} kcal · {Math.round(day.eaten.protein_g)} of {day.target.protein_g} g protein
						</>
					) : (
						<a className="underline-offset-4 hover:underline" href={href("/chat", { q: "Help me set my calorie and protein targets." })}>
							Set your targets in chat
						</a>
					)}
				</CardDescription>
				{day.target && <Progress value={pct} aria-label={`${Math.round(day.eaten.kcal)} of ${day.target.kcal} kcal eaten`} className="mt-1" />}
			</CardHeader>
			<CardContent className="flex flex-1 flex-col gap-3">
				{showReminders && brief.length > 0 && (
					<ul className="space-y-1 rounded-lg bg-amber-500/10 p-2 text-sm" aria-label="Reminders">
						{brief.map((b) => (
							<li key={b} className="flex gap-2">
								<BellRing className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
								{b}
							</li>
						))}
					</ul>
				)}
				{day.cook_sessions.map((c) => (
					<a key={c.id} href={href("/meals/cook", { session: c.id })} className="flex items-center gap-2 rounded-lg border bg-muted/40 p-2 text-sm hover:bg-muted">
						<ChefHat className="size-4 shrink-0 text-primary" aria-hidden="true" />
						<span className="min-w-0 flex-1">
							Cook at {c.start_time}: {c.items.map((i) => i.title).join(" + ")}
						</span>
						<span className="text-xs text-muted-foreground">{c.status === "done" ? "Done" : "Open cooking mode"}</span>
					</a>
				))}
				{!planned && !day.slots.some((s) => s.logs.length) ? (
					<div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-muted/60 p-4 text-sm">
						<img src="/meal.svg" width="106" height="71" alt="" />
						<p className="font-medium">No meals planned</p>
						<a className="font-medium text-primary underline-offset-4 hover:underline" href={href("/meals")}>
							Plan the week →
						</a>
					</div>
				) : (
					<ul className="divide-y">
						{day.slots.map((s) => {
							const logged = s.logs[0];
							const extra = s.logs.length > 1 ? ` +${s.logs.length - 1}` : "";
							return (
								<li key={s.slot} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 first:pt-0 last:pb-0">
									<div className="min-w-0 flex-1">
										<p className="text-xs text-muted-foreground">{LABEL[s.slot]}</p>
										<p className={logged?.status === "skipped" ? "truncate text-sm text-muted-foreground line-through" : "truncate text-sm font-medium"}>
											{logged?.description ?? plannedText(s)}
											{extra}
										</p>
										<p className="text-xs text-muted-foreground tabular-nums">
											{logged ? (logged.status === "eaten" ? `Eaten · ${kcal(s.logs.reduce((a, l) => a + (l.kcal ?? 0), 0))}${logged.accuracy === "estimate" ? " (estimate)" : ""}` : "Skipped") : s.planned?.per_portion ? kcal(s.planned.per_portion.kcal * s.planned.portions) : s.planned?.kcal_est ? `~${kcal(s.planned.kcal_est)}` : ""}
										</p>
									</div>
									{logged ? (
										<Button variant="ghost" size="sm" disabled={busy === s.slot} onClick={() => void undo(s)} aria-label={`Undo ${LABEL[s.slot]} log`}>
											<Undo2 /> Undo
										</Button>
									) : (
										s.planned &&
										s.planned.kind !== "free" &&
										!future && (
											<div className="flex gap-1">
												<Button size="sm" disabled={busy === s.slot} onClick={() => void log(s, "eaten")} aria-label={`${LABEL[s.slot]} eaten`}>
													<Check /> Eaten
												</Button>
												<Button variant="outline" size="sm" disabled={busy === s.slot} onClick={() => void log(s, "skipped")} aria-label={`Skip ${LABEL[s.slot]}`}>
													<SkipForward /> Skip
												</Button>
											</div>
										)
									)}
								</li>
							);
						})}
					</ul>
				)}
				{!future && (
					<a href={href("/chat")} className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline">
						<MessageSquare className="size-3.5" aria-hidden="true" /> Log a meal in chat
					</a>
				)}
				<p className="sr-only" aria-live="polite">
					{said}
				</p>
			</CardContent>
		</Card>
	);
}
