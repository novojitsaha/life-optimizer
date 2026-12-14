// One day at a glance (events, habits, goals): used by GET /api/today, the
// day_overview AI tool, the chat's starting context and, later, the morning brief.
import { mealBrief, reviewDay } from "../meals/review";
import { targetFor } from "../meals/nutrition";
import type { DayOverviewResponse, Occurrence } from "@life-optimizer/shared/life";
import type { Data } from "../data";
import { addDays, utcToWall } from "./dates";
import { listOccurrences } from "./events";
import { getSettings, listGoals, listHabits, type GoalWithProgress, type HabitWithStats } from "./store";

export type DayOverview = DayOverviewResponse;

export async function dayOverview(db: D1Database, date: string | undefined, getData: () => Promise<Data>): Promise<DayOverview> {
	const { timezone } = await getSettings(db);
	const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
	const day = date ?? today;
	const [events, habits, goals] = await Promise.all([
		listOccurrences(db, day, day, timezone),
		// Streaks as of that day: for a past day, its own state; for a future day, today's.
		listHabits(db, day < today ? day : today),
		listGoals(db, today, getData, { status: "active" }),
	]);
	return {
		date: day,
		today,
		weekday: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }),
		timezone,
		is_today: day === today,
		events,
		habits: habits.filter((h) => h.start_date <= day),
		goals: goals.filter((g) => g.needs_attention || (g.target_date !== null && g.target_date <= addDays(day, 14))),
	};
}

const pct = (r: number | null) => (r === null ? "n/a" : `${Math.round(r * 100)}%`);

export const fmtTime = (o: Occurrence, tz: string) => (o.all_day ? "all day" : `${utcToWall(o.start, tz).slice(11, 16)}-${utcToWall(o.end, tz).slice(11, 16)}`);

export function habitLine(h: HabitWithStats): string {
	const s = h.stats;
	const today = h.kind === "avoid" ? { done: "stayed clean", missed: "slipped", open: "not ticked yet" } : { done: "done", missed: "missed", open: "not done yet" };
	const state = (today as Record<string, string>)[s.today] ?? (s.due_today ? s.today : "not due today");
	const streak = `${s.current_streak} ${s.streak_unit}${s.current_streak === 1 ? "" : "s"} streak`;
	const extra = h.kind === "avoid" && s.days_since_last_slip !== null ? `, ${s.days_since_last_slip} days since last slip` : "";
	const target = h.target_count > 1 ? ` (${s.today_count}/${h.target_count}${h.unit ? ` ${h.unit}` : ""})` : "";
	return `${h.name} [${h.kind}]: ${state}${target}; ${streak}, 30-day rate ${pct(s.rate_30)}${extra}`;
}

export function goalLine(g: GoalWithProgress): string {
	const p = g.progress;
	const target = g.target_value !== null ? `target ${g.direction === "at_most" ? "≤" : "≥"} ${g.target_value}${g.unit ? ` ${g.unit}` : ""}` : "no numeric target";
	const now = p.current !== null ? `now ${p.current}${g.unit ? ` ${g.unit}` : ""}${p.as_of ? ` (as of ${p.as_of})` : ""}` : "no progress logged";
	const due = g.target_date ? `, due ${g.target_date}` : "";
	return `${g.title}: ${target}, ${now}${p.pace ? `, ${p.pace.replace("_", " ")}` : ""}${due}`;
}

/**
 * The "small profile" every chat question starts with: today, active goals and
 * today's habits and events, one line each.
 */
export async function lifeContext(db: D1Database, getData: () => Promise<Data>): Promise<string> {
	const o = await dayOverview(db, undefined, getData);
	const active = await listGoals(db, o.date, getData, { status: "active" });
	const parts = [`Today is ${o.weekday} ${o.date} (time zone ${o.timezone}).`];
	if (active.length) parts.push(`Active goals:\n${active.map((g) => `- ${goalLine(g)}`).join("\n")}`);
	if (o.habits.length) parts.push(`Today's habits:\n${o.habits.map((h) => `- ${habitLine(h)}`).join("\n")}`);
	const meals = await mealLine(db, o.date).catch(() => null);
	if (meals) parts.push(meals);
	const brief = await mealBrief(db, o.date).catch(() => []);
	if (brief.length) parts.push(brief.join("\n"));
	if (reviewDay(o.date)) parts.push("It's the weekend: if the user talks about meals, offer the weekly review (weekly_review) before planning next week.");
	parts.push(o.events.length ? `Today's calendar:\n${o.events.map((e) => `- ${fmtTime(e, o.timezone)} ${e.title}${e.location ? ` @ ${e.location}` : ""}`).join("\n")}` : "Nothing on the calendar today.");
	return parts.join("\n\n");
}

/** One line on nutrition targets for the chat's context, or a nudge when meal setup hasn't started. */
async function mealLine(db: D1Database, date: string): Promise<string> {
	const { results } = await db.prepare("SELECT valid_from, day_type, kcal, protein_g, carbs_g, fat_g, fiber_g FROM nutrition_targets").all<Parameters<typeof targetFor>[1][number]>();
	const t = targetFor(date, results);
	if (!t) return "Meals: not set up yet (no nutrition targets). If the user asks about meals or food, start the setup.";
	return `Nutrition targets today: ${t.kcal} kcal, ${t.protein_g} g protein, ${t.carbs_g} g carbs, ${t.fat_g} g fat.`;
}
