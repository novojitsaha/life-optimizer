-- Meal planning: profile and targets, ingredients (NEVO and others), Albert
-- Heijn products, recipes, weekly plans, cooked batches, the meal log, pantry,
-- grocery lists and receipts. Goals gain a 'nutrition' metric.
--
-- Quantities are grams unless a column says otherwise. Macros on ingredients
-- and products are per 100 g; on logs they are totals for what was eaten.

-- ---------------------------------------------------------------------------
-- Goals: add the 'nutrition' metric and its rule.
--
-- SQLite can't change a CHECK constraint in place, so the table is rebuilt.
-- DROP TABLE runs an implicit DELETE that fires the foreign key actions on
-- goal_checkins (CASCADE) and habits/events/goals.parent_id (SET NULL), so
-- those links are copied aside first and put back after the rename.

PRAGMA defer_foreign_keys = true;

CREATE TABLE _goal_checkins_backup AS SELECT * FROM goal_checkins;
CREATE TABLE _goal_links_backup AS
	SELECT 'habit' AS kind, id, goal_id FROM habits WHERE goal_id IS NOT NULL
	UNION ALL SELECT 'event', id, goal_id FROM events WHERE goal_id IS NOT NULL
	UNION ALL SELECT 'parent', id, parent_id FROM goals WHERE parent_id IS NOT NULL;

CREATE TABLE goals_new (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	why TEXT,
	area TEXT NOT NULL DEFAULT 'other'
		CHECK (area IN ('health','fitness','sleep','nutrition','finance','learning','work','relationships','other')),
	horizon TEXT NOT NULL DEFAULT 'quarter'
		CHECK (horizon IN ('week','month','quarter','year','someday')),
	parent_id TEXT REFERENCES goals (id) ON DELETE SET NULL,
	metric TEXT NOT NULL DEFAULT 'none'
		CHECK (metric IN ('none','manual','habits','finance','nutrition')),
	direction TEXT CHECK (direction IN ('at_least','at_most')),
	baseline_value REAL,
	target_value REAL,
	unit TEXT,
	aggregate TEXT NOT NULL DEFAULT 'latest' CHECK (aggregate IN ('latest','sum')),
	finance_rule TEXT,
	-- JSON NutritionRule, for metric 'nutrition'
	nutrition_rule TEXT,
	start_date TEXT NOT NULL,
	target_date TEXT,
	status TEXT NOT NULL DEFAULT 'active'
		CHECK (status IN ('active','paused','achieved','dropped')),
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	closed_at TEXT
);
INSERT INTO goals_new (id, title, why, area, horizon, parent_id, metric, direction, baseline_value, target_value, unit, aggregate, finance_rule, start_date, target_date, status, sort_order, created_at, updated_at, closed_at)
	SELECT id, title, why, area, horizon, NULL, metric, direction, baseline_value, target_value, unit, aggregate, finance_rule, start_date, target_date, status, sort_order, created_at, updated_at, closed_at FROM goals;

DROP TABLE goals;
ALTER TABLE goals_new RENAME TO goals;
CREATE INDEX goals_status ON goals (status, target_date);

INSERT INTO goal_checkins SELECT * FROM _goal_checkins_backup WHERE id NOT IN (SELECT id FROM goal_checkins);
UPDATE goals SET parent_id = (SELECT goal_id FROM _goal_links_backup b WHERE b.kind = 'parent' AND b.id = goals.id)
	WHERE id IN (SELECT id FROM _goal_links_backup WHERE kind = 'parent');
UPDATE habits SET goal_id = (SELECT goal_id FROM _goal_links_backup b WHERE b.kind = 'habit' AND b.id = habits.id)
	WHERE id IN (SELECT id FROM _goal_links_backup WHERE kind = 'habit');
UPDATE events SET goal_id = (SELECT goal_id FROM _goal_links_backup b WHERE b.kind = 'event' AND b.id = events.id)
	WHERE id IN (SELECT id FROM _goal_links_backup WHERE kind = 'event');

