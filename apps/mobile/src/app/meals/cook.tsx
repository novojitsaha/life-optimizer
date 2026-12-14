// Cooking mode: one cook session (?session=) or one recipe (?recipe=) at a
// time. The session's timeline, ingredients scaled to the portions being
// cooked, steps one by one (Previous/Next or tap a step), timers for timed
// steps (several can run; each one done buzzes and shows an alert), and
// "Record batch" so the planned meals eat from these boxes. The screen stays
// awake while cooking.
import * as Haptics from "expo-haptics";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, View } from "react-native";
import type { CookSession, Recipe } from "@life-optimizer/shared/meals";
import { getCookSession, getMealProfile, getRecipe, recordBatch } from "@/lib/api";
import { randomUUID } from "expo-crypto";
import { showError, success } from "@/lib/notify";
import { NumberField } from "@/components/fields";
import { macroText } from "@/components/meals/recipes";
import { Button, Card, Divider, Empty, ErrorBox, HStack, Icon, Loading, Screen, Segmented, Stepper, Txt, VStack, useColors } from "@/ui";

type Session = CookSession & { recipes: Recipe[] };

interface RunningTimer {
	id: string;
	label: string;
	/** The end time (epoch ms) when running, null when paused. */
	endsAt: number | null;
	/** ms left when paused. */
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
		left: (t: RunningTimer) => (t.endsAt ? t.endsAt - now : t.left),
		start: (label: string, minutes: number) => {
			const at = Date.now();
			setNow(at);
			setTimers((ts) => [...ts, { id: randomUUID(), label, endsAt: at + minutes * 60_000, left: minutes * 60_000 }]);
		},
		toggle: (id: string) => {
			const at = Date.now();
			setNow(at);
			setTimers((ts) => ts.map((t) => (t.id !== id ? t : t.endsAt ? { ...t, endsAt: null, left: t.endsAt - at } : { ...t, endsAt: at + t.left })));
		},
		cancel: (id: string) => setTimers((ts) => ts.filter((t) => t.id !== id)),
	};
}

/** A single recipe shaped as a one-item session, so both modes share the screen. */
const recipeSession = (rec: Recipe): Session => ({
	id: "",
	plan_id: "",
	event_id: null,
	date: "",
	start_time: "",
	minutes: rec.total_minutes ?? 0,
	status: "planned",
	items: [{ recipe_id: rec.id, title: rec.title, portions: rec.servings, freeze: 0, minutes: rec.total_minutes ?? 0, start_offset: 0, first_use: "", last_use: "" }],
	recipes: [rec],
});

