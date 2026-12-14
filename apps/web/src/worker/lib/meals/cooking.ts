// Cook sessions in the calendar, cooked batches (portion boxes), and the meal
// log: the D1 side of cooking and eating what was planned.
import type { Batch, CookItem, CookSession, DaySlot, DayStatus, Macros, MealLog, MealSlot, MealSlotRow } from "@life-optimizer/shared/meals";

export type { Batch, CookSession, DaySlot, DayStatus };
import { addDays, utcToWall } from "../life/dates";
import { createEvent, listOccurrences } from "../life/events";
import { getSettings, newId } from "../life/store";
import { endTime, batchItems, planSessions, sessionNotes, type BusyBlock, type CookSessionDraft } from "./cook";
import { ZERO, addMacros, roundMacros, scaleMacros } from "./macros";
import { consume, recipeNeeds, restock, takenFrom } from "./pantry";
import { dayTotals, remaining, targetFor } from "./nutrition";
import { calendarHints, weekDates } from "./planner";
import { getPlan, planRecipes, sortSlots, toWeekStart } from "./plans";
import { getProfile, getRecipe, listTargets, selectRows } from "./store";

const now = () => new Date().toISOString();


type SessionRow = Omit<CookSession, "items"> & { items: string };
const parseSession = (r: SessionRow): CookSession => ({ ...r, items: JSON.parse(r.items) as CookItem[] });

export async function listSessions(db: D1Database, planId: string): Promise<CookSession[]> {
	const { results } = await db.prepare("SELECT * FROM cook_sessions WHERE plan_id = ? ORDER BY date, start_time").bind(planId).all<SessionRow>();
	return results.map(parseSession);
}

/** Sessions on a date (a Sunday session belongs to the next week's plan). */
export async function sessionsOn(db: D1Database, date: string): Promise<CookSession[]> {
	const { results } = await db.prepare("SELECT * FROM cook_sessions WHERE date = ? ORDER BY start_time").bind(date).all<SessionRow>();
	return results.map(parseSession);
}

export const getSession = async (db: D1Database, id: string) => {
	const r = await db.prepare("SELECT * FROM cook_sessions WHERE id = ?").bind(id).first<SessionRow>();
	return r ? parseSession(r) : null;
};

/** Draft the week's cook sessions from the plan and the calendar (nothing saved). */
export async function draftSessions(db: D1Database, weekStart: string, given?: { date: string; start_time?: string; recipe_ids?: string[] }[]): Promise<{ planId: string; drafts: CookSessionDraft[] } | null> {
	const found = await getPlan(db, weekStart);
	if (!found) return null;
	const [{ timezone }, profile, recipes, old] = await Promise.all([
		getSettings(db),
		getProfile(db),
		planRecipes(db, found.slots.flatMap((s) => (s.recipe_id ? [s.recipe_id] : []))),
		listSessions(db, found.plan.id),
	]);
	const oldEvents = new Set(old.flatMap((s) => (s.event_id ? [s.event_id] : [])));
	const from = addDays(weekStart, -3);
	const occ = (await listOccurrences(db, from, addDays(weekStart, 6), timezone)).filter((o) => !oldEvents.has(o.event_id));
	const busy: BusyBlock[] = occ
		.filter((o) => !o.all_day)
		.map((o) => {
			const a = utcToWall(o.start, timezone);
			const b = utcToWall(o.end, timezone);
			return { date: a.slice(0, 10), from: a.slice(11, 16), to: b.slice(0, 10) > a.slice(0, 10) ? "23:59" : b.slice(11, 16), title: o.title };
		});
	const days = [...Array.from({ length: 3 }, (_, i) => addDays(from, i)), ...weekDates(weekStart)];
	const away = new Set(calendarHints(occ, days, timezone).filter((h) => h.kind === "away").map((h) => h.date));
	const items = batchItems(found.slots, recipes);
	return { planId: found.plan.id, drafts: planSessions(weekStart, items, recipes, found.slots, profile.rules, { away, busy, sessions: given }) };
}