DROP TABLE _goal_checkins_backup;
DROP TABLE _goal_links_backup;

-- ---------------------------------------------------------------------------
-- Profile, body metrics and targets

-- One row (id = 1). Set up in chat; everything here is editable by the agent.
CREATE TABLE meal_profile (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	height_cm REAL,
	birth_year INTEGER,
	sex TEXT CHECK (sex IN ('male','female')),
	activity TEXT CHECK (activity IN ('sedentary','light','moderate','active','very_active')),
	-- JSON string arrays: "vegetarian", "halal"; "peanuts"; "mushrooms"
	diet TEXT NOT NULL DEFAULT '[]',
	allergies TEXT NOT NULL DEFAULT '[]',
	dislikes TEXT NOT NULL DEFAULT '[]',
	-- JSON MealRules: soft planning rules the agent reads (prep time limits,
	-- cook sessions per week, batch repeat limit, office lunch days, ...)
	rules TEXT NOT NULL DEFAULT '{}',
	grocery_budget_week REAL,
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE body_metrics (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	date TEXT NOT NULL,
	weight_kg REAL,
	body_fat_pct REAL,
	waist_cm REAL,
	note TEXT,
	source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','ai','import')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX body_metrics_date ON body_metrics (date);

-- Daily targets. The row with the latest valid_from <= a date applies to it;
-- day_type 'training' overrides 'default' on training days.
CREATE TABLE nutrition_targets (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	valid_from TEXT NOT NULL,
	day_type TEXT NOT NULL DEFAULT 'default' CHECK (day_type IN ('default','training')),
	kcal REAL NOT NULL,
	protein_g REAL NOT NULL,
	carbs_g REAL NOT NULL,
	fat_g REAL NOT NULL,
	fiber_g REAL,
	-- how the agent got there: "TDEE 2650 - 500 for 0.5 kg/week, 2 g/kg protein"
	reasoning TEXT,
	source TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('user','ai')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	UNIQUE (valid_from, day_type)
);

-- ---------------------------------------------------------------------------
-- Ingredients and products

-- Generic foods. NEVO rows are stored as published (RIVM's terms forbid
-- changing them); 'processed' and the unit columns are our own additions.
CREATE TABLE ingredients (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	name_nl TEXT,
	source TEXT NOT NULL CHECK (source IN ('nevo','off','user','ai')),
	-- NEVO code, barcode, ...
	source_ref TEXT,
	source_version TEXT,
	food_group TEXT,
	-- 1 processed, 0 fresh/whole, NULL unknown
	processed INTEGER CHECK (processed IN (0, 1)),
	kcal_100g REAL,
	protein_100g REAL,
	carbs_100g REAL,
	fat_100g REAL,
	fiber_100g REAL,
	sugar_100g REAL,
	-- how it's counted in recipes and lists: '2 eggs', '1 onion'
	unit TEXT NOT NULL DEFAULT 'g' CHECK (unit IN ('g','ml','piece')),
	grams_per_unit REAL,
	archived_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX ingredients_source ON ingredients (source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX ingredients_name ON ingredients (name);

-- Store products (Albert Heijn for now, imported from Apify).
CREATE TABLE products (
	id TEXT PRIMARY KEY,
	store TEXT NOT NULL DEFAULT 'ah' CHECK (store IN ('ah')),
	external_id TEXT NOT NULL,
	barcode TEXT,
	name TEXT NOT NULL,
	brand TEXT,
	category TEXT,
	subcategory TEXT,
	-- as sold: "500 g", "per stuk", "4 x 125 g"
	pack_text TEXT,
	pack_grams REAL,
	price REAL,
	unit_price_text TEXT,
	bonus_text TEXT,
	bonus_start TEXT,
	bonus_end TEXT,
	nutriscore TEXT,
	ingredient_id TEXT REFERENCES ingredients (id) ON DELETE SET NULL,
	-- per 100 g, from Open Food Facts by barcode when present
	kcal_100g REAL,
	protein_100g REAL,
	carbs_100g REAL,
	fat_100g REAL,
	fiber_100g REAL,
	nutrition_source TEXT CHECK (nutrition_source IN ('off','user')),
	url TEXT,
	image_url TEXT,
	last_seen_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	UNIQUE (store, external_id)
);
CREATE INDEX products_ingredient ON products (ingredient_id);
CREATE INDEX products_barcode ON products (barcode) WHERE barcode IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Recipes

CREATE TABLE recipes (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	description TEXT,
	-- portions the ingredient amounts make
	servings REAL NOT NULL DEFAULT 1,
	prep_minutes INTEGER,
	cook_minutes INTEGER,
	-- JSON: [{ "text": "...", "minutes": 10 }]
	steps TEXT NOT NULL DEFAULT '[]',
	-- JSON string arrays
	tags TEXT NOT NULL DEFAULT '[]',
	meal_types TEXT NOT NULL DEFAULT '[]',
	equipment TEXT NOT NULL DEFAULT '[]',
	freezer_friendly INTEGER NOT NULL DEFAULT 0,
	lunchbox_friendly INTEGER NOT NULL DEFAULT 0,
	fridge_days INTEGER,
	source TEXT NOT NULL DEFAULT 'ai' CHECK (source IN ('ai','user')),
	rating INTEGER CHECK (rating BETWEEN 1 AND 5),
	notes TEXT,
	archived_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE recipe_ingredients (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	recipe_id TEXT NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
	ingredient_id TEXT NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
	grams REAL NOT NULL,
	-- as written in the recipe: "2 cloves", "1 tbsp"
	display_qty TEXT,
	note TEXT,
	optional INTEGER NOT NULL DEFAULT 0,
	sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX recipe_ingredients_recipe ON recipe_ingredients (recipe_id, sort_order);
CREATE INDEX recipe_ingredients_ingredient ON recipe_ingredients (ingredient_id);

-- ---------------------------------------------------------------------------
-- Plans, batches and the log

CREATE TABLE meal_plans (
	id TEXT PRIMARY KEY,
	-- Monday (settings.week_start) of the planned week
	week_start TEXT NOT NULL UNIQUE,
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','closed')),
	budget REAL,
	-- JSON string array of goal ids the plan serves
	goal_ids TEXT NOT NULL DEFAULT '[]',
	notes TEXT,
	created_by TEXT NOT NULL DEFAULT 'ai' CHECK (created_by IN ('user','ai')),
	confirmed_at TEXT,
	closed_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- A cooked recipe, split into equal portions.
CREATE TABLE batches (
	id TEXT PRIMARY KEY,
	recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
	plan_id TEXT REFERENCES meal_plans (id) ON DELETE SET NULL,
	-- the cook session in the calendar
	event_id TEXT REFERENCES events (id) ON DELETE SET NULL,
	title TEXT NOT NULL,
	cooked_on TEXT NOT NULL,
	portions INTEGER NOT NULL,
	portions_left INTEGER NOT NULL,
	grams_per_portion REAL,
	-- macros per portion, fixed when cooked
	kcal REAL,
	protein_g REAL,
	carbs_g REAL,
	fat_g REAL,
	fiber_g REAL,
	storage TEXT NOT NULL DEFAULT 'fridge' CHECK (storage IN ('fridge','freezer')),
	use_by TEXT,
	notes TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX batches_left ON batches (portions_left, use_by);

CREATE TABLE meal_slots (
	id TEXT PRIMARY KEY,
	plan_id TEXT NOT NULL REFERENCES meal_plans (id) ON DELETE CASCADE,
	date TEXT NOT NULL,
	slot TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner','snack')),
	-- recipe: cook or assemble it fresh; batch: a portion from a cooked batch;
	-- out: eating out; free: nothing planned
	kind TEXT NOT NULL CHECK (kind IN ('recipe','batch','out','free')),
	recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
	batch_id TEXT REFERENCES batches (id) ON DELETE SET NULL,
	portions REAL NOT NULL DEFAULT 1,
	location TEXT NOT NULL DEFAULT 'home' CHECK (location IN ('home','office','out')),
	kcal_est REAL,
	note TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX meal_slots_date ON meal_slots (date, slot);
CREATE INDEX meal_slots_plan ON meal_slots (plan_id, date);

CREATE TABLE meal_logs (
	id TEXT PRIMARY KEY,
	date TEXT NOT NULL,
	slot TEXT NOT NULL CHECK (slot IN ('breakfast','lunch','dinner','snack')),
	status TEXT NOT NULL DEFAULT 'eaten' CHECK (status IN ('eaten','skipped')),
	slot_id TEXT REFERENCES meal_slots (id) ON DELETE SET NULL,
	batch_id TEXT REFERENCES batches (id) ON DELETE SET NULL,
	recipe_id TEXT REFERENCES recipes (id) ON DELETE SET NULL,
	-- what was eaten, for off-plan meals: "Burger and fries at Loetje"
	description TEXT,
	portions REAL NOT NULL DEFAULT 1,
	kcal REAL,
	protein_g REAL,
	carbs_g REAL,
	fat_g REAL,
	fiber_g REAL,
	-- 'computed' from a recipe or batch, 'estimate' by the AI, 'user' typed in
	accuracy TEXT NOT NULL DEFAULT 'computed' CHECK (accuracy IN ('computed','estimate','user')),
	source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','ai')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX meal_logs_date ON meal_logs (date, slot);

-- ---------------------------------------------------------------------------
-- Pantry, grocery lists and receipts

CREATE TABLE pantry_items (
	id TEXT PRIMARY KEY,
	ingredient_id TEXT REFERENCES ingredients (id) ON DELETE SET NULL,
	product_id TEXT REFERENCES products (id) ON DELETE SET NULL,
	name TEXT NOT NULL,
	quantity REAL NOT NULL,
	unit TEXT NOT NULL DEFAULT 'g' CHECK (unit IN ('g','ml','piece')),
	location TEXT NOT NULL DEFAULT 'pantry' CHECK (location IN ('pantry','fridge','freezer')),
	use_by TEXT,
	source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('list','receipt','user','ai')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX pantry_items_ingredient ON pantry_items (ingredient_id);

CREATE TABLE grocery_lists (
	id TEXT PRIMARY KEY,
	plan_id TEXT REFERENCES meal_plans (id) ON DELETE SET NULL,
	store TEXT NOT NULL DEFAULT 'ah' CHECK (store IN ('ah')),
	status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
	budget REAL,
	estimated_total REAL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	completed_at TEXT
);

CREATE TABLE grocery_items (
	id TEXT PRIMARY KEY,
	list_id TEXT NOT NULL REFERENCES grocery_lists (id) ON DELETE CASCADE,
	ingredient_id TEXT REFERENCES ingredients (id) ON DELETE SET NULL,
	product_id TEXT REFERENCES products (id) ON DELETE SET NULL,
	name TEXT NOT NULL,
	-- what the plan needs, before rounding to packs
	grams_needed REAL,
	packs INTEGER,
	section TEXT,
	est_price REAL,
	checked INTEGER NOT NULL DEFAULT 0,
	note TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX grocery_items_list ON grocery_items (list_id, section, sort_order);

CREATE TABLE receipts (
	id TEXT PRIMARY KEY,
	store TEXT NOT NULL DEFAULT 'ah' CHECK (store IN ('ah')),
	purchased_at TEXT NOT NULL,
	total REAL,
	-- JSON: [{ "name", "quantity", "price", "product_id"?, "ingredient_id"? }]
	lines TEXT NOT NULL DEFAULT '[]',
	-- the matching bank transaction (no foreign key: statements can be re-imported)
	transaction_id TEXT,
	grocery_list_id TEXT REFERENCES grocery_lists (id) ON DELETE SET NULL,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX receipts_date ON receipts (purchased_at);