export default function CookScreen() {
	useKeepAwake();
	const c = useColors();
	const { session: sessionId, recipe: recipeId } = useLocalSearchParams<{ session?: string; recipe?: string }>();
	const [session, setSession] = useState<Session | null | undefined>(undefined);
	const [error, setError] = useState<Error | null>(null);
	const [today, setToday] = useState<string | null>(null);
	const [current, setCurrent] = useState<string | null>(null);
	const [step, setStep] = useState(0);

	const load = useCallback(() => {
		getMealProfile().then((p) => setToday(p.today), () => undefined);
		const p = sessionId ? getCookSession(sessionId) : recipeId ? getRecipe(recipeId).then(recipeSession) : Promise.resolve(null);
		p.then(
			(s) => {
				setSession(s);
				setCurrent(s?.recipes[0]?.id ?? null);
			},
			(e: Error) => setError(e),
		);
	}, [sessionId, recipeId]);
	useEffect(load, [load]);

	const { timers, left, start, toggle, cancel } = useTimers((t) => {
		void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
		Alert.alert("Timer done", t.label);
	});

	const recipe = session?.recipes.find((r) => r.id === current) ?? null;
	const steps = recipe?.steps ?? [];
	const move = (d: number) => setStep((s) => Math.min(Math.max(0, s + d), Math.max(0, steps.length - 1)));

	if (error) return <Screen><ErrorBox error={error} onRetry={() => {
		setError(null);
		load();
	}} /></Screen>;
	if (session === undefined) return <Screen><Loading /></Screen>;
	if (!session || !recipe) {
		return (
			<Screen>
				<Stack.Screen options={{ title: "Cooking mode" }} />
				<Empty title="Nothing to cook here" body="Open cooking mode from a cook session on the Plan tab, or from a recipe." action={<Button title="Back to Meals" onPress={() => router.back()} />} />
			</Screen>
		);
	}
	const item = session.items.find((i) => i.recipe_id === recipe.id);
	const portions = item?.portions ?? recipe.servings;
	const factor = portions / recipe.servings;

	return (
		<>
			<Stack.Screen options={{ title: session.id ? "Cook session" : recipe.title }} />
			<Screen>
				<Txt variant="small" muted>
					{session.id ? `${session.date} · ${session.start_time} · about ${session.minutes} min` : `${recipe.servings} portions · ${recipe.total_minutes ?? "?"} min`}
				</Txt>

				{timers.length > 0 && (
					<Card style={{ gap: 6 }}>
						{timers.map((t) => (
							<HStack key={t.id}>
								<Icon ios="timer" android="timer" size={16} color={c.primary} />
								<Txt variant="small" numberOfLines={1} style={{ flex: 1 }}>{t.label}</Txt>
								<Txt variant="label" style={{ fontVariant: ["tabular-nums"] }}>{mmss(left(t))}</Txt>
								<Pressable onPress={() => toggle(t.id)} accessibilityRole="button" accessibilityLabel={`${t.endsAt ? "Pause" : "Resume"} timer: ${t.label}`} hitSlop={8}>
									<Icon ios={t.endsAt ? "pause.fill" : "play.fill"} android={t.endsAt ? "pause" : "play_arrow"} size={18} color={c.primary} />
								</Pressable>
								<Pressable onPress={() => cancel(t.id)} accessibilityRole="button" accessibilityLabel={`Cancel timer: ${t.label}`} hitSlop={8}>
									<Icon ios="xmark" android="close" size={16} color={c.mutedForeground} />
								</Pressable>
							</HStack>
						))}
					</Card>
				)}

				{session.recipes.length > 1 && (
					<Segmented
						scroll
						value={recipe.id}
						options={session.recipes.map((r) => ({ value: r.id, label: r.title }))}
						onChange={(v) => {
							setCurrent(v);
							setStep(0);
						}}
					/>
				)}

				<Card style={{ gap: 12 }}>
					<Txt variant="heading">
						Step {Math.min(step + 1, steps.length)} of {steps.length}
					</Txt>
					{steps[step] && (
						<View style={{ backgroundColor: c.muted, borderRadius: 12, padding: 14, gap: 10 }} accessibilityLiveRegion="polite">
							<Txt style={{ fontSize: 19, lineHeight: 27 }}>{steps[step].text}</Txt>
							{steps[step].minutes != null && (
								<Button
									title={`Start ${steps[step].minutes} min timer`}
									variant="secondary"
									icon={<Icon ios="timer" android="timer" size={16} color={c.foreground} />}
									onPress={() => start(`${recipe.title}, step ${step + 1}`, steps[step].minutes!)}
								/>
							)}
						</View>
					)}
					<HStack>
						<Button title="Previous" variant="secondary" disabled={step === 0} onPress={() => move(-1)} style={{ flex: 1 }} />
						<Button title="Next" disabled={step >= steps.length - 1} onPress={() => move(1)} style={{ flex: 1 }} />
					</HStack>
					<VStack gap={2}>
						{steps.map((s, i) => (
							<Pressable
								key={i}
								onPress={() => setStep(i)}
								accessibilityRole="button"
								accessibilityState={{ selected: i === step }}
								style={{ borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7, backgroundColor: i === step ? `${c.primary}1f` : "transparent" }}
							>
								<Txt variant="small" muted={i < step} style={i === step ? { fontWeight: "600" } : undefined}>
									{i + 1}. {s.text}
									{s.minutes != null && <Txt variant="small" muted> ({s.minutes} min)</Txt>}
								</Txt>
							</Pressable>
						))}
					</VStack>
				</Card>

				{session.id && session.start_time ? (
					<Card style={{ gap: 8 }}>
						<Txt variant="heading">Timeline</Txt>
						{[...session.items]
							.sort((a, b) => a.start_offset - b.start_offset)
							.map((i) => (
								<HStack key={i.recipe_id} style={{ alignItems: "flex-start" }}>
									<View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.primary, marginTop: 5 }} />
									<View style={{ flex: 1 }}>
										<Txt variant="small">Start {i.title} ({i.minutes} min)</Txt>
										<Txt variant="caption" muted>
											{addMin(session.start_time, i.start_offset)} · {i.portions} portions{i.freeze ? `, freeze ${i.freeze}` : ""}
										</Txt>
									</View>
								</HStack>
							))}
						<HStack style={{ alignItems: "flex-start" }}>
							<View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.mutedForeground, marginTop: 5 }} />
							<View style={{ flex: 1 }}>
								<Txt variant="small">Box up and label</Txt>
								<Txt variant="caption" muted>{addMin(session.start_time, session.minutes - 15)}</Txt>
							</View>
						</HStack>
					</Card>
				) : null}

				<Card style={{ gap: 6 }}>
					<Txt variant="heading">Ingredients</Txt>
					<Txt variant="caption" muted>
						For {portions} portions · per portion {macroText(recipe.macros.per_portion)}
					</Txt>
					<Divider />
					{recipe.ingredients.map((i) => (
						<HStack key={i.ingredient_id} style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
							<Txt variant="small" style={{ flex: 1 }}>
								{i.name}
								{i.note && <Txt variant="small" muted>, {i.note}</Txt>}
							</Txt>
							<Txt variant="small" muted>{factor === 1 && i.display_qty ? i.display_qty : `${Math.round(i.grams * factor)} g`}</Txt>
						</HStack>
					))}
				</Card>

				<DoneCard key={recipe.id} recipe={recipe} portions={portions} freeze={item?.freeze ?? 0} date={session.date || today} />
			</Screen>
		</>
	);
}

