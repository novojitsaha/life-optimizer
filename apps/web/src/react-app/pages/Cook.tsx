// Cooking mode: one cook session (?session=) or one recipe (?recipe=) at a
// time. The session's timeline, ingredients scaled to the portions being
// cooked, steps one by one (Previous/Next or the arrow keys), timers for timed
// steps (several can run; each one done is announced and toasted), and "Done"
// to record the batch so the planned meals eat from these boxes.
//
// Interaction: the page owns the selected recipe (segmented control) and the
// current step. Left/Right move between steps unless focus is in a field.
// Clicking a step selects it; the current step has aria-current="step".
// Timers live in a toolbar at the top and keep running when the recipe changes.
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Timeline, TimelineConnector, TimelineItem, TimelineMarker, TimelineTime, TimelineTitle } from "@ui-sdk/react/timeline";
import { ArrowLeft, ChefHat, ChevronLeft, ChevronRight, Pause, Play, Timer, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { CookSession, Recipe } from "@life-optimizer/shared/meals";
import { getCookSession, getMealProfile, recordBatch } from "@/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Button, NumberField, segmentedClass, segmentedIndicatorClass, segmentedItemClass } from "@/components/life/ui";
import { MacroLine } from "@/components/meals/recipe-list";
import { href } from "@/router";
import { cn } from "@/lib/utils";

interface RunningTimer {
	id: string;
	label: string;
	/** ms left when paused, or the end time (epoch ms) when running. */
	endsAt: number | null;
	left: number;
}

const mmss = (ms: number) => {
	const s = Math.max(0, Math.ceil(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const addMin = (hhmm: string, m: number) => {
	const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) + m;
	return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

function beep() {
	try {
		const ctx = new AudioContext();
		const o = ctx.createOscillator();
		o.frequency.value = 880;
		o.connect(ctx.destination);
		o.start();
		o.stop(ctx.currentTime + 0.4);
	} catch {
		// No audio: the toast and the announcement still tell.
	}
}

function useTimers(onDone: (t: RunningTimer) => void) {
	const [timers, setTimers] = useState<RunningTimer[]>([]);
	const [now, setNow] = useState(() => Date.now());
	const latest = useRef({ timers, onDone });
	useEffect(() => {
		latest.current = { timers, onDone };
	});
	const running = timers.some((t) => t.endsAt);
	useEffect(() => {
		if (!running) return;
		const i = setInterval(() => {
			const at = Date.now();
			setNow(at);
			const finished = latest.current.timers.filter((t) => t.endsAt && t.endsAt <= at);
			if (!finished.length) return;
			setTimers((ts) => ts.filter((t) => !finished.some((f) => f.id === t.id)));
			finished.forEach((t) => latest.current.onDone(t));
		}, 500);
		return () => clearInterval(i);
	}, [running]);
	return {
		timers,
		/** ms left on a timer, as of the last tick. */
		left: (t: RunningTimer) => (t.endsAt ? t.endsAt - now : t.left),
		start: (label: string, minutes: number) => {
			const at = Date.now();
			setNow(at);
			setTimers((ts) => [...ts, { id: crypto.randomUUID(), label, endsAt: at + minutes * 60_000, left: minutes * 60_000 }]);
		},
		toggle: (id: string) => {
			const at = Date.now();
			setNow(at);
			setTimers((ts) => ts.map((t) => (t.id !== id ? t : t.endsAt ? { ...t, endsAt: null, left: t.endsAt - at } : { ...t, endsAt: at + t.left })));
		},
		cancel: (id: string) => setTimers((ts) => ts.filter((t) => t.id !== id)),
	};
}

export function Cook({ params }: { params: URLSearchParams }) {
	const sessionId = params.get("session");
	const recipeId = params.get("recipe");
	const [session, setSession] = useState<(CookSession & { recipes: Recipe[] }) | null | undefined>(undefined);
	const [today, setToday] = useState<string | null>(null);
	const [current, setCurrent] = useState<string | null>(null);
	const [step, setStep] = useState(0);
	const [said, setSaid] = useState("");

	useEffect(() => {
		getMealProfile().then((p) => setToday(p.today), () => undefined);
		const load = sessionId
			? getCookSession(sessionId)
			: recipeId
				? fetch(`/api/recipes/${recipeId}`).then(async (r) => {
						if (!r.ok) throw new Error("Recipe not found.");
						const rec = (await r.json()) as Recipe;
						return { id: "", plan_id: "", event_id: null, date: "", start_time: "", minutes: rec.total_minutes ?? 0, status: "planned", items: [{ recipe_id: rec.id, title: rec.title, portions: rec.servings, freeze: 0, minutes: rec.total_minutes ?? 0, start_offset: 0, first_use: "", last_use: "" }], recipes: [rec] } satisfies CookSession & { recipes: Recipe[] };
					})
				: Promise.resolve(null);
		load.then(
			(s) => {
				setSession(s);
				setCurrent(s?.recipes[0]?.id ?? null);
			},
			(e: Error) => {
				toast.error(e.message);
				setSession(null);
			},
		);
	}, [sessionId, recipeId]);

	const { timers, left, start, toggle, cancel } = useTimers((t) => {
		beep();
		toast.success(`Timer done: ${t.label}`);
		setSaid(`Timer done: ${t.label}`);
	});

	const recipe = session?.recipes.find((r) => r.id === current) ?? null;
	const steps = recipe?.steps ?? [];
	const stepCount = steps.length;
	const move = useCallback((d: number) => setStep((s) => Math.min(Math.max(0, s + d), Math.max(0, stepCount - 1))), [stepCount]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			const el = e.target as HTMLElement;
			if (el.closest("input, textarea, [role=slider], [role=radiogroup], [role=list]")) return;
			if (e.key === "ArrowRight") move(1);
			if (e.key === "ArrowLeft") move(-1);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [move]);

	if (session === undefined) return <Skeleton className="h-96" />;
	if (!session || !recipe) {
		return (
			<EmptyState icon={ChefHat} title="Nothing to cook here" description="Open cooking mode from a cook session on the Plan tab or Today, or from a recipe.">
				<a href={href("/meals")} className="text-sm font-medium text-primary hover:underline">
					Back to Meals
				</a>
			</EmptyState>
		);
	}
	const item = session.items.find((i) => i.recipe_id === recipe.id);
	const factor = (item?.portions ?? recipe.servings) / recipe.servings;

	return (
		<div className="stagger space-y-4 md:space-y-5">
			<PageHeader title={session.id ? "Cook session" : recipe.title} description={session.id ? `${session.date} · ${session.start_time} · about ${session.minutes} min` : `${recipe.servings} portions · ${recipe.total_minutes ?? "?"} min`} className="animate-none">
				<a href={href("/meals")} className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted">
					<ArrowLeft className="size-4" /> Meals
				</a>
			</PageHeader>

			{timers.length > 0 && (
				<div role="toolbar" aria-label="Timers" className="sticky top-16 z-10 flex flex-wrap gap-2 rounded-lg border bg-background/90 p-2 backdrop-blur">
					{timers.map((t) => (
						<div key={t.id} className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-sm">
							<Timer className="size-4 text-primary" aria-hidden="true" />
							<span className="max-w-48 truncate">{t.label}</span>
							<span className="font-mono tabular-nums">{mmss(left(t))}</span>
							<Button variant="ghost" size="icon" aria-label={`${t.endsAt ? "Pause" : "Resume"} timer: ${t.label}`} onClick={() => toggle(t.id)}>
								{t.endsAt ? <Pause /> : <Play />}
							</Button>
							<Button variant="ghost" size="icon" aria-label={`Cancel timer: ${t.label}`} onClick={() => cancel(t.id)}>
								<X />
							</Button>
						</div>
					))}
				</div>
			)}

			{session.recipes.length > 1 && (
				<SegmentedControl
					aria-label="Recipe"
					value={current}
					onValueChange={(v) => {
						if (!v) return;
						setCurrent(v as string);
						setStep(0);
					}}
					className={segmentedClass}
				>
					<SegmentedControlIndicator className={segmentedIndicatorClass} />
					{session.recipes.map((r) => (
						<SegmentedControlItem key={r.id} value={r.id} className={segmentedItemClass}>
							{r.title}
						</SegmentedControlItem>
					))}
				</SegmentedControl>
			)}

			<div className="grid items-start gap-4 md:gap-5 lg:grid-cols-[2fr_3fr]">
				<div className="grid gap-4 md:gap-5">
					{session.id && session.start_time && (
						<Card>
							<CardHeader>
								<CardTitle>Timeline</CardTitle>
							</CardHeader>
							<CardContent>
								<Timeline aria-label="Session timeline" className="space-y-2">
									{[...session.items]
										.sort((a, b) => a.start_offset - b.start_offset)
										.map((i) => (
											<TimelineItem key={i.recipe_id} className="relative grid grid-cols-[auto_1fr] gap-x-3 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
												<TimelineMarker className="row-span-2 mt-1.5 size-2.5 rounded-full bg-primary" />
												<TimelineConnector className="hidden" />
												<TimelineTitle className="text-sm font-medium">
													Start {i.title} ({i.minutes} min)
												</TimelineTitle>
												<TimelineTime dateTime={`${session.date}T${addMin(session.start_time, i.start_offset)}`} className="text-xs text-muted-foreground">
													{addMin(session.start_time, i.start_offset)} · {i.portions} portions{i.freeze ? `, freeze ${i.freeze}` : ""}
												</TimelineTime>
											</TimelineItem>
										))}
									<TimelineItem className="grid grid-cols-[auto_1fr] gap-x-3 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
										<TimelineMarker className="row-span-2 mt-1.5 size-2.5 rounded-full bg-muted-foreground" />
										<TimelineTitle className="text-sm font-medium">Box up and label</TimelineTitle>
										<TimelineTime dateTime={`${session.date}T${addMin(session.start_time, session.minutes - 15)}`} className="text-xs text-muted-foreground">
											{addMin(session.start_time, session.minutes - 15)}
										</TimelineTime>
									</TimelineItem>
								</Timeline>
							</CardContent>
						</Card>
					)}
					<Card>
						<CardHeader>
							<CardTitle>Ingredients</CardTitle>
							<CardDescription>
								For {item?.portions ?? recipe.servings} portions · per portion <MacroLine m={recipe.macros.per_portion} />
							</CardDescription>
						</CardHeader>
						<CardContent>
							<ul className="space-y-1 text-sm">
								{recipe.ingredients.map((i) => (
									<li key={i.ingredient_id} className="flex justify-between gap-3">
										<span>
											{i.name}
											{i.note && <span className="text-muted-foreground">, {i.note}</span>}
										</span>
										<span className="shrink-0 text-muted-foreground tabular-nums">{factor === 1 && i.display_qty ? i.display_qty : `${Math.round(i.grams * factor)} g`}</span>
									</li>
								))}
							</ul>
						</CardContent>
					</Card>
					<DoneCard recipe={recipe} portions={item?.portions ?? recipe.servings} freeze={item?.freeze ?? 0} date={session.date || today} />
				</div>

				<Card>
					<CardHeader>
						<CardTitle>
							Step {Math.min(step + 1, steps.length)} of {steps.length}
						</CardTitle>
						<CardDescription>Use the arrow keys or the buttons to move between steps.</CardDescription>
					</CardHeader>
					<CardContent className="space-y-4">
						{steps[step] && (
							<div className="rounded-lg bg-muted/50 p-4" aria-live="polite">
								<p className="text-lg leading-relaxed">{steps[step].text}</p>
								{steps[step].minutes != null && (
									<Button className="mt-3" variant="outline" onClick={() => start(`${recipe.title}, step ${step + 1}`, steps[step].minutes!)}>
										<Timer /> Start {steps[step].minutes} min timer
									</Button>
								)}
							</div>
						)}
						<div className="flex justify-between gap-2">
							<Button variant="outline" onClick={() => move(-1)} disabled={step === 0}>
								<ChevronLeft /> Previous
							</Button>
							<Button onClick={() => move(1)} disabled={step >= steps.length - 1}>
								Next <ChevronRight />
							</Button>
						</div>
						<ol className="space-y-1 text-sm">
							{steps.map((s, i) => (
								<li key={i}>
									<button
										type="button"
										aria-current={i === step ? "step" : undefined}
										onClick={() => setStep(i)}
										className={cn("w-full rounded-md px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50", i === step ? "bg-primary/10 font-medium" : i < step && "text-muted-foreground")}
									>
										{i + 1}. {s.text}
										{s.minutes != null && <span className="text-muted-foreground"> ({s.minutes} min)</span>}
									</button>
								</li>
							))}
						</ol>
					</CardContent>
				</Card>
			</div>
			<p className="sr-only" aria-live="assertive">
				{said}
			</p>
		</div>
	);
}

/** Record the batch: portions, how many to freeze, and the cooked weight for gram portions. */
function DoneCard({ recipe, portions, freeze, date }: { recipe: Recipe; portions: number; freeze: number; date: string | null }) {
	const [p, setP] = useState<number | null>(portions);
	const [f, setF] = useState<number | null>(freeze);
	const [grams, setGrams] = useState<number | null>(null);
	const [saved, setSaved] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		setP(portions);
		setF(freeze);
		setGrams(null);
		setSaved(null);
	}, [recipe.id, portions, freeze]);

	const save = async () => {
		if (!date || !p) return;
		setBusy(true);
		try {
			const r = await recordBatch({ recipe_id: recipe.id, cooked_on: date, portions: p, freeze: f ?? 0, cooked_grams: grams });
			const gpp = r.batches[0]?.grams_per_portion;
			const msg = `${p} boxes${gpp ? ` of ${gpp} g` : ""}${f ? `, ${f} for the freezer` : ""}`;
			setSaved(msg);
			toast.success(`Recorded ${recipe.title}: ${msg}`);
		} catch (e) {
			toast.error((e as Error).message);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Card>
			<CardHeader>
				<CardTitle>Done cooking</CardTitle>
				<CardDescription>{saved ? `Recorded: ${saved}. Planned meals now eat from these boxes.` : "Record the batch so your meals count down the boxes."}</CardDescription>
			</CardHeader>
			{!saved && (
				<CardContent className="space-y-3">
					<div className="grid grid-cols-2 gap-3 *:min-w-0">
						<NumberField label="Portions" value={p} onChange={setP} min={1} max={30} />
						<NumberField label="Freeze" value={f} onChange={setF} min={0} max={30} />
					</div>
					<NumberField label="Cooked weight (g)" value={grams} onChange={setGrams} min={50} max={20000} description="Weigh the pot (without it) to split into equal boxes." />
					<Button onClick={() => void save()} disabled={busy || !p || !date}>
						<ChefHat /> Record batch
					</Button>
				</CardContent>
			)}
		</Card>
	);
}
