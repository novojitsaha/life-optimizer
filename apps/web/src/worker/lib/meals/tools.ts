// Read-only meal tools for the AI (chat and /mcp): profile and targets,
// ingredient and recipe search. Never cached: meal data changes without a
// data_version bump.
import { z } from "zod";
import { MEAL_SLOTS, SUPERMARKETS } from "@life-optimizer/shared/meals";
import type { FinanceTool } from "../tools";
import { addDays, daysBetween, weekdayIndex } from "../life/dates";
import { listForWeek, planView, toWeekStart, type PlanView } from "./plans";
import { localToday } from "../life/store";
import { rateFor, suggestTargets, type Activity } from "./energy";
import { targetFor } from "./nutrition";
import { refreshState, searchProducts, type Product } from "./products";
import { dayStatus, listBatches, listSessions } from "./cooking";
import { pantryStatus } from "./pantry";
import { mealBrief, weeklyReview } from "./review";
import { grocerySpend, listReceipts } from "./receipts";
import { NEVO_CREDIT, bodyMetrics, findRecipe, getProfile, latestWeight, listTargets, searchIngredients, searchRecipes, setupGaps, type Recipe } from "./store";

const tool = <S extends z.ZodObject>(t: FinanceTool<S>) => ({ cache: false, lazyData: true, ...t });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** A recipe in short form, for lists. */
export const recipeSummary = (r: Recipe) => ({
	id: r.id,
	title: r.title,
	servings: r.servings,
	minutes: r.total_minutes ?? undefined,
	meal_types: r.meal_types,
	tags: r.tags.length ? r.tags : undefined,
	per_portion: r.macros.per_portion,
	freezer_friendly: r.freezer_friendly || undefined,
	lunchbox_friendly: r.lunchbox_friendly || undefined,
	rating: r.rating ?? undefined,
	incomplete_nutrition: r.macros.incomplete.length ? r.macros.incomplete : undefined,
});