/**
 * Replace the week's planned cook sessions and their calendar events.
 * Returns what changed, for undo: the new session and event ids.
 */
export async function saveSessions(db: D1Database, planId: string, drafts: CookSessionDraft[]): Promise<{ sessions: CookSession[]; created: { sessions: string[]; events: string[] } }> {
	const { timezone } = await getSettings(db);
	const old = (await listSessions(db, planId)).filter((s) => s.status === "planned");
	const stmts: D1PreparedStatement[] = [];
	for (const s of old) {
		stmts.push(db.prepare("DELETE FROM cook_sessions WHERE id = ?").bind(s.id));
		if (s.event_id) stmts.push(db.prepare("DELETE FROM events WHERE id = ? AND created_by = 'ai'").bind(s.event_id));
	}
	if (stmts.length) await db.batch(stmts);
	const sessions: CookSession[] = [];
	for (const d of drafts) {
		const e = await createEvent(
			db,
			{ title: `Cook: ${d.items.map((i) => i.title).join(" + ")}`, notes: sessionNotes(d), all_day: false, start: `${d.date}T${d.start_time}`, end: `${d.date}T${endTime(d)}`, area: "nutrition" },
			timezone,
			"ai",
		);
		const s: CookSession = { id: newId(), plan_id: planId, event_id: e.id, date: d.date, start_time: d.start_time, minutes: d.minutes, items: d.items, status: "planned" };
		await db
			.prepare("INSERT INTO cook_sessions (id, plan_id, event_id, date, start_time, minutes, items, status) VALUES (?, ?, ?, ?, ?, ?, ?, 'planned')")
			.bind(s.id, planId, e.id, s.date, s.start_time, s.minutes, JSON.stringify(s.items))
			.run();
		sessions.push(s);
	}
	return { sessions, created: { sessions: sessions.map((s) => s.id), events: sessions.flatMap((s) => (s.event_id ? [s.event_id] : [])) } };
}

// ---------------------------------------------------------------------------
// Batches


export async function listBatches(db: D1Database, opts: { inStock?: boolean } = {}): Promise<Batch[]> {
	const { results } = await db.prepare(`SELECT * FROM batches ${opts.inStock ? "WHERE portions_left > 0" : ""} ORDER BY coalesce(use_by, '9999'), cooked_on`).all<Batch>();
	return results;
}

export interface RecordBatchInput {
	recipe_id: string;
	cooked_on: string;
	portions?: number;
	freeze?: number;
	/** Cooked weight of the whole batch: gives grams per portion for the boxes. */
	cooked_grams?: number | null;
	notes?: string | null;
}

const FREEZER_DAYS = 90;

/**
 * Record a cooked batch: a fridge batch and, when some portions are frozen, a
 * freezer batch. Defaults come from that day's cook session. The plan's
 * meals of that recipe from the cook date on are pointed at the batches,
 * earliest meals to the fridge.
 */
