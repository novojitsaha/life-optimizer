// The day's meal brief (what to eat, cook, defrost and use up), the weekly
// grocery run in the calendar, and the Saturday weekly review: how eating
// went against the targets, what was eaten out or ordered, groceries vs the
// budget, wasted boxes, and recipes to rate.
import type { MealLog, MealRules, NutritionTarget, WeeklyReview } from "@life-optimizer/shared/meals";

export type { WeeklyReview };
import { addDays, weekdayIndex } from "../life/dates";
import { createEvent } from "../life/events";
import { getSettings, listGoals } from "../life/store";
import { sessionsOn } from "./cooking";
import { dayTotals, onTarget, targetFor } from "./nutrition";
import { getPlan, getGroceryList, sortSlots } from "./plans";
import { grocerySpend } from "./receipts";
import { getProfile, listTargets } from "./store";
import type { Data } from "../data";

const SLOT_LABEL = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner", snack: "snack" } as const;

/**
 * Date of the grocery run for a week: the grocery weekday before the week
 * for Friday–Sunday shoppers, else that weekday in the week. Never before
 * today while the week is still ahead.
 */
export function groceryRunDate(weekStart: string, rules: Pick<MealRules, "grocery_day">, today: string): string | null {
	const d = rules.grocery_day >= 4 ? addDays(weekStart, rules.grocery_day - 7) : addDays(weekStart, rules.grocery_day);
	if (d >= today) return d;
	return today <= addDays(weekStart, 5) ? today : null;
}

/**
 * Put the week's grocery run in the calendar (replacing the one made for an
 * earlier version of the plan). Returns the new event id and the old one.
 */
