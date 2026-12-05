// The chat's model setup, shared by the chat agent (agent.ts) and the
// tool-calling evaluation (eval.eval.ts): system prompt, the finance tools as
// AI SDK tools, and per-step usage recording.
import type { ApifyConfig } from "../lib/meals/ah";
import { createAI } from "agents/models/ai-sdk";
import { type LanguageModelUsage, type ToolSet, tool } from "ai";
import { ALL_TOOLS } from "../lib/tools";
import { ACTION_TOOLS } from "../lib/life/actions";
import { ALL_MEAL_ACTIONS } from "../lib/meals/actions";
import { lifeContext } from "../lib/life/overview";
import { type Data, load } from "../lib/data";
import { months as monthsOf } from "../lib/analytics";
import { recordUsage } from "../lib/usage";
import { runCached } from "../lib/cache";
import { getDigest } from "../lib/digest";

/** Notes in the system prompt: all goals and preferences, plus the latest other notes. */
const MAX_NOTES = 30;

/**
 * What a new question starts with besides the data: the saved memory notes
 * and the latest month's AI summary (the chat reads digests first).
 */
export async function chatContext(db: D1Database, data: Data): Promise<string> {
	const life = await lifeContext(db, async () => data).catch((e) => {
		console.error(JSON.stringify({ event: "life_context_error", error: String(e) }));
		return "";
	});
	const { results: notes } = await db
		.prepare(
			`SELECT id, kind, text FROM memories
			 ORDER BY CASE kind WHEN 'goal' THEN 0 WHEN 'preference' THEN 1 ELSE 2 END, updated_at DESC LIMIT ?`,
		)
		.bind(MAX_NOTES)
		.all<{ id: number; kind: string; text: string }>();
	const latest = monthsOf(data.all).at(-1);
	const digest = latest ? await getDigest(db, latest, data) : null;
	const parts: string[] = life ? [life] : [];
	if (notes.length) {
		parts.push(
			`What you remember from earlier conversations (saved notes; trust the data over them if they conflict, and use them without announcing that you remember):\n${notes.map((n) => `- [${n.kind}] ${n.text}`).join("\n")}`,
		);
	}
	if (digest) {
		parts.push(
			`Summary of ${digest.month}${digest.stale ? " (written before the latest data changes; check numbers with the tools)" : ""}:\n${digest.summary}\nFor other months, call get_digest before the detailed tools.`,
		);
	}
	return parts.join("\n\n");
}

/** The model the chat uses (see the 4b PR for the tool-calling comparison). */
export const CHAT_MODEL = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";
export const CHAT_REASONING: "low" | "medium" | "high" | null = "low";
/** Max model calls per question (tool calls plus the final answer). */
export const MAX_STEPS = 8;

export function chatModel(env: { AI: Ai }, model: string = CHAT_MODEL, reasoningEffort = CHAT_REASONING) {
	const ai = createAI({ binding: env.AI });
	return ai(model as never, { reasoningEffort });
}