/** Record the batch: portions, how many to freeze, and the cooked weight for gram portions. */
function DoneCard({ recipe, portions, freeze, date }: { recipe: Recipe; portions: number; freeze: number; date: string | null }) {
	const [p, setP] = useState(portions);
	const [f, setF] = useState(freeze);
	const [grams, setGrams] = useState<number | null>(null);
	const [saved, setSaved] = useState<string | null>(null);

	const save = async () => {
		if (!date || !p) return;
		try {
			const r = await recordBatch({ recipe_id: recipe.id, cooked_on: date, portions: p, freeze: f, cooked_grams: grams });
			const gpp = r.batches[0]?.grams_per_portion;
			setSaved(`${p} boxes${gpp ? ` of ${gpp} g` : ""}${f ? `, ${f} for the freezer` : ""}`);
			success();
		} catch (e) {
			showError(e);
		}
	};

	return (
		<Card style={{ gap: 10 }}>
			<Txt variant="heading">Done cooking</Txt>
			<Txt variant="small" muted>{saved ? `Recorded: ${saved}. Planned meals now eat from these boxes.` : "Record the batch so your meals count down the boxes."}</Txt>
			{!saved && (
				<>
					<HStack style={{ alignItems: "flex-start" }}>
						<View style={{ flex: 1 }}>
							<Stepper label="Portions" value={p} onChange={setP} min={1} max={30} />
						</View>
						<View style={{ flex: 1 }}>
							<Stepper label="Freeze" value={f} onChange={setF} min={0} max={30} />
						</View>
					</HStack>
					<NumberField label="Cooked weight (g)" value={grams} onChange={setGrams} placeholder="Weigh the food without the pot" />
					<Button title="Record batch" disabled={!p || !date} onPress={save} />
				</>
			)}
		</Card>
	);
}
