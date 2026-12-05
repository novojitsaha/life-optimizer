// Meal planning: row types and schemas shared by the Worker (API, AI tools)
// and the React app. Quantities are grams; ingredient macros are per 100 g.
import { z } from "zod";

/** Dutch supermarkets the product lookup can search (codes from the Apify actor). */
export const SUPERMARKETS = {
	ah: "Albert Heijn",
	jumbo: "Jumbo",
	lidl: "Lidl",
	aldi: "Aldi",
	plus: "Plus",
	dirk: "Dirk",
	vomar: "Vomar",
	hoogvliet: "Hoogvliet",
	spar: "SPAR",
	poiesz: "Poiesz",
	dekamarkt: "DekaMarkt",
} as const;
export type Supermarket = keyof typeof SUPERMARKETS;
export const SUPERMARKET_CODES = Object.keys(SUPERMARKETS) as [Supermarket, ...Supermarket[]];

export const MEAL_SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

/** Energy and macros. kcal in kcal, the rest in grams. */
export interface Macros {
	kcal: number;
	protein_g: number;
	carbs_g: number;
	fat_g: number;
	fiber_g: number;
}

export interface NutritionTarget {
	kcal: number;
	protein_g: number;
	carbs_g: number;
	fat_g: number;
	fiber_g: number | null;
}

export interface NutritionTargetRow extends NutritionTarget {
	id: number;
	valid_from: string;
	day_type: "default" | "training";
	reasoning: string | null;
	source: "user" | "ai";
}

export interface Ingredient {
	id: string;
	name: string;
	name_nl: string | null;
	source: "nevo" | "off" | "user" | "ai";
	source_ref: string | null;
	source_version: string | null;
	food_group: string | null;
	processed: 0 | 1 | null;
	kcal_100g: number | null;
	protein_100g: number | null;
	carbs_100g: number | null;
	fat_100g: number | null;
	fiber_100g: number | null;
	sugar_100g: number | null;
	unit: "g" | "ml" | "piece";
	grams_per_unit: number | null;
}

/** A meal as logged: one row of meal_logs. */
export interface MealLog {
	id: string;
	date: string;
	slot: MealSlot;
	status: "eaten" | "skipped";
	slot_id: string | null;
	batch_id: string | null;
	recipe_id: string | null;
	description: string | null;
	portions: number;
	kcal: number | null;
	protein_g: number | null;
	carbs_g: number | null;
	fat_g: number | null;
	fiber_g: number | null;
	accuracy: "computed" | "estimate" | "user";
	source: "user" | "ai";
	/** JSON [{ ingredient_id, grams }] taken from the pantry, for meals cooked fresh. */
	pantry_used?: string | null;
}

/**
 * Soft planning rules the agent reads and edits in chat. Every field has a
 * default so nothing is hard-coded elsewhere; the profile stores only what
 * differs.
 */
export const mealRules = z.object({
	/** Longest hands-on + cooking time for a batch recipe. */
	batch_max_minutes: z.number().int().min(5).max(480).default(60),
	/** Longest time for a meal made fresh on the day. */
	quick_max_minutes: z.number().int().min(1).max(240).default(20),
	/** Cook sessions the planner aims for; it may pick more or fewer per week. */
	cook_sessions_per_week: z.number().int().min(0).max(14).default(2),
	/** How many times one batch may appear in a week. */
	batch_repeat_max: z.number().int().min(1).max(14).default(4),
	/** Days of a cooked batch in the fridge before it should be eaten or frozen. */
	fridge_days_max: z.number().int().min(1).max(7).default(4),
	/** Weekdays (0 = Monday) when lunch is eaten at the office and must travel. */
	office_lunch_days: z.array(z.number().int().min(0).max(6)).default([]),
	/** Prefer fresh, whole ingredients over processed ones. */
	prefer_fresh: z.boolean().default(true),
	/** Frozen portions to keep as an emergency buffer. */
	freezer_buffer_portions: z.number().int().min(0).max(30).default(4),
	/** Days without a repeat before a recipe is suggested again (favourites excepted). */
	recipe_repeat_days: z.number().int().min(0).max(90).default(14),
	/** Weekday (0 = Monday) of the weekly grocery run; it goes in the calendar when the plan is confirmed. */
	grocery_day: z.number().int().min(0).max(6).default(6),
	/** Local start time of the grocery run, HH:MM. */
	grocery_time: z.string().regex(/^\d{2}:\d{2}$/).default("11:00"),
	/** Minutes the grocery run takes. */
	grocery_minutes: z.number().int().min(10).max(240).default(45),
	/** Supermarket the grocery list is priced at (products, packs, bonus offers). */
	grocery_store: z.enum(SUPERMARKET_CODES).default("ah"),
	/** Anything else the agent should keep in mind, in your words. */
	notes: z.array(z.string().max(300)).max(30).default([]),
});
export type MealRules = z.infer<typeof mealRules>;

