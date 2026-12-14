// Batch cooking, pure parts: which recipes get cooked in a session, when the
// sessions are, how long they take, what goes in the freezer, and the
// session's timeline. The D1 and calendar side is in cooking.ts.
import type { CookItem, MealRules } from "@life-optimizer/shared/meals";

export type { CookItem };
import { addDays, weekdayIndex } from "../life/dates";
import type { PlanRecipe, PlanSlot } from "./planner";


export interface CookSessionDraft {
	date: string;
	start_time: string;
	minutes: number;
	items: CookItem[];
	notes: string[];
}

export interface BusyBlock {
	date: string;
	/** Local HH:MM. */
	from: string;
	to: string;
	title: string;
}

/** Minutes to box up and clean after cooking. */
const BOX_UP = 15;
const DEFAULT_MINUTES = 45;
const LATEST_END = "21:30";

/** Recipes planned more than once, or with more than one serving: those are batch-cooked. */
export function batchItems(slots: PlanSlot[], recipes: Map<string, PlanRecipe>): Omit<CookItem, "freeze" | "start_offset">[] {
	const by = new Map<string, PlanSlot[]>();
	for (const s of slots) if (s.kind === "recipe" && s.recipe_id && recipes.has(s.recipe_id)) by.set(s.recipe_id, [...(by.get(s.recipe_id) ?? []), s]);
	const out: Omit<CookItem, "freeze" | "start_offset">[] = [];
	for (const [id, ss] of by) {
		const r = recipes.get(id)!;
		if (ss.length < 2 && r.servings <= 1) continue;
		const dates = ss.map((s) => s.date).sort();
		out.push({ recipe_id: id, title: r.title, portions: Math.ceil(ss.reduce((a, s) => a + s.portions, 0)), minutes: r.total_minutes ?? DEFAULT_MINUTES, first_use: dates[0], last_use: dates[dates.length - 1] });
	}
	return out.sort((a, b) => a.first_use.localeCompare(b.first_use) || a.title.localeCompare(b.title));
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const roundUp = (m: number, step = 15) => Math.ceil(m / step) * step;

/** Recipes overlap: the longest runs throughout, the rest add half their time. */
export function sessionMinutes(items: Pick<CookItem, "minutes">[]): number {
	if (!items.length) return 0;
	const sorted = items.map((i) => i.minutes).sort((a, b) => b - a);
	return roundUp(sorted[0] + sorted.slice(1).reduce((a, m) => a + m / 2, 0) + BOX_UP);
}

/** Longest recipe first; the others start so everything is done before boxing up. */
export function timeline(items: CookItem[], minutes: number): CookItem[] {
	const end = minutes - BOX_UP;
	const sorted = [...items].sort((a, b) => b.minutes - a.minutes);
	let cursor = 0;
	return sorted.map((it, i) => {
		const latest = Math.max(0, end - it.minutes);
		const start = i === 0 ? 0 : Math.min(latest, roundUp(cursor, 5));
		cursor = start + it.minutes / 2;
		return { ...it, start_offset: start };
	});
}

/**
 * Start time on a day: the default (weekend afternoon, weekday evening),
 * moved past busy blocks; null when the evening is full.
 */
export function placeSession(date: string, minutes: number, busy: BusyBlock[], prefer?: string): string | null {
	const weekend = weekdayIndex(date) >= 5;
	let start = toMin(prefer ?? (weekend ? "15:00" : "18:30"));
	const blocks = busy.filter((b) => b.date === date).sort((a, b) => a.from.localeCompare(b.from));
	for (let moved = true; moved; ) {
		moved = false;
		for (const b of blocks) {
			if (start < toMin(b.to) && start + minutes > toMin(b.from)) {
				start = roundUp(toMin(b.to));
				moved = true;
			}
		}
	}
	return start + minutes <= toMin(LATEST_END) ? toTime(start) : null;
}

/**
 * Split the week's batch recipes over the cook sessions. Session k cooks the
 * recipes first eaten in its part of the week, the day before that part
 * starts (Sunday before the week for the first). Days away move a session
 * earlier. Meals past the fridge limit are cooked fresh in a later session
 * when there is one, else frozen when the recipe freezes, else flagged.
 */
export function planSessions(
	weekStart: string,
	items: Omit<CookItem, "freeze" | "start_offset">[],
	recipes: Map<string, PlanRecipe>,
	slots: PlanSlot[],
	rules: Pick<MealRules, "cook_sessions_per_week" | "fridge_days_max">,
	opts: { away?: Set<string>; busy?: BusyBlock[]; sessions?: { date: string; start_time?: string; recipe_ids?: string[] }[] } = {},
): CookSessionDraft[] {
	const n = Math.max(1, Math.min(7, rules.cook_sessions_per_week));
	type Sess = { date: string; start?: string; from?: string; to?: string; names?: string[] };
	let sess: Sess[];
	if (opts.sessions?.length) {
		sess = [...opts.sessions].sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ date: x.date, start: x.start_time, names: x.recipe_ids }));
	} else {
		// Parts of the week: 2 sessions → Mon–Wed and Thu–Sun.
		const edge = (k: number) => Math.floor((k * 7) / n);
		sess = Array.from({ length: n }, (_, k) => {
			const from = addDays(weekStart, edge(k));
			let date = addDays(from, -1);
			for (let i = 0; i < 3 && opts.away?.has(date); i++) date = addDays(date, -1);
			return { date, from, to: addDays(weekStart, edge(k + 1) - 1) };
		});
	}
	const primary = (it: (typeof items)[number]) => {
		const named = sess.findIndex((x) => x.names?.includes(it.recipe_id));
		if (named >= 0) return named;
		if (!opts.sessions?.length) return Math.max(0, sess.findIndex((x) => it.first_use >= x.from! && it.first_use <= x.to!));
		let idx = 0;
		sess.forEach((x, i) => {
			if (x.date <= it.first_use) idx = i;
		});
		return idx;
	};
	// Per session: recipe id → portions cooked, frozen, dates eaten.
	const plan = sess.map(() => new Map<string, { portions: number; freeze: number; dates: string[] }>());
	const notes = sess.map(() => [] as string[]);
	for (const it of items) {
		const r = recipes.get(it.recipe_id);
		const fridge = Math.min(r?.fridge_days ?? rules.fridge_days_max, rules.fridge_days_max);
		const p = primary(it);
		const pinned = sess[p].names?.includes(it.recipe_id);
		let late = 0;
		for (const s of slots.filter((x) => x.kind === "recipe" && x.recipe_id === it.recipe_id).sort((a, b) => a.date.localeCompare(b.date))) {
			let k = p;
			let frozen = false;
			if (s.date > addDays(sess[p].date, fridge)) {
				let later = -1;
				if (!pinned) sess.forEach((x, i) => (i > p && x.date < s.date && s.date <= addDays(x.date, fridge) ? (later = i) : undefined));
				if (later >= 0) k = later;
				else if (r?.freezer_friendly) frozen = true;
				else late += s.portions;
			}
			const cur = plan[k].get(it.recipe_id) ?? { portions: 0, freeze: 0, dates: [] };
			cur.portions += s.portions;
			if (frozen) cur.freeze += s.portions;
			cur.dates.push(s.date);
			plan[k].set(it.recipe_id, cur);
		}
		const useBy = addDays(sess[p].date, fridge);
		if (late) notes[p].push(`${it.title}: ${late} portion(s) are eaten after ${useBy} and the recipe doesn't freeze well; cook it twice or move those meals earlier.`);
		if (sess[p].date > it.first_use) notes[p].push(`${it.title} is first eaten on ${it.first_use}, before this session.`);
	}
	const out: CookSessionDraft[] = [];
	sess.forEach((g, k) => {
		if (!plan[k].size) return;
		const cooked: CookItem[] = [...plan[k]].map(([id, v]) => {
			const it = items.find((x) => x.recipe_id === id)!;
			const dates = v.dates.sort();
			return { recipe_id: id, title: it.title, portions: Math.ceil(v.portions), freeze: Math.ceil(v.freeze), minutes: it.minutes, start_offset: 0, first_use: dates[0], last_use: dates[dates.length - 1] };
		});
		const minutes = sessionMinutes(cooked);
		const start = placeSession(g.date, minutes, opts.busy ?? [], g.start);
		if (!start) notes[k].push(`No free ${minutes}-minute slot before ${LATEST_END} on ${g.date}; pick another time.`);
		out.push({ date: g.date, start_time: start ?? g.start ?? "18:30", minutes, items: timeline(cooked, minutes), notes: notes[k] });
	});
	return out;
}

/** Event text: what to cook, the timeline, and what goes in the freezer. */
export function sessionNotes(s: CookSessionDraft): string {
	const at = (off: number) => toTime(toMin(s.start_time) + off);
	const lines = [...s.items].sort((a, b) => a.start_offset - b.start_offset).map((i) => `${at(i.start_offset)} start ${i.title} (${i.minutes} min) for ${i.portions} portions${i.freeze ? `, freeze ${i.freeze}` : ""}`);
	lines.push(`${at(s.minutes - BOX_UP)} box up: label each box with the date`);
	return [...lines, ...s.notes].join("\n");
}

export const endTime = (s: Pick<CookSessionDraft, "start_time" | "minutes">) => toTime(toMin(s.start_time) + s.minutes);