export async function recordBatch(
	db: D1Database,
	q: RecordBatchInput,
): Promise<{ batches: Batch[]; linked_slots: number; session_id: string | null; pantry_before: Record<string, unknown>[]; missing: { ingredient_id: string; grams: number }[] } | { error: string }> {
	const recipe = await getRecipe(db, q.recipe_id);
	if (!recipe) return { error: "No such recipe." };
	const profile = await getProfile(db);
	const session = (await sessionsOn(db, q.cooked_on)).find((s) => s.items.some((i) => i.recipe_id === recipe.id)) ?? null;
	const item = session?.items.find((i) => i.recipe_id === recipe.id);
	const portions = Math.max(1, Math.round(q.portions ?? item?.portions ?? recipe.servings));
	const freeze = Math.min(portions, Math.max(0, Math.round(q.freeze ?? item?.freeze ?? 0)));
	const per = recipe.macros.per_portion;
	const gpp = q.cooked_grams ? Math.round(q.cooked_grams / portions) : null;
	const fridgeDays = Math.min(recipe.fridge_days ?? profile.rules.fridge_days_max, profile.rules.fridge_days_max);
	const planId = session?.plan_id ?? (await getPlan(db, toWeekStart(q.cooked_on)))?.plan.id ?? null;
	const make = (n: number, storage: "fridge" | "freezer"): Batch => ({
		id: newId(),
		recipe_id: recipe.id,
		plan_id: planId,
		event_id: session?.event_id ?? null,
		title: recipe.title,
		cooked_on: q.cooked_on,
		portions: n,
		portions_left: n,
		grams_per_portion: gpp,
		kcal: per.kcal,
		protein_g: per.protein_g,
		carbs_g: per.carbs_g,
		fat_g: per.fat_g,
		fiber_g: per.fiber_g,
		storage,
		use_by: addDays(q.cooked_on, storage === "fridge" ? fridgeDays : FREEZER_DAYS),
		notes: q.notes ?? null,
	});
	const batches = [portions - freeze > 0 ? make(portions - freeze, "fridge") : null, freeze ? make(freeze, "freezer") : null].filter((b): b is Batch => !!b);
	const cols = Object.keys(batches[0]) as (keyof Batch)[];
	const stmts = batches.map((b) => db.prepare(`INSERT INTO batches (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).bind(...cols.map((c) => b[c])));
	// Point upcoming meals at the boxes: fridge first, then freezer.
	const { results: slots } = await db
		.prepare("SELECT * FROM meal_slots WHERE recipe_id = ? AND kind = 'recipe' AND date >= ? AND batch_id IS NULL ORDER BY date")
		.bind(recipe.id, q.cooked_on)
		.all<MealSlotRow>();
	let linked = 0;
	const pool = batches.map((b) => ({ id: b.id, left: b.portions }));
	for (const s of sortSlots(slots)) {
		const b = pool.find((p) => p.left >= s.portions);
		if (!b) break;
		b.left -= s.portions;
		stmts.push(db.prepare("UPDATE meal_slots SET batch_id = ?, updated_at = ? WHERE id = ?").bind(b.id, now(), s.id));
		linked++;
	}
	if (session) stmts.push(db.prepare("UPDATE cook_sessions SET status = 'done', updated_at = ? WHERE id = ?").bind(now(), session.id));
	await db.batch(stmts);
	// The ingredients came out of the pantry.
	const used = await consume(db, await recipeNeeds(db, recipe.id, portions));
	return { batches, linked_slots: linked, session_id: session?.id ?? null, pantry_before: used.before, missing: used.missing };
}

// ---------------------------------------------------------------------------
// Meal log

export interface LogInput {
	date: string;
	slot: MealSlot;
	status?: "eaten" | "skipped";
	/** Portions eaten; default the planned portions (or 1). */
	portions?: number;
	/** Off-plan meal: what was eaten. */
	description?: string | null;
	recipe_id?: string | null;
	batch_id?: string | null;
	macros?: Partial<Macros> | null;
	accuracy?: MealLog["accuracy"];
	source?: MealLog["source"];
}

/** The planned slot for a date and meal, if any. */
export async function plannedSlot(db: D1Database, date: string, slot: MealSlot): Promise<MealSlotRow | null> {
	return db.prepare("SELECT s.* FROM meal_slots s JOIN meal_plans p ON p.id = s.plan_id WHERE s.date = ? AND s.slot = ? ORDER BY s.sort_order LIMIT 1").bind(date, slot).first<MealSlotRow>();
}

/** Fridge batch of a recipe to eat from on a date (oldest still good first, then freezer). */
async function batchFor(db: D1Database, recipeId: string, date: string): Promise<Batch | null> {
	return db
		.prepare("SELECT * FROM batches WHERE recipe_id = ? AND portions_left > 0 AND cooked_on <= ? ORDER BY (storage = 'freezer'), (use_by < ?), cooked_on LIMIT 1")
		.bind(recipeId, date, date)
		.first<Batch>();
}

/**
 * Log a meal. Planned meals take their macros from the batch or recipe;
 * eating from a batch takes portions out of it. One log per meal (snacks add
 * up): logging again replaces the earlier log and gives its portions back.
 */
export async function logMeal(db: D1Database, q: LogInput): Promise<{ log: MealLog; replaced: MealLog | null; pantry_before: Record<string, unknown>[] } | { error: string }> {
	const status = q.status ?? "eaten";
	const planned = q.description || q.macros ? null : await plannedSlot(db, q.date, q.slot);
	const replaced = q.slot === "snack" ? null : await db.prepare("SELECT * FROM meal_logs WHERE date = ? AND slot = ?").bind(q.date, q.slot).first<MealLog>();
	const stmts: D1PreparedStatement[] = [];
	if (replaced) {
		stmts.push(db.prepare("DELETE FROM meal_logs WHERE id = ?").bind(replaced.id));
		if (replaced.batch_id && replaced.status === "eaten") stmts.push(db.prepare("UPDATE batches SET portions_left = portions_left + ?, updated_at = ? WHERE id = ?").bind(replaced.portions, now(), replaced.batch_id));
	}
	const portions = q.portions ?? planned?.portions ?? 1;
	let recipeId = q.recipe_id ?? planned?.recipe_id ?? null;
	let batch: Batch | null = null;
	const batchId = q.batch_id ?? planned?.batch_id ?? (replaced?.status === "eaten" && !q.description ? replaced.batch_id : null);
	if (batchId) batch = ((await selectRows(db, "batches", "id", [batchId]))[0] as unknown as Batch | undefined) ?? null;
	if (!batch && recipeId && status === "eaten" && !q.macros) batch = await batchFor(db, recipeId, q.date);
	if (batch) recipeId ??= batch.recipe_id;
	let macros: Macros | null = null;
	let accuracy: MealLog["accuracy"] = q.accuracy ?? "computed";
	if (q.macros) {
		macros = { ...ZERO, ...Object.fromEntries(Object.entries(q.macros).filter(([, v]) => v != null)) };
		accuracy = q.accuracy ?? "estimate";
	} else if (batch) macros = scaleMacros({ kcal: batch.kcal ?? 0, protein_g: batch.protein_g ?? 0, carbs_g: batch.carbs_g ?? 0, fat_g: batch.fat_g ?? 0, fiber_g: batch.fiber_g ?? 0 }, portions);
	else if (recipeId) {
		const r = await getRecipe(db, recipeId);
		if (!r) return { error: "No such recipe." };
		macros = scaleMacros(r.macros.per_portion, portions);
	} else if (planned?.kind === "out" && planned.kcal_est) {
		macros = { ...ZERO, kcal: planned.kcal_est * portions };
		accuracy = "estimate";
	}
	if (status === "eaten" && !macros && !q.description) return { error: "Nothing planned for that meal: say what was eaten." };
	const m = macros ? roundMacros(macros) : null;
	const log: MealLog = {
		id: newId(),
		date: q.date,
		slot: q.slot,
		status,
		slot_id: planned?.id ?? null,
		batch_id: status === "eaten" ? (batch?.id ?? null) : null,
		recipe_id: recipeId,
		description: q.description ?? null,
		portions,
		kcal: status === "eaten" ? (m?.kcal ?? null) : null,
		protein_g: status === "eaten" ? (m?.protein_g ?? null) : null,
		carbs_g: status === "eaten" ? (m?.carbs_g ?? null) : null,
		fat_g: status === "eaten" ? (m?.fat_g ?? null) : null,
		fiber_g: status === "eaten" ? (m?.fiber_g ?? null) : null,
		accuracy,
		source: q.source ?? "user",
		pantry_used: null,
	};
	// A meal cooked fresh (not from a box) takes its ingredients from the pantry.
	let pantryBefore: Record<string, unknown>[] = [];
	if (status === "eaten" && !log.batch_id && recipeId && !q.macros) {
		const needs = await recipeNeeds(db, recipeId, portions);
		const used = await consume(db, needs);
		pantryBefore = used.before;
		log.pantry_used = JSON.stringify(takenFrom(needs, used.missing));
	}
	const cols = Object.keys(log) as (keyof MealLog)[];
	stmts.push(db.prepare(`INSERT INTO meal_logs (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).bind(...cols.map((c) => log[c])));
	if (log.batch_id) stmts.push(db.prepare("UPDATE batches SET portions_left = max(0, portions_left - ?), updated_at = ? WHERE id = ?").bind(portions, now(), log.batch_id));
	await db.batch(stmts);
	if (replaced?.pantry_used) await restock(db, JSON.parse(replaced.pantry_used) as { ingredient_id: string; grams: number }[]);
	return { log, replaced, pantry_before: pantryBefore };
}

/** Remove a log and give its portions back to the batch. */
export async function deleteLog(db: D1Database, id: string): Promise<boolean> {
	const l = await db.prepare("SELECT * FROM meal_logs WHERE id = ?").bind(id).first<MealLog>();
	if (!l) return false;
	const stmts = [db.prepare("DELETE FROM meal_logs WHERE id = ?").bind(id)];
	if (l.batch_id && l.status === "eaten") stmts.push(db.prepare("UPDATE batches SET portions_left = portions_left + ?, updated_at = ? WHERE id = ?").bind(l.portions, now(), l.batch_id));
	await db.batch(stmts);
	if (l.pantry_used) await restock(db, JSON.parse(l.pantry_used) as { ingredient_id: string; grams: number }[]);
	return true;
}



/** A day of eating: planned meals, logs, totals vs target, and cook sessions. */
export async function dayStatus(db: D1Database, date: string): Promise<DayStatus> {
	const [{ results: logs }, { results: slots }, targets, cook] = await Promise.all([
		db.prepare("SELECT * FROM meal_logs WHERE date = ? ORDER BY created_at").bind(date).all<MealLog>(),
		db.prepare("SELECT s.* FROM meal_slots s JOIN meal_plans p ON p.id = s.plan_id WHERE s.date = ?").bind(date).all<MealSlotRow>(),
		listTargets(db),
		sessionsOn(db, date),
	]);
	const recipes = await planRecipes(db, slots.flatMap((s) => (s.recipe_id ? [s.recipe_id] : [])));
	const target = targetFor(date, targets);
	const eaten = dayTotals(logs).get(date) ?? ZERO;
	const order: MealSlot[] = ["breakfast", "lunch", "dinner", "snack"];
	let projected = eaten;
	const out: DaySlot[] = order.map((slot) => {
		const p = sortSlots(slots).find((s) => s.slot === slot) ?? null;
		const r = p?.recipe_id ? recipes.get(p.recipe_id) : undefined;
		const ls = logs.filter((l) => l.slot === slot);
		const per = r?.per_portion ?? null;
		if (p && !ls.length) projected = addMacros(projected, per ? scaleMacros(per, p.portions) : { ...ZERO, kcal: p.kcal_est ?? 0 });
		return { slot, planned: p && { ...p, title: r?.title ?? null, per_portion: per, minutes: r?.total_minutes ?? null }, logs: ls };
	});
	return {
		date,
		target,
		eaten,
		remaining: target ? remaining(eaten, target) : null,
		projected: roundMacros(projected),
		slots: out.filter((s) => s.planned || s.logs.length || s.slot !== "snack"),
		cook_sessions: cook,
	};
}