export const MEAL_TOOLS_BASE = [
	tool({
		name: "meal_profile",
		description:
			"The user's meal setup: height, age, sex, activity, latest weight, dietary rules, allergies, dislikes, planning rules (prep time limits, cook sessions per week, batch repeat limit, office lunch days, fresh over processed, freezer buffer), weekly grocery budget, and the current daily nutrition targets. Also lists what setup is still missing. Call before planning meals or setting targets.",
		inputSchema: z.object({}),
		async execute(_d, _q, db) {
			const today = await localToday(db);
			const [profile, weight, targets, metrics] = await Promise.all([getProfile(db), latestWeight(db), listTargets(db), bodyMetrics(db)]);
			const age = profile.birth_year ? Number(today.slice(0, 4)) - profile.birth_year : null;
			const current = targetFor(today, targets);
			const training = targets.some((t) => t.day_type === "training") ? targetFor(today, targets, "training") : null;
			const reasoning = targets.filter((t) => t.valid_from <= today && t.day_type === "default").at(-1)?.reasoning;
			return {
				today,
				profile: { ...profile, age, updated_at: undefined },
				weight: weight ?? undefined,
				weight_history: metrics.filter((m) => m.weight_kg != null).slice(-8).map((m) => ({ date: m.date, kg: m.weight_kg })),
				targets: current ? { ...current, training_day: training ?? undefined, reasoning: reasoning ?? undefined } : null,
				setup_missing: setupGaps(profile, weight?.weight_kg ?? null),
			};
		},
	}),
	tool({
		name: "suggest_targets",
		description:
			"Calculate daily calories, protein, carbs, fat and fibre from the profile (height, age, sex, activity), the latest weight and the goal. Give either rate_kg_per_week (negative = lose) or target_weight_kg with target_date. Returns the numbers and the reasoning; it does not save them. Explain them briefly, then save with set_nutrition_targets once the user agrees.",
		inputSchema: z.object({
			rate_kg_per_week: z.number().min(-1.5).max(1).optional().describe("Planned change per week, e.g. -0.5 to lose half a kilo a week, 0.25 to gain"),
			target_weight_kg: z.number().min(30).max(250).optional(),
			target_date: date.optional().describe("When to reach target_weight_kg"),
			training_extra_kcal: z.number().min(0).max(1500).optional().describe("Extra kcal on training days (added as carbs)"),
			protein_g_per_kg: z.number().min(0.8).max(3).optional(),
			weight_kg: z.number().min(30).max(250).optional().describe("Override the latest logged weight"),
		}),
		async execute(_d, q, db) {
			const today = await localToday(db);
			const [p, w] = await Promise.all([getProfile(db), latestWeight(db)]);
			const weight = q.weight_kg ?? w?.weight_kg ?? null;
			const missing = setupGaps(p, weight).filter((g) => !g.startsWith("dietary"));
			if (missing.length) return { error: `Need ${missing.join(", ")} first (update_meal_profile, log_weight).` };
			let rate = q.rate_kg_per_week ?? 0;
			if (q.rate_kg_per_week === undefined && q.target_weight_kg && q.target_date) rate = rateFor(weight!, q.target_weight_kg, daysBetween(today, q.target_date));
			const s = suggestTargets({
				weight_kg: weight!,
				height_cm: p.height_cm!,
				age: Number(today.slice(0, 4)) - p.birth_year!,
				sex: p.sex!,
				activity: p.activity as Activity,
				rate_kg_per_week: rate,
				training_extra_kcal: q.training_extra_kcal,
				protein_g_per_kg: q.protein_g_per_kg,
			});
			const weeksTo = q.target_weight_kg && s.rate_kg_per_week ? Math.round(Math.abs((q.target_weight_kg - weight!) / s.rate_kg_per_week)) : undefined;
			return { weight_kg: weight, requested_rate_kg_per_week: rate, ...s, weeks_to_target: weeksTo };
		},
	}),
	tool({
		name: "search_ingredients",
		description:
			"Find ingredients in the food database (NEVO, the Dutch food composition table, plus foods added by the user or you) by English or Dutch name. Returns ids with kcal and macros per 100 g and whether the food is processed. Use the ids in save_recipe. Prefer raw/fresh entries ('Chicken breast raw', 'Broccoli raw') for recipes weighed raw.",
		inputSchema: z.object({ query: z.string().min(2).describe("e.g. 'chicken breast raw', 'kipfilet', 'brown rice'"), limit: z.number().int().min(1).max(25).optional() }),
		async execute(_d, q, db) {
			const found = await searchIngredients(db, q.query, q.limit ?? 8);
			return {
				query: q.query,
				ingredients: found.map((i) => ({
					id: i.id,
					name: i.name,
					name_nl: i.name_nl ?? undefined,
					source: i.source,
					processed: i.processed === null ? undefined : !!i.processed,
					per_100g: { kcal: i.kcal_100g, protein_g: i.protein_100g, carbs_g: i.carbs_100g, fat_g: i.fat_100g, fiber_g: i.fiber_100g },
					unit: i.unit !== "g" ? i.unit : undefined,
					grams_per_unit: i.grams_per_unit ?? undefined,
				})),
				note: found.length ? (found.some((i) => i.source === "nevo") ? NEVO_CREDIT : undefined) : "No match. Try a simpler or Dutch name, or add the food with add_ingredient.",
			};
		},
	}),
	tool({
		name: "search_recipes",
		description:
			"Saved recipes with kcal and macros per portion (computed from the ingredients), servings, total minutes, meal types, tags, rating, and whether they freeze or travel well. Filter by text, meal type, max minutes, tags.",
		inputSchema: z.object({
			query: z.string().optional(),
			meal_type: z.enum(MEAL_SLOTS).optional(),
			max_minutes: z.number().int().min(1).optional(),
			tags: z.array(z.string()).optional(),
			freezer_friendly: z.boolean().optional(),
			lunchbox_friendly: z.boolean().optional(),
			include_archived: z.boolean().optional(),
		}),
		async execute(_d, q, db) {
			const list = await searchRecipes(db, { ...q, limit: 40 });
			return { count: list.length, recipes: list.map(recipeSummary) };
		},
	}),
	tool({
		name: "get_recipe",
		description: "One recipe in full: ingredients with grams, steps, times, servings, and kcal/macros in total and per portion.",
		inputSchema: z.object({ recipe: z.string().describe("Recipe id or title (fuzzy)") }),
		async execute(_d, q, db) {
			const r = await findRecipe(db, q.recipe);
			if (!r) return { error: `No recipe matches "${q.recipe}".` };
			return { ...r, created_at: undefined, updated_at: undefined };
		},
	}),
];

// ---------------------------------------------------------------------------
// Weekly plan

const slotOut = (s: PlanView["slots"][number]) => ({
	date: s.date,
	slot: s.slot,
	kind: s.kind,
	recipe: s.recipe_title ?? undefined,
	recipe_id: s.recipe_id ?? undefined,
	portions: s.portions !== 1 ? s.portions : undefined,
	location: s.location !== "home" ? s.location : undefined,
	kcal: s.per_portion ? Math.round(s.per_portion.kcal * s.portions) : (s.kcal_est ?? undefined),
	protein_g: s.per_portion ? Math.round(s.per_portion.protein_g * s.portions) : undefined,
	minutes: s.total_minutes ?? undefined,
	note: s.note ?? undefined,
});