/** Rules from the stored JSON, with defaults for anything missing or invalid. */
export function parseMealRules(json: string | null | undefined): MealRules {
	let raw: unknown = {};
	try {
		raw = json ? JSON.parse(json) : {};
	} catch {
		raw = {};
	}
	const parsed = mealRules.safeParse(raw);
	if (parsed.success) return parsed.data;
	// Keep the valid fields, default the rest.
	const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
	const out: Record<string, unknown> = {};
	for (const [k, schema] of Object.entries(mealRules.shape)) {
		const r = (schema as z.ZodType).safeParse(obj[k]);
		if (r.success) out[k] = r.data;
	}
	return mealRules.parse(out);
}

// ---------------------------------------------------------------------------
// Nutrition goals

export const nutritionRule = z.object({
	/**
	 * days_on_target: days with kcal within the tolerance of the target and
	 *   protein at least the target minus the tolerance.
	 * logged_days: days with at least one meal logged.
	 * avg_*: daily average over days with meals logged.
	 */
	measure: z.enum(["days_on_target", "logged_days", "avg_kcal", "avg_protein", "avg_carbs", "avg_fat"]),
	/** 'week': each week is judged on its own. 'goal_period': since start_date. */
	per: z.enum(["week", "goal_period"]).default("week"),
	/** Share of the target that still counts as on target, for days_on_target. */
	tolerance: z.number().min(0).max(0.5).default(0.1),
});
export type NutritionRule = z.infer<typeof nutritionRule>;

// ---------------------------------------------------------------------------
// Profile, recipes, plans and lists (API shapes)

export interface MealProfile {
	height_cm: number | null;
	birth_year: number | null;
	sex: "male" | "female" | null;
	activity: "sedentary" | "light" | "moderate" | "active" | "very_active" | null;
	diet: string[];
	allergies: string[];
	dislikes: string[];
	rules: MealRules;
	grocery_budget_week: number | null;
	updated_at: string | null;
}

export interface RecipeMacros {
	total: Macros;
	per_portion: Macros;
	/** Raw weight of all ingredients. */
	total_grams: number;
	/** Ingredients without full nutrition data (counted as 0 where unknown). */
	incomplete: string[];
}

export interface RecipeStep {
	text: string;
	minutes?: number;
}

export interface Recipe {
	id: string;
	title: string;
	description: string | null;
	servings: number;
	prep_minutes: number | null;
	cook_minutes: number | null;
	total_minutes: number | null;
	steps: RecipeStep[];
	tags: string[];
	meal_types: string[];
	equipment: string[];
	freezer_friendly: boolean;
	lunchbox_friendly: boolean;
	fridge_days: number | null;
	source: "ai" | "user";
	rating: number | null;
	notes: string | null;
	archived: boolean;
	ingredients: {
		ingredient_id: string;
		name: string;
		grams: number;
		display_qty: string | null;
		note: string | null;
		optional: boolean;
		source: Ingredient["source"];
		processed: Ingredient["processed"];
	}[];
	macros: RecipeMacros;
	/** NEVO credit when any ingredient's values come from NEVO (RIVM's terms). */
	nutrition_source: string | null;
	created_at: string;
	updated_at: string;
}

export interface PlanSlot {
	date: string;
	slot: MealSlot;
	kind: "recipe" | "batch" | "out" | "free";
	recipe_id: string | null;
	batch_id?: string | null;
	portions: number;
	location: "home" | "office" | "out";
	kcal_est: number | null;
}

export interface CalendarHint {
	date: string;
	slot: MealSlot;
	reason: string;
	kind: "out" | "away";
}

export interface PlanWarning {
	date?: string;
	slot?: MealSlot;
	recipe?: string;
	message: string;
}

export interface MealPlan {
	id: string;
	week_start: string;
	status: "draft" | "confirmed" | "closed";
	budget: number | null;
	goal_ids: string;
	notes: string | null;
	created_by: "user" | "ai";
	confirmed_at: string | null;
	closed_at: string | null;
	/** The weekly grocery run in the calendar. */
	grocery_event_id?: string | null;
	created_at: string;
	updated_at: string;
}

export interface MealSlotRow extends PlanSlot {
	id: string;
	plan_id: string;
	note: string | null;
	sort_order: number;
}

export interface PlanView {
	week_start: string;
	plan: MealPlan | null;
	slots: (MealSlotRow & { recipe_title: string | null; per_portion: Macros | null; total_minutes: number | null })[];
	days: { date: string; target: NutritionTarget | null; planned: (Macros & { estimated: boolean }) | null; office_lunch: boolean }[];
	calendar: CalendarHint[];
	warnings: PlanWarning[];
	budget: number | null;
}