export async function scheduleGroceryRun(db: D1Database, weekStart: string, today: string): Promise<{ event_id: string | null; replaced: string | null; date: string | null }> {
	const found = await getPlan(db, weekStart);
	if (!found) return { event_id: null, replaced: null, date: null };
	const [{ timezone }, profile, listRow] = await Promise.all([
		getSettings(db),
		getProfile(db),
		db.prepare("SELECT id FROM grocery_lists WHERE plan_id = ? ORDER BY created_at DESC LIMIT 1").bind(found.plan.id).first<{ id: string }>(),
	]);
	const old = found.plan.grocery_event_id ?? null;
	const date = groceryRunDate(weekStart, profile.rules, today);
	if (old) await db.prepare("DELETE FROM events WHERE id = ? AND created_by = 'ai'").bind(old).run();
	if (!date) {
		await db.prepare("UPDATE meal_plans SET grocery_event_id = NULL WHERE id = ?").bind(found.plan.id).run();
		return { event_id: null, replaced: old, date: null };
	}
	const list = listRow ? await getGroceryList(db, listRow.id) : null;
	const notes = list
		? [`${list.items.length} items${list.estimated_total != null ? `, about €${list.estimated_total.toFixed(2)}` : ""}${list.budget != null ? ` (budget €${list.budget})` : ""}.`, "The list is on the Meals page, Groceries tab."].join("\n")
		: "The list is on the Meals page, Groceries tab.";
	const start = profile.rules.grocery_time;
	const endMin = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5)) + profile.rules.grocery_minutes;
	const end = `${String(Math.min(23, Math.floor(endMin / 60))).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
	const e = await createEvent(db, { title: "Groceries (Albert Heijn)", notes, all_day: false, start: `${date}T${start}`, end: `${date}T${end}`, area: "nutrition", location: "Albert Heijn" }, timezone, "ai");
	await db.prepare("UPDATE meal_plans SET grocery_event_id = ? WHERE id = ?").bind(e.id, found.plan.id).run();
	return { event_id: e.id, replaced: old, date };
}

/**
 * The day's meals in a few lines, for the chat's context and Today: what's
 * planned, a cook session, boxes to take out of the freezer for tomorrow,
 * and food that expires.
 */
export async function mealBrief(db: D1Database, date: string): Promise<string[]> {
	const lines: string[] = [];
	const [today, tomorrow, sessions, expiring] = await Promise.all([
		plannedOn(db, date),
		plannedOn(db, addDays(date, 1)),
		sessionsOn(db, date),
		db
			.prepare("SELECT name, quantity, unit, use_by FROM pantry_items WHERE quantity > 0 AND use_by IS NOT NULL AND use_by <= ? ORDER BY use_by")
			.bind(addDays(date, 1))
			.all<{ name: string; quantity: number; unit: string; use_by: string }>(),
	]);
	if (today.length) lines.push(`Meals today: ${today.map((s) => `${SLOT_LABEL[s.slot]} ${s.text}`).join("; ")}.`);
	for (const s of sessions) if (s.status === "planned") lines.push(`Cook session at ${s.start_time} (${s.minutes} min): ${s.items.map((i) => `${i.title} ×${i.portions}`).join(", ")}.`);
	const defrost = tomorrow.filter((s) => s.storage === "freezer");
	if (defrost.length) lines.push(`Tonight: move ${defrost.map((s) => `a box of ${s.title} (for ${SLOT_LABEL[s.slot]})`).join(" and ")} from the freezer to the fridge.`);
	if (expiring.results.length) lines.push(`Use soon: ${expiring.results.map((e) => `${e.name} (${e.use_by < date ? "past its date" : e.use_by === date ? "today" : "tomorrow"})`).join(", ")}.`);
	return lines;
}

async function plannedOn(db: D1Database, date: string) {
	const { results } = await db
		.prepare(
			`SELECT s.date, s.slot, s.kind, s.portions, s.kcal_est, s.note, s.sort_order, r.title, b.storage
			 FROM meal_slots s JOIN meal_plans p ON p.id = s.plan_id
			 LEFT JOIN recipes r ON r.id = s.recipe_id LEFT JOIN batches b ON b.id = s.batch_id
			 WHERE s.date = ?`,
		)
		.bind(date)
		.all<{ date: string; slot: keyof typeof SLOT_LABEL; kind: string; portions: number; kcal_est: number | null; note: string | null; sort_order: number; title: string | null; storage: "fridge" | "freezer" | null }>();
	return sortSlots(results)
		.filter((s) => s.kind !== "free")
		.map((s) => ({ ...s, title: s.title ?? "meal", text: s.kind === "out" ? `out${s.note ? ` (${s.note})` : ""}` : `${s.title ?? "meal"}${s.portions !== 1 ? ` ×${s.portions}` : ""}${s.storage === "freezer" ? " (frozen box)" : ""}` }));
}

const DELIVERY = /thuisbezorgd|uber\s*eats|deliveroo|just\s*eat|takeaway\.com|dominos|domino's|new york pizza|flink|gorillas/i;


/** Monday-to-Sunday review of eating, eating out, groceries and waste. */
export async function weeklyReview(db: D1Database, weekStart: string, today: string, getData: () => Promise<Data>): Promise<WeeklyReview> {
	const end = addDays(weekStart, 6);
	const until = end < today ? end : today;
	const [{ results: logs }, targets, found, profile, spend, { results: tx }, { results: wasted }, { results: weights }] = await Promise.all([
		db.prepare("SELECT * FROM meal_logs WHERE date BETWEEN ? AND ?").bind(weekStart, until).all<MealLog>(),
		listTargets(db),
		getPlan(db, weekStart),
		getProfile(db),
		grocerySpend(db, weekStart, end),
		db
			.prepare("SELECT date, description, merchant, amount, category FROM transactions WHERE date BETWEEN ? AND ? AND amount < 0 AND category IN ('Restaurants', 'Coffee & Snacks')")
			.bind(weekStart, end)
			.all<{ date: string; description: string; merchant: string | null; amount: number; category: string }>(),
		db
			.prepare("SELECT title, portions_left, use_by FROM batches WHERE portions_left > 0 AND storage = 'fridge' AND use_by BETWEEN ? AND ?")
			.bind(addDays(weekStart, -1), addDays(until, -1))
			.all<{ title: string; portions_left: number; use_by: string }>(),
		db.prepare("SELECT date, weight_kg FROM body_metrics WHERE weight_kg IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date").bind(addDays(weekStart, -3), until).all<{ date: string; weight_kg: number }>(),
	]);
	const totals = dayTotals(logs);
	const days: WeeklyReview["days"] = [];
	for (let d = weekStart; d <= until; d = addDays(d, 1)) {
		const t: NutritionTarget | null = targetFor(d, targets);
		const m = totals.get(d);
		const logged = logs.filter((l) => l.date === d && l.status === "eaten").length;
		days.push({ date: d, logged, kcal: Math.round(m?.kcal ?? 0), protein_g: Math.round(m?.protein_g ?? 0), target_kcal: t?.kcal ?? null, target_protein_g: t?.protein_g ?? null, on_target: m && t ? onTarget(m, t) : null });
	}
	const loggedDays = days.filter((d) => d.logged > 0);
	const avg = (k: "kcal" | "protein_g") => (loggedDays.length ? Math.round(loggedDays.reduce((a, d) => a + d[k], 0) / loggedDays.length) : null);
	const slots = (found?.slots ?? []).filter((s) => s.date <= until && (s.kind === "recipe" || s.kind === "batch"));
	const asPlanned = logs.filter((l) => l.status === "eaten" && l.slot_id && slots.some((s) => s.id === l.slot_id)).length;
	const offPlan = logs.filter((l) => l.status === "eaten" && !l.slot_id);
	const delivery = tx.filter((t) => DELIVERY.test(`${t.merchant ?? ""} ${t.description}`));
	const restaurants = tx.filter((t) => t.category === "Restaurants" && !delivery.includes(t));
	const sum = (xs: { amount: number }[]) => Math.round(-xs.reduce((a, t) => a + t.amount, 0) * 100) / 100;
	const budget = found?.plan.budget ?? profile.grocery_budget_week;
	const eatenRecipes = [...new Set(logs.flatMap((l) => (l.status === "eaten" && l.recipe_id ? [l.recipe_id] : [])))];
	const { results: unrated } = eatenRecipes.length
		? await db.prepare(`SELECT id, title FROM recipes WHERE rating IS NULL AND id IN (${eatenRecipes.map(() => "?").join(",")})`).bind(...eatenRecipes).all<{ id: string; title: string }>()
		: { results: [] as { id: string; title: string }[] };
	const goals = (await listGoals(db, today, getData, { status: "active" })).filter((g) => g.metric === "nutrition");
	const w0 = weights[0]?.weight_kg ?? null;
	const w1 = weights.length ? weights[weights.length - 1].weight_kg : null;
	const t0 = targetFor(weekStart, targets);
	return {
		week_start: weekStart,
		week_end: end,
		days,
		summary: {
			days_logged: loggedDays.length,
			days_on_target: days.filter((d) => d.on_target).length,
			avg_kcal: avg("kcal"),
			avg_protein_g: avg("protein_g"),
			target_kcal: t0?.kcal ?? null,
			target_protein_g: t0?.protein_g ?? null,
			planned_meals: slots.length,
			eaten_as_planned: asPlanned,
			skipped: logs.filter((l) => l.status === "skipped").length,
			off_plan: offPlan.map((l) => ({ date: l.date, slot: l.slot, description: l.description, kcal: l.kcal })),
		},
		eating_out: {
			restaurants: restaurants.length,
			restaurant_spend: sum(restaurants),
			delivery_orders: delivery.length,
			delivery_spend: sum(delivery),
			examples: [...delivery, ...restaurants].slice(0, 5).map((t) => `${t.date} ${t.merchant ?? t.description} €${(-t.amount).toFixed(2)}`),
		},
		groceries: { spend: spend.total, from_receipts: spend.receipts, bank_only: spend.bank_only, budget, over_by: budget != null ? Math.round((spend.total - budget) * 100) / 100 : null },
		wasted_boxes: wasted.map((w) => ({ title: w.title, portions: w.portions_left, use_by: w.use_by })),
		recipes_to_rate: unrated,
		weight: { start: w0, end: w1, change: w0 != null && w1 != null && weights.length > 1 ? Math.round((w1 - w0) * 10) / 10 : null },
		nutrition_goals: goals.map((g) => ({ title: g.title, value: g.progress.current, target: g.target_value, unit: g.unit })),
	};
}

/** Saturday or Sunday: time for the weekly review. */
export const reviewDay = (date: string) => weekdayIndex(date) >= 5;