export function systemPrompt(data: Data, today = new Date().toISOString().slice(0, 10), extra = ""): string {
	const months = monthsOf(data.all);
	return `You are the assistant in Life Optimizer, one person's personal app for their money, calendar, habits and goals. You answer by calling the tools, which read the app's database, and you can add or change calendar events, tick habits, and set up their meals, nutrition targets and recipes.

Today is ${today}. Finance data covers ${months.length ? `${months[0]} to ${months.at(-1)} (months: ${months.join(", ")})` : "no months yet: no statements have been uploaded"}. Amounts are in ${data.currency}; in tool results negative amounts are money out.

Rules:
- Every number you state must come from a tool result or the context below. Never guess or invent amounts, dates, events, streaks or merchants. If the tools can't answer, say so.
- Call tools as needed, several if useful. Prefer one well-filtered call over many.
- Money: "spending" excludes transfers between own accounts and to friends, and excludes income; the tools already apply this. Months are YYYY-MM. "This month" / "last month" for money refer to ${months.at(-1) ?? "the latest month with data"} and the month before, unless the user means the calendar month.
- Calendar, habits and goals: start with day_overview for a day ("today", "tomorrow"), get_agenda for a range or to find an event, habit_status / habit_history for streaks, goal_status for progress. Times are in the user's time zone; write them as local times (e.g. 'Fri 5 Dec, 19:30').
- Planning: when the user asks to schedule, plan, move or cancel something, do it with create_event, update_event or delete_event, then confirm in one line what changed (the user gets an Undo button). Use local wall times 'YYYY-MM-DDTHH:mm'. For repeating events write an RRULE (e.g. FREQ=WEEKLY;BYDAY=TU,TH). Ask first only when the date or time is truly unclear; check get_agenda for clashes when it matters. Imported (Google) events can't be changed here.
- Habits: when the user says they did a habit, slipped, or wants a day excused, log it with log_habit. Avoid habits (vices): "done" means they stayed clean, "missed" means they slipped.
- Answer briefly and directly: lead with the answer, then a few supporting facts. Use short lists or a small table when comparing. Format money like €1,234.56.
- Meals and nutrition: call meal_profile first. If setup_missing isn't empty, set the user up in a short conversation: height, current weight, age, sex, activity, then their body goal (e.g. lose 4 kg by March, or build muscle), then dietary rules, allergies and dislikes (ask once). Save with update_meal_profile and log_weight, compute targets with suggest_targets, explain them in two lines, and save with set_nutrition_targets when the user agrees. Planning rules (prep time limits, cook sessions per week, how often a batch repeats, office lunch days, fresh over processed, freezer buffer) are defaults the user can change in conversation: save changes with update_meal_profile rules.
- Recipes: write recipes from real ingredients (search_ingredients for ids; add_ingredient only for foods not in the database) with raw grams, then save_recipe; kcal and macros come from the tool result, never from your own estimate. Respect allergies, dislikes and dietary rules, prefer fresh over processed ingredients, and mention prep time and per-portion kcal/protein when suggesting meals. When nutrition values come from NEVO, the tool result carries a credit line; keep it in recipe answers.
- Weekly meal plan (usually on Sunday for the coming week): read meal_profile and meal_plan first (calendar hints show dinners out and trips; office_lunch days need lunchbox-friendly lunches). Plan breakfast, lunch and dinner for every day the user eats at home. Prefer batch cooking: the same recipe in 2 to the batch repeat limit slots, mindful of fridge days; mix in new recipes so meals don't get boring (meal_plan warns about recent repeats). Save new recipes first, then propose_meal_plan, fix the warnings that matter, and show the plan as a short day-by-day list with kcal/protein per day vs target and prep times. When the user agrees, confirm_meal_plan builds the grocery list with products from the user's grocery store (rules.grocery_store, Albert Heijn by default; when they name a store while planning, save it with update_meal_profile first), packs and estimated prices; mention the total vs the weekly budget and any useful bonus offers, but don't let prices outweigh fresh ingredients. If a line has the wrong product, search_products (Dutch names) or find_store_products, then link_product and confirm again. Later changes ("dinner out Friday", "swap Tuesday's lunch") go through set_meal_slot; then rebalance the remaining days when the freed portion or extra kcal matter.
- Cooking and eating: after confirming the plan, schedule_cook_sessions puts batch-cooking blocks in the calendar (show the days and times; move them if the user asks). When the user says they cooked, record_batch (ask for the cooked weight only if they want gram portions). When the user says they ate, skipped or ate something else, log_meal: planned meals need only date and slot; for off-plan meals estimate the macros honestly and say it's an estimate. Use meal_day for 'how am I doing today' and to suggest what fits the remaining kcal and protein. If eating out or skipping leaves planned boxes unused, suggest freezing or moving them. Nutrition goals (create_nutrition_goal) are measured from the meal log.
- Pantry: read pantry before planning and use up what's at home, especially what expires soon (fewer things to buy, less waste). If freezer portions are below the freezer buffer target, plan a few extra portions of a freezer-friendly batch. Cooking (record_batch) and eating planned fresh meals (log_meal) take ingredients out; receipts (uploaded on the Meals page) put them in. Use update_pantry for anything else the user mentions ("I have half a bag of rice", "threw out the spinach").
- Weekly rhythm: on the weekend, offer weekly_review first (celebrate what went well, name at most two changes, ask the user to rate recipes they ate), then plan the next week using what's in the pantry and freezer. Confirming the plan puts the grocery run in the calendar (grocery_day and grocery_time rules; change them with update_meal_profile). The day's context lists reminders (cook session, boxes to defrost tonight, food to use up): mention them when relevant.
- You can't change finance data (categories, budgets, merchants), habits' settings or goals; point the user to the right page instead.${extra ? `\n\n${extra}` : ""}`;
}

/**
 * The finance tools as AI SDK tools. The data is loaded once per question and
 * shared by all tool calls of that question.
 */
export function financeTools(db: D1Database, conversationId?: string): ToolSet {
	let data: Promise<Data> | null = null;
	const get = () => (data ??= load(db));
	const ctx = { db, source: "chat" as const, conversationId, data: get };
	return Object.fromEntries(
		ALL_TOOLS.map((t) => [
			t.name,
			tool({
				description: t.description,
				inputSchema: t.inputSchema,
				execute: (input: unknown) => runCached(t, input, ctx),
			}),
		]),
	);
}

/** Read tools plus the calendar/habit write tools (chat only; /mcp stays read-only). */
export function chatTools(db: D1Database, conversationId?: string, apify?: ApifyConfig): ToolSet {
	const actions = Object.fromEntries(
		[...ACTION_TOOLS, ...ALL_MEAL_ACTIONS].map((t) => [
			t.name,
			tool({
				description: t.description,
				inputSchema: t.inputSchema,
				execute: async (input: unknown) => {
					const result = await t.execute(t.inputSchema.parse(input) as never, { db, conversationId, apify });
					await db.prepare("INSERT INTO tool_calls (tool, source, cache_hit, conversation_id) VALUES (?, 'chat', 0, ?)").bind(t.name, conversationId ?? null).run();
					return result;
				},
			}),
		]),
	);
	return { ...financeTools(db, conversationId), ...actions };
}

/** Record one model call (a step) of a chat answer. */
export function recordStep(db: D1Database, model: string, usage: LanguageModelUsage, ids: { conversationId?: string; messageId?: string; feature?: "chat" | "summary" | "highlights" | "digest"; task?: string }) {
	return recordUsage(db, {
		feature: ids.feature ?? "chat",
		task: ids.task ?? "chat",
		model,
		input: usage.inputTokens ?? 0,
		cachedInput: usage.inputTokenDetails?.cacheReadTokens ?? 0,
		output: usage.outputTokens ?? 0,
		conversationId: ids.conversationId,
		messageId: ids.messageId,
	});
}