export interface GroceryList {
	id: string;
	plan_id: string | null;
	store: "ah";
	/** Where the list is priced. */
	supermarket: Supermarket;
	status: "open" | "done";
	budget: number | null;
	estimated_total: number | null;
	created_at: string;
	completed_at: string | null;
}

export interface GroceryItem {
	id: string;
	list_id: string;
	ingredient_id: string | null;
	product_id: string | null;
	name: string;
	grams_needed: number | null;
	packs: number | null;
	section: string | null;
	est_price: number | null;
	checked: number;
	note: string | null;
	sort_order: number;
}


// ---------------------------------------------------------------------------
// Cooking and the meal log

export interface CookItem {
	recipe_id: string;
	title: string;
	/** Portions to cook for the planned slots. */
	portions: number;
	/** Of those, portions to freeze because they're eaten after the fridge limit. */
	freeze: number;
	minutes: number;
	/** Minutes after the session start to begin this recipe. */
	start_offset: number;
	first_use: string;
	last_use: string;
}

export interface CookSession {
	id: string;
	plan_id: string;
	event_id: string | null;
	date: string;
	start_time: string;
	minutes: number;
	items: CookItem[];
	status: "planned" | "done" | "skipped";
}

export interface Batch {
	id: string;
	recipe_id: string | null;
	plan_id: string | null;
	event_id: string | null;
	title: string;
	cooked_on: string;
	portions: number;
	portions_left: number;
	grams_per_portion: number | null;
	kcal: number | null;
	protein_g: number | null;
	carbs_g: number | null;
	fat_g: number | null;
	fiber_g: number | null;
	storage: "fridge" | "freezer";
	use_by: string | null;
	notes: string | null;
}

export interface DaySlot {
	slot: MealSlot;
	planned: (MealSlotRow & { title: string | null; per_portion: Macros | null; minutes: number | null }) | null;
	logs: MealLog[];
}

export interface DayStatus {
	date: string;
	target: NutritionTarget | null;
	eaten: Macros;
	remaining: Macros | null;
	/** Eaten plus what's still planned and not logged. */
	projected: Macros;
	slots: DaySlot[];
	cook_sessions: CookSession[];
	/** Reminders for the day: cook session, defrosting for tomorrow, food to use up. */
	brief?: string[];
}

// ---------------------------------------------------------------------------
// Pantry and receipts

export interface PantryItem {
	id: string;
	ingredient_id: string | null;
	product_id: string | null;
	name: string;
	quantity: number;
	unit: "g" | "ml" | "piece";
	location: "pantry" | "fridge" | "freezer";
	use_by: string | null;
	source: "list" | "receipt" | "user" | "ai";
}

export interface Forecast {
	ingredient_id: string;
	name: string;
	have_grams: number;
	need_grams: number;
	/** First planned day the stock doesn't cover, or null when it lasts the week. */
	runs_out_on: string | null;
	/** Earliest use-by of the stock. */
	use_by: string | null;
}

export interface PantryStatus {
	items: PantryItem[];
	forecast: Forecast[];
	expiring: PantryItem[];
	freezer: { portions: number; target: number; short_by: number; boxes: { title: string; portions_left: number; use_by: string | null }[] };
}

export interface ReceiptLine {
	name: string;
	quantity: number;
	price: number | null;
	weight_grams: number | null;
	product_id: string | null;
	ingredient_id: string | null;
	ingredient_name: string | null;
	/** What went into the pantry for this line. */
	pantry_id: string | null;
	added: { quantity: number; unit: "g" | "ml" | "piece" } | null;
}

export interface Receipt {
	id: string;
	store: "ah";
	purchased_at: string;
	total: number | null;
	lines: ReceiptLine[];
	transaction_id: string | null;
	grocery_list_id: string | null;
	r2_key: string | null;
	created_at: string;
}

export interface WeeklyReview {
	week_start: string;
	week_end: string;
	days: { date: string; logged: number; kcal: number; protein_g: number; target_kcal: number | null; target_protein_g: number | null; on_target: boolean | null }[];
	summary: {
		days_logged: number;
		days_on_target: number;
		avg_kcal: number | null;
		avg_protein_g: number | null;
		target_kcal: number | null;
		target_protein_g: number | null;
		planned_meals: number;
		eaten_as_planned: number;
		skipped: number;
		off_plan: { date: string; slot: string; description: string | null; kcal: number | null }[];
	};
	eating_out: { restaurants: number; restaurant_spend: number; delivery_orders: number; delivery_spend: number; examples: string[] };
	groceries: { spend: number; from_receipts: number; bank_only: number; budget: number | null; over_by: number | null };
	wasted_boxes: { title: string; portions: number; use_by: string }[];
	recipes_to_rate: { id: string; title: string }[];
	weight: { start: number | null; end: number | null; change: number | null };
	nutrition_goals: { title: string; value: number | null; target: number | null; unit: string | null }[];
}