export const PLAN_TOOLS = [
	tool({
		name: "meal_plan",
		description:
			"A week's meal plan: every slot (breakfast, lunch, dinner, snack) with recipe, portions, kcal and protein; per-day planned totals vs targets; office-lunch days; calendar events that mean eating out or being away; rule warnings (repeats, prep time, fridge life, allergies, dislikes, recently eaten); budget and grocery list status. Use before proposing or changing a plan, and for 'what am I eating Thursday'.",
		inputSchema: z.object({ week: date.optional().describe("Any date in the week; default the coming week on Fri-Sun, else this week") }),
		async execute(_d, q, db) {
			const today = await localToday(db);
			const ws = toWeekStart(q.week ?? (weekdayIndex(today) >= 4 ? addDays(today, 7) : today));
			const v = await planView(db, ws);
			const list = await listForWeek(db, ws);
			return {
				today,
				week_start: ws,
				status: v.plan?.status ?? "none",
				budget: v.budget ?? undefined,
				days: v.days.map((d) => ({
					date: d.date,
					weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekdayIndex(d.date)],
					office_lunch: d.office_lunch || undefined,
					target_kcal: d.target?.kcal,
					target_protein_g: d.target?.protein_g,
					planned: d.planned ? { kcal: d.planned.kcal, protein_g: d.planned.protein_g, carbs_g: d.planned.carbs_g, fat_g: d.planned.fat_g, includes_estimate: d.planned.estimated || undefined } : null,
					meals: v.slots.filter((s) => s.date === d.date).map(slotOut),
				})),
				calendar: v.calendar.length ? v.calendar : undefined,
				warnings: v.warnings.length ? v.warnings : undefined,
				cook_sessions: v.plan ? (await listSessions(db, v.plan.id)).map((c) => ({ date: c.date, start: c.start_time, minutes: c.minutes, status: c.status, recipes: c.items.map((i) => `${i.title} ×${i.portions}${i.freeze ? ` (freeze ${i.freeze})` : ""}`) })) : undefined,
				grocery_list: list ? { id: list.id, items: list.items.length, checked: list.items.filter((i) => i.checked).length, estimated_total: list.estimated_total ?? undefined } : undefined,
			};
		},
	}),
	tool({
		name: "grocery_list",
		description: "The grocery list for a week's confirmed plan: items with amounts, store section, pack count and estimated price where known, and which are ticked.",
		inputSchema: z.object({ week: date.optional().describe("Any date in the week; default this week") }),
		async execute(_d, q, db) {
			const ws = toWeekStart(q.week ?? (await localToday(db)));
			const list = await listForWeek(db, ws);
			if (!list) return { week_start: ws, error: "No grocery list yet: confirm the plan first (confirm_meal_plan)." };
			return {
				week_start: ws,
				status: list.status,
				budget: list.budget ?? undefined,
				estimated_total: list.estimated_total ?? undefined,
				items: list.items.map((i) => ({ name: i.name, grams: i.grams_needed ?? undefined, packs: i.packs ?? undefined, section: i.section ?? undefined, price: i.est_price ?? undefined, checked: !!i.checked || undefined, note: i.note ?? undefined })),
			};
		},
	}),
];

/** A product in short form for the model. */
export const productSummary = (p: Product) => ({
	id: p.id,
	name: p.name,
	pack: p.pack_text ?? undefined,
	price: p.price ?? undefined,
	bonus: p.bonus_text ? `${p.bonus_text}${p.bonus_end ? ` until ${p.bonus_end}` : ""}` : undefined,
	category: [p.category, p.subcategory].filter(Boolean).join(" / ") || undefined,
	linked_ingredient: p.ingredient_id ?? undefined,
	per_100g: p.kcal_100g != null ? { kcal: p.kcal_100g, protein_g: p.protein_100g, carbs_g: p.carbs_100g, fat_g: p.fat_100g } : undefined,
	nutriscore: p.nutriscore ?? undefined,
});

export const PRODUCT_TOOLS = [
	tool({
		name: "search_products",
		description:
			"Search the stored products of the user's grocery store (rules.grocery_store, Albert Heijn by default; Dutch product names work best: 'kipfilet', 'broccoli', 'volle yoghurt'). Returns pack size, price, bonus offers, aisle, and which ingredient a product is linked to. Only products for planned ingredients are stored (looked up weekly and when a grocery list is built); also says when that last ran. Use find_store_products to search the store live when nothing fits.",
		inputSchema: z.object({ query: z.string().min(1).max(80), limit: z.number().int().min(1).max(25).optional() }),
		async execute(_d, q, db) {
			const store = (await getProfile(db)).rules.grocery_store;
			const [products, state, count] = await Promise.all([
				searchProducts(db, q.query, q.limit ?? 10, store),
				refreshState(db),
				db.prepare("SELECT count(*) AS n FROM products WHERE supermarket = ?").bind(store).first<{ n: number }>(),
			]);
			return {
				store: SUPERMARKETS[store],
				products: products.map(productSummary),
				catalogue: { products: count?.n ?? 0, last_refresh: state ? { at: state.at, searched: state.searched.length, errors: state.errors.length ? state.errors : undefined } : "never" },
			};
		},
	}),
];

export const COOK_TOOLS = [
	tool({
		name: "meal_day",
		description:
			"One day of eating: planned meals (with recipe, portions, minutes), what's logged, kcal and macros eaten vs target, what's left, the projected total if the rest of the plan is eaten, cook sessions that day, and the cooked boxes in the fridge and freezer (portions left, use-by). Use for 'how am I doing today', 'what can I still eat', before logging, and when suggesting what to eat.",
		inputSchema: z.object({ date: date.optional().describe("Default today") }),
		async execute(_d, q, db) {
			const d = q.date ?? (await localToday(db));
			const [day, boxes, brief] = await Promise.all([dayStatus(db, d), listBatches(db, { inStock: true }), mealBrief(db, d)]);
			return {
				...day,
				brief,
				slots: day.slots.map((s) => ({
					slot: s.slot,
					planned: s.planned ? { kind: s.planned.kind, title: s.planned.title ?? undefined, portions: s.planned.portions, location: s.planned.location, per_portion: s.planned.per_portion ?? undefined, minutes: s.planned.minutes ?? undefined, kcal_est: s.planned.kcal_est ?? undefined } : undefined,
					logged: s.logs.map((l) => ({ status: l.status, description: l.description ?? undefined, kcal: l.kcal ?? undefined, protein_g: l.protein_g ?? undefined, accuracy: l.accuracy })),
				})),
				cook_sessions: day.cook_sessions.map((c) => ({ start: c.start_time, minutes: c.minutes, status: c.status, recipes: c.items.map((i) => i.title) })),
				boxes: boxes.map((b) => ({ title: b.title, storage: b.storage, portions_left: b.portions_left, use_by: b.use_by ?? undefined, kcal: b.kcal ?? undefined, grams_per_portion: b.grams_per_portion ?? undefined })),
			};
		},
	}),
];

export const PANTRY_TOOLS = [
	tool({
		name: "pantry",
		description:
			"What's at home (pantry, fridge, freezer) with quantities and use-by dates; what runs out before the planned meals this week (and on which day); what expires within two days; cooked boxes in the freezer vs the freezer buffer target; recent receipts; and grocery spend this week vs the weekly budget. Use before planning (use up what's there, especially what expires), for 'what do I have', and when the user asks what to buy.",
		inputSchema: z.object({}),
		async execute(_d, _q, db) {
			const today = await localToday(db);
			const profile = await getProfile(db);
			const ws = toWeekStart(today);
			const [st, receipts, spend] = await Promise.all([pantryStatus(db, today, profile.rules), listReceipts(db, 3), grocerySpend(db, ws, addDays(ws, 6))]);
			return {
				today,
				items: st.items.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, location: i.location, use_by: i.use_by ?? undefined })),
				runs_out: st.forecast.filter((f) => f.runs_out_on),
				expiring: st.expiring.map((i) => ({ name: i.name, quantity: i.quantity, unit: i.unit, use_by: i.use_by })),
				freezer: st.freezer,
				recent_receipts: receipts.map((r) => ({ date: r.purchased_at, total: r.total, lines: r.lines.length, unmatched: r.lines.filter((l) => !l.ingredient_id).map((l) => l.name), bank_transaction_linked: !!r.transaction_id })),
				grocery_spend_this_week: { ...spend, budget: profile.grocery_budget_week ?? undefined },
			};
		},
	}),
];

export const REVIEW_TOOLS = [
	tool({
		name: "weekly_review",
		description:
			"Review a week of eating (default: this week on Fri-Sun, else last week): days logged and on target, average kcal and protein vs target, meals eaten as planned, skipped and off-plan, restaurant and delivery spend from the bank transactions, grocery spend vs the weekly budget, cooked boxes that went past their date, recipes eaten but not rated, weight change, and nutrition goals. Use on the weekend before planning the next week, or when asked how the week went. Lead with what went well, then one or two changes for next week.",
		inputSchema: z.object({ week: date.optional().describe("Any date in the week") }),
		async execute(_d, q, db, getData) {
			const today = await localToday(db);
			const ws = toWeekStart(q.week ?? (weekdayIndex(today) >= 4 ? today : addDays(today, -7)));
			return weeklyReview(db, ws, today, getData);
		},
	}),
];

export const MEAL_TOOLS = [...MEAL_TOOLS_BASE, ...PLAN_TOOLS, ...PRODUCT_TOOLS, ...COOK_TOOLS, ...PANTRY_TOOLS, ...REVIEW_TOOLS];
