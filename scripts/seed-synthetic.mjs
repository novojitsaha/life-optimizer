// Fills the LOCAL D1 database with made-up data (June to mid-November 2026,
// two accounts) for development, screenshots and API checks. All data is fake.
//
//   node scripts/seed-synthetic.mjs            # uses .wrangler/state
//   node scripts/seed-synthetic.mjs --persist-to <dir>
//
// It deletes all existing rows in the local database first. It never touches
// the remote database.
//
// Built-in patterns: recurring rent, salary, gym, internet and Netflix (with a
// price increase in October); Spotify monthly but not confirmed (a recurring
// suggestion); the gym charge missing in November; an unusually large Albert
// Heijn charge; a double-charged Zalando order; a large first-time MediaMarkt
// purchase; bank fees; transfers between own accounts; Albert Heijn name
// variants ("AH", "AH to go") merged under Albert Heijn; and budgets. Life
// data: habits with 60 days of ticks, goals with check-ins, and events.

import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const persistAt = args.indexOf("--persist-to");
const persist = persistAt >= 0 ? ["--persist-to", args[persistAt + 1]] : [];

let s = 20260601;
const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const between = (lo, hi) => Math.round((lo + (hi - lo) * rand()) * 100) / 100;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const q = (v) => (v === null || v === undefined ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

const MONTHS = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
const lastDay = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
const END = "2026-11-14";
const day = (m, d) => `${m}-${String(Math.min(d, lastDay(m))).padStart(2, "0")}`;

const ING = { bank: "ING", account: "NL91 INGB 0004 3862 74", currency: "EUR", key: "NL91INGB0004386274|EUR" };
const REV = { bank: "Revolut", account: "LT12 3250 0123 4567 8910", currency: "EUR", key: "LT123250012345678910|EUR" };

const statements = [];
const txs = [];
let n = 0;
function add(acct, date, amount, merchant, description, category, source = "ai") {
	if (date > END) return;
	txs.push({ id: `seed-tx-${++n}`, acct, date, amount, merchant, description, category, source });
}

for (const m of MONTHS) {
	// ING: income, bills, groceries, transport
	add(ING, day(m, 1), -1250, "De Key", "WONINGSTICHTING DE KEY HUUR", "Rent & Housing");
	if (m !== "2026-11") add(ING, day(m, 2), -29.99, "Basic-Fit", "BASIC-FIT NEDERLAND B.V.", "Health & Fitness");
	add(ING, day(m, 3), -400, "Revolut", "NAAR REVOLUT TOP-UP", "Transfers");
	add(ING, day(m, 5), -between(92, 138), "Vattenfall", "VATTENFALL KLANTENSERVICE", "Utilities");
	add(ING, day(m, 6), -52.5, "Ziggo", "ZIGGO SERVICES BV", "Utilities");
	add(ING, day(m, 7), m >= "2026-10" ? -15.99 : -13.99, "Netflix", "NETFLIX.COM AMSTERDAM", "Subscriptions");
	add(ING, day(m, 24), 3412.55, "Acme BV", "ACME BV SALARIS", "Income");
	add(ING, day(m, 25), -300, "Savings account", "NAAR SPAARREKENING NL12INGB0001234567", "Transfers");
	add(ING, day(m, 31), -3.65, "ING", "KOSTEN BETAALPAKKET", "Fees & Charges");
	for (const d of [4, 11, 18, 25]) add(ING, day(m, d), -between(32, 78), "Albert Heijn", `ALBERT HEIJN ${pick([1021, 1234, 1408])} AMSTERDAM`, "Groceries");
	add(ING, day(m, 9), -between(8, 22), "AH", "AH 8015 UTRECHT", "Groceries");
	add(ING, day(m, 16), -between(4, 12), "AH to go", "AH TO GO 5812 CENTRAAL", "Groceries");
	for (const d of [8, 21]) add(ING, day(m, d), -between(15, 55), "Jumbo", "JUMBO SUPERMARKTEN AMSTERDAM", "Groceries");
	for (const d of [2, 10, 17, 27]) add(ING, day(m, d), -between(3.4, 24), "NS", "NS GROEP IZ NS REIZIGERS", "Transport");
	add(ING, day(m, 12), between(15, 40), "J. de Vries", "TIKKIE J. DE VRIES ETENTJE", "Transfers");

	// Revolut: card spending
	add(REV, day(m, 3), 400, "ING top-up", "TOP-UP FROM NL91INGB0004386274", "Transfers");
	add(REV, day(m, 11), -11.99, "Spotify", "SPOTIFY P2A3B4C5D6 STOCKHOLM", "Subscriptions");
	for (const d of [6, 14, 22]) add(REV, day(m, d), -between(22, 68), pick(["De Kas", "Wagamama", "Bar Centraal", "Pizzeria Napoli"]), "RESTAURANT", "Restaurants");
	for (const d of [9, 23]) add(REV, day(m, d), -between(19, 41), "Thuisbezorgd", "THUISBEZORGD.NL", "Restaurants");
	for (const d of [4, 8, 12, 19, 26]) add(REV, day(m, d), -between(3.2, 6.8), pick(["Starbucks", "Coffee Company"]), "COFFEE", "Coffee & Snacks");
	add(REV, day(m, 15), -between(14, 48), "Cafe de Klos", "CAFE DE KLOS AMSTERDAM", "Bars & Nightlife");
	add(REV, day(m, 18), -between(12, 95), pick(["bol.com", "Amazon"]), "ONLINE ORDER", "Shopping");
	add(REV, day(m, 20), -between(9, 31), pick(["Uber", "GVB"]), "RIDE", "Transport");
	if (["2026-07", "2026-09", "2026-11"].includes(m)) add(REV, day(m, 13), -between(13, 32), "Pathe", "PATHE TUSCHINSKI", "Entertainment");
	if (["2026-06", "2026-09"].includes(m)) add(REV, day(m, 27), -between(25, 90), pick(["Zara", "H&M"]), "CLOTHING", "Clothing & Fashion");
	add(REV, day(m, 28), -between(4, 26), "Kruidvat", "KRUIDVAT 7781", "Shopping");
}
// Specials
add(ING, "2026-08-14", -246.4, "KLM", "KLM ROYAL DUTCH AIRLINES", "Travel");
add(ING, "2026-08-15", -189, "Booking.com", "BOOKING.COM HOTEL RESERVATION", "Travel");
add(ING, "2026-09-19", -310.75, "Albert Heijn", "ALBERT HEIJN 1234 AMSTERDAM", "Groceries"); // unusually large
add(REV, "2026-10-08", -59.9, "Zalando", "ZALANDO SE BERLIN", "Clothing & Fashion");
add(REV, "2026-10-09", -59.9, "Zalando", "ZALANDO SE BERLIN", "Clothing & Fashion"); // likely duplicate
add(ING, "2026-10-17", -899, "MediaMarkt", "MEDIAMARKT AMSTERDAM", "Shopping"); // large first time
add(ING, "2026-11-05", -25, "UNICEF", "STICHTING UNICEF NEDERLAND", "Gifts & Donations");

// Statements: ING per month, Revolut per two months.
const groups = [
	...MONTHS.map((m) => ({ acct: ING, from: `${m}-01`, to: m === "2026-11" ? END : day(m, 31), name: `synthetic-ing-${m}.pdf` })),
	{ acct: REV, from: "2026-06-01", to: "2026-07-31", name: "synthetic-revolut-2026-06-07.pdf" },
	{ acct: REV, from: "2026-08-01", to: "2026-09-30", name: "synthetic-revolut-2026-08-09.pdf" },
	{ acct: REV, from: "2026-10-01", to: END, name: "synthetic-revolut-2026-10-11.pdf" },
];
let si = 0;
for (const g of groups) {
	const id = `seed-st-${++si}`;
	const list = txs.filter((t) => t.acct === g.acct && t.date >= g.from && t.date <= g.to);
	list.forEach((t) => (t.statement = id));
	statements.push({ id, ...g, count: list.length, inserted: list.length, links: list });
}
// An overlapping ING download (15 Oct - 14 Nov): every transaction in it was
// already imported from the monthly statements, so nothing new is inserted.
{
	const g = { acct: ING, from: "2026-10-15", to: END, name: "synthetic-ing-2026-10-15-to-11-14.pdf" };
	const list = txs.filter((t) => t.acct === ING && t.date >= g.from && t.date <= g.to);
	statements.push({ id: `seed-st-${++si}`, ...g, count: list.length, inserted: 0, links: list });
}

const sql = [
	"DELETE FROM ai_usage;",
	"DELETE FROM tool_cache;",
	"DELETE FROM tool_calls;",
	"DELETE FROM digests;",
	"DELETE FROM memories;",
	"UPDATE app_meta SET value = value + 1 WHERE key = 'data_version';",
	"DELETE FROM flag_dismissals;",
	"DELETE FROM dismissed_recurring_suggestions;",
	"DELETE FROM recurring_rules;",
	"DELETE FROM merchant_overrides;",
	"DELETE FROM merchant_aliases;",
	"DELETE FROM merchant_variant_rules;",
	"DELETE FROM budgets;",
	"DELETE FROM statement_transactions;",
	"DELETE FROM transactions;",
	"DELETE FROM statements;",
];
for (const st of statements) {
	sql.push(
		`INSERT INTO statements (id, r2_key, filename, size_bytes, page_count, bank, account_iban_or_name, account_key, currency, period_start, period_end, status, extraction_method, transaction_count, inserted_count, uploaded_at, processed_at) VALUES (${[
			st.id, `statements/${st.id}.pdf`, st.name, 48213, 2, st.acct.bank, st.acct.account, st.acct.key, "EUR", st.from, st.to, "done", "text", st.count, st.inserted, `${st.to}T09:00:00.000Z`, `${st.to}T09:01:00.000Z`,
		].map(q).join(", ")});`,
	);
}
const links = statements.flatMap((st) => st.links.map((t) => `INSERT INTO statement_transactions (statement_id, transaction_id) VALUES (${q(st.id)}, ${q(t.id)});`));
for (const t of txs) {
	sql.push(
		`INSERT INTO transactions (id, statement_id, date, description, merchant, amount, currency, category, category_source, dedupe_hash) VALUES (${[
			t.id, t.statement, t.date, t.description, t.merchant, t.amount, "EUR", t.category, t.source, `seed:${t.id}`,
		].map(q).join(", ")});`,
	);
}
sql.push(...links);
sql.push(
	"INSERT INTO merchant_aliases (alias_key, canonical_key, canonical_name) VALUES ('ah', 'albert heijn', 'Albert Heijn'), ('ah to go', 'albert heijn', 'Albert Heijn');",
	"INSERT INTO recurring_rules (merchant_key, merchant, amount, tolerance, category) VALUES ('de key', 'De Key', 1250, 0.1, 'Rent & Housing'), ('netflix', 'Netflix', 13.99, 0.15, 'Subscriptions'), ('basic-fit', 'Basic-Fit', 29.99, 0.1, 'Health & Fitness'), ('ziggo', 'Ziggo', 52.5, 0.1, 'Utilities');",
	"INSERT INTO budgets (category, amount) VALUES ('*', 2300), ('Groceries', 350), ('Restaurants', 160), ('Coffee & Snacks', 25), ('Shopping', 150), ('Transport', 90);",
);

// Synthetic AI usage (made-up token counts) so the AI Usage page has data:
// statement reading and categorization per statement, plus chat questions
// spread over the last 30 days.
{
	const model = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";
	const cost = (i, o) => (i * 0.3 + o * 1.2) / 1e6;
	let seed = 7;
	const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
	const usage = (at, feature, task, i, o, extra = {}) =>
		`INSERT INTO ai_usage (created_at, feature, task, model, input_tokens, output_tokens, cost_usd, statement_id, conversation_id, message_id) VALUES (${[
			at, feature, task, model, i, o, cost(i, o), extra.statement ?? null, extra.conversation ?? null, extra.message ?? null,
		].map(q).join(", ")});`;
	for (const st of statements) {
		const at = `${st.to}T09:00:30.000Z`;
		for (let k = 0; k < 2; k++) sql.push(usage(at, "categorization", "categorize", 1800 + Math.round(rnd() * 900), 2500 + Math.round(rnd() * 2500), { statement: st.id }));
	}
	const now = Date.now();
	for (let c = 0; c < 9; c++) {
		const day = new Date(now - Math.round(rnd() * 28) * 86_400_000).toISOString().slice(0, 10);
		const questions = 1 + Math.round(rnd() * 4);
		for (let m = 0; m < questions; m++) {
			const steps = 1 + Math.round(rnd() * 2);
			for (let k = 0; k < steps; k++) {
				sql.push(usage(`${day}T1${m}:0${k}:00.000Z`, "chat", "chat", 3500 + Math.round(rnd() * 3000), 300 + Math.round(rnd() * 900), { conversation: `seed-chat-${c}`, message: `seed-msg-${c}-${m}` }));
			}
		}
	}
}

// Life: 6 habits, 4 goals and events, with 60 days of habit ticks ending
// today, so the Today, Habits, Goals and Calendar pages have data.
{
	let seed = 11;
	const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
	const DAY = 86_400_000;
	const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
	const today = Date.parse(`${todayStr}T00:00:00Z`);
	const d = (offset) => new Date(today + offset * DAY).toISOString().slice(0, 10);
	const dow = (offset) => (new Date(today + offset * DAY).getUTCDay() + 6) % 7; // 0 = Monday
	sql.push(
		"DELETE FROM event_exceptions;",
		"DELETE FROM events;",
		"DELETE FROM calendar_sources;",
		"DELETE FROM habit_logs;",
		"DELETE FROM habits;",
		"DELETE FROM goal_checkins;",
		"DELETE FROM goals;",
	);
	const goal = (g) =>
		`INSERT INTO goals (id, title, why, area, horizon, metric, direction, baseline_value, target_value, unit, aggregate, finance_rule, start_date, target_date) VALUES (${[
			g.id, g.title, g.why, g.area, g.horizon, g.metric, g.direction, g.baseline, g.target, g.unit, g.aggregate ?? "latest", g.rule ? JSON.stringify(g.rule) : null, g.start, g.due,
		].map(q).join(", ")});`;
	sql.push(
		goal({ id: "seed-goal-half", title: "Run a half marathon", why: "Prove I can train consistently", area: "fitness", horizon: "quarter", metric: "manual", direction: "at_least", baseline: 0, target: 300, unit: "km", aggregate: "sum", start: d(-60), due: d(60) }),
		goal({ id: "seed-goal-gym", title: "Gym 80% of planned days", why: null, area: "fitness", horizon: "quarter", metric: "habits", direction: "at_least", baseline: null, target: 80, unit: "%", start: d(-60), due: d(30) }),
		goal({ id: "seed-goal-eatout", title: "Restaurants under €150 a month", why: "Save for the trip", area: "finance", horizon: "year", metric: "finance", direction: "at_most", baseline: null, target: 150, unit: "EUR", rule: { measure: "category_spend", category: "Restaurants", per: "month" }, start: "2026-06-01", due: null }),
		goal({ id: "seed-goal-weight", title: "Weigh 75 kg", why: null, area: "health", horizon: "quarter", metric: "manual", direction: "at_most", baseline: 80, target: 75, unit: "kg", start: d(-60), due: d(10) }),
	);
	for (let i = -58; i <= 0; i += 3) sql.push(`INSERT INTO goal_checkins (goal_id, date, value) VALUES ('seed-goal-half', ${q(d(i))}, ${Math.round((4 + rnd() * 8) * 10) / 10});`);
	for (let i = -56; i <= 0; i += 7) sql.push(`INSERT INTO goal_checkins (goal_id, date, value) VALUES ('seed-goal-weight', ${q(d(i))}, ${Math.round((80 - ((i + 60) / 60) * 3 + rnd() * 0.6) * 10) / 10});`);

	const habits = [
		{ id: "seed-habit-gym", name: "Gym", kind: "build", goal: "seed-goal-gym", area: "fitness", schedule: "weekdays", weekdays: 1 + 4 + 16, icon: "dumbbell", p: 0.8 },
		{ id: "seed-habit-read", name: "Read 20 minutes", kind: "build", area: "learning", schedule: "daily", icon: "book-open", p: 0.85 },
		{ id: "seed-habit-water", name: "Drink water", kind: "build", area: "health", schedule: "daily", target: 8, unit: "glasses", icon: "glass-water", p: 0.7 },
		{ id: "seed-habit-run", name: "Run", kind: "build", goal: "seed-goal-half", area: "fitness", schedule: "per_week", per_week: 3, icon: "footprints", p: 0.45 },
		{ id: "seed-habit-sugar", name: "No sugar", kind: "avoid", area: "nutrition", schedule: "daily", icon: "candy-off", p: 0.9 },
		{ id: "seed-habit-phone", name: "No phone in bed", kind: "avoid", area: "sleep", schedule: "daily", icon: "smartphone", p: 0.75 },
	];
	habits.forEach((h, i) => {
		sql.push(
			`INSERT INTO habits (id, name, kind, goal_id, area, schedule, weekdays, per_week, target_count, unit, start_date, icon, sort_order) VALUES (${[
				h.id, h.name, h.kind, h.goal ?? null, h.area, h.schedule, h.weekdays ?? null, h.per_week ?? null, h.target ?? 1, h.unit ?? null, d(-60), h.icon, i,
			].map(q).join(", ")});`,
		);
		for (let o = -60; o < 0; o++) {
			if (h.schedule === "weekdays" && !(h.weekdays & (1 << dow(o)))) continue;
			const r = rnd();
			if (r < 0.03) sql.push(`INSERT INTO habit_logs (habit_id, date, status, count) VALUES (${q(h.id)}, ${q(d(o))}, 'skipped', 0);`);
			else if (r < h.p + 0.03) sql.push(`INSERT INTO habit_logs (habit_id, date, status, count) VALUES (${q(h.id)}, ${q(d(o))}, 'done', ${h.target ?? 1});`);
			else if (h.kind === "avoid" || h.schedule !== "per_week") sql.push(`INSERT INTO habit_logs (habit_id, date, status, count) VALUES (${q(h.id)}, ${q(d(o))}, 'missed', 0);`);
		}
	});
	// Today: a few already ticked.
	sql.push(
		"INSERT INTO habit_logs (habit_id, date, status, count) VALUES ('seed-habit-read', " + q(d(0)) + ", 'done', 1);",
		"INSERT INTO habit_logs (habit_id, date, status, count) VALUES ('seed-habit-water', " + q(d(0)) + ", 'done', 3);",
	);

	const tz = "Europe/Amsterdam";
	const ev = (id, title, start, end, extra = {}) =>
		`INSERT INTO events (id, title, start, end, timezone, all_day, rrule, location, area, habit_id, created_by) VALUES (${[
			id, title, start, end, tz, extra.allDay ? 1 : 0, extra.rrule ?? null, extra.location ?? null, extra.area ?? null, extra.habit ?? null, extra.by ?? "user",
		].map(q).join(", ")});`;
	// Timed events as UTC instants (Amsterdam is UTC+1 in winter; good enough for seed data).
	const at = (offset, hh, mm = 0) => `${d(offset)}T${String(hh - 1).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00.000Z`;
	const monday = -dow(0);
	sql.push(
		ev("seed-ev-standup", "Team standup", at(monday - 28, 9, 30), at(monday - 28, 9, 45), { rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR", area: "work" }),
		ev("seed-ev-gym", "Gym", at(monday - 28, 18), at(monday - 28, 19), { rrule: "FREQ=WEEKLY;BYDAY=MO,WE,FR", area: "fitness", habit: "seed-habit-gym" }),
		ev("seed-ev-longrun", "Long run", at(monday - 23, 9), at(monday - 23, 10, 30), { rrule: "FREQ=WEEKLY;BYDAY=SA", area: "fitness", habit: "seed-habit-run", location: "Vondelpark" }),
		ev("seed-ev-dentist", "Dentist", at(2, 14), at(2, 14, 45), { location: "Tandarts Centrum", area: "health" }),
		ev("seed-ev-dinner", "Dinner with Sam", at(1, 19, 30), at(1, 22), { location: "De Kas", area: "relationships", by: "ai" }),
		ev("seed-ev-review", "Quarterly review", at(9, 10), at(9, 11, 30), { area: "work" }),
		ev("seed-ev-trip", "Weekend in Ghent", d(monday + 12), d(monday + 15), { allDay: true, area: "relationships" }),
		ev("seed-ev-rent", "Pay rent", "2026-01-01", "2026-01-02", { allDay: true, rrule: "FREQ=MONTHLY;BYMONTHDAY=1", area: "finance" }),
	);
	sql.push(`INSERT INTO event_exceptions (event_id, occurrence_date, cancelled) VALUES ('seed-ev-standup', ${q(d(monday + 3))}, 1);`);
}

// Meals: profile, weigh-ins, targets, ingredients (seed values, not NEVO),
// recipes, last week's closed plan with meal logs, this week's confirmed plan
// with cook sessions, batches in the fridge and freezer, an Albert Heijn
// grocery list (half ticked) with products, the pantry, and a receipt.
{
	const todayStr = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(new Date());
	const d = (offset) => new Date(Date.parse(`${todayStr}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
	const dowToday = (new Date(`${todayStr}T00:00:00Z`).getUTCDay() + 6) % 7; // 0 = Monday
	const mon = -dowToday; // offset of this week's Monday
	const json = (v) => q(JSON.stringify(v));
	sql.push(
		"DELETE FROM receipts;",
		"DELETE FROM grocery_items;",
		"DELETE FROM grocery_lists;",
		"DELETE FROM pantry_items;",
		"DELETE FROM meal_logs;",
		"DELETE FROM cook_sessions;",
		"DELETE FROM meal_slots;",
		"DELETE FROM batches;",
		"DELETE FROM meal_plans;",
		"DELETE FROM recipe_ingredients;",
		"DELETE FROM recipes;",
		"DELETE FROM products;",
		"DELETE FROM ingredients;",
		"DELETE FROM nutrition_targets;",
		"DELETE FROM body_metrics;",
		"DELETE FROM meal_profile;",
		"DELETE FROM settings WHERE key = 'ah_refresh';",
		`INSERT INTO meal_profile (id, height_cm, birth_year, sex, activity, diet, allergies, dislikes, rules, grocery_budget_week) VALUES (1, 180, 1996, 'male', 'moderate', '[]', '[]', '["mushrooms"]', '{"office_lunch_days":[1,3],"cook_sessions_per_week":2,"grocery_store":"ah"}', 70);`,
		`INSERT INTO body_metrics (date, weight_kg, source) VALUES ${[-42, -35, -28, -21, -14, -7, 0].map((o, i) => `(${q(d(o))}, ${(84.6 - i * 0.35).toFixed(1)}, 'user')`).join(", ")};`,
		`INSERT INTO nutrition_targets (valid_from, day_type, kcal, protein_g, carbs_g, fat_g, fiber_g, reasoning, source) VALUES (${q(d(-42))}, 'default', 2300, 165, 250, 65, 32, 'Maintenance about 2800 kcal; lose 0.5 kg/week; protein 2 g/kg.', 'ai'), (${q(d(-42))}, 'training', 2550, 170, 300, 70, 32, 'Extra carbs on gym days.', 'ai');`,
	);

	// id, name, name_nl, food_group, processed, kcal, protein, carbs, fat, fiber, unit, grams_per_unit
	const ING = [
		["chicken", "Chicken breast raw", "Kipfilet rauw", "Meat", 0, 110, 23.1, 0, 1.6, 0, "g", null],
		["rice", "Rice white raw", "Rijst wit rauw", "Grains", 0, 352, 7.4, 77.8, 0.6, 1.4, "g", null],
		["broccoli", "Broccoli raw", "Broccoli rauw", "Vegetables", 0, 34, 2.8, 4, 0.4, 2.6, "g", null],
		["onion", "Onion raw", "Ui rauw", "Vegetables", 0, 32, 1.1, 6, 0.2, 1.8, "piece", 110],
		["oats", "Oat flakes", "Havervlokken", "Grains", 0, 371, 13, 59, 7, 9.5, "g", null],
		["yoghurt", "Greek yoghurt 0%", "Griekse yoghurt 0%", "Dairy", 0, 57, 10, 3.6, 0.2, 0, "g", null],
		["egg", "Egg chicken raw", "Ei kippen- rauw", "Eggs", 0, 143, 12.6, 0.3, 9.9, 0, "piece", 60],
		["sausage", "Smoked sausage", "Rookworst", "Meat", 1, 280, 13, 2, 24, 0, "g", null],
		["beef", "Minced beef lean raw", "Rundergehakt mager rauw", "Meat", 0, 170, 20.5, 0, 9.7, 0, "g", null],
		["beans", "Kidney beans canned drained", "Kidneybonen in blik uitgelekt", "Legumes", 0, 104, 7.4, 13.6, 0.5, 6.3, "g", null],
		["tomatoes", "Tomatoes chopped canned", "Tomatenblokjes in blik", "Vegetables", 0, 22, 1.2, 3.5, 0.2, 1.1, "g", null],
		["pepper", "Bell pepper red raw", "Paprika rood rauw", "Vegetables", 0, 31, 1, 5.3, 0.3, 1.9, "piece", 160],
		["salmon", "Salmon raw", "Zalm rauw", "Fish", 0, 196, 20.4, 0, 12.9, 0, "g", null],
		["potato", "Sweet potato raw", "Zoete aardappel rauw", "Potatoes", 0, 86, 1.6, 17.8, 0.1, 3, "g", null],
		["lentils", "Red lentils dry", "Linzen rood droog", "Legumes", 0, 335, 24, 50, 1.5, 11, "g", null],
		["carrot", "Carrot raw", "Wortel rauw", "Vegetables", 0, 37, 0.7, 6.8, 0.2, 2.9, "g", null],
		["spinach", "Spinach frozen", "Spinazie diepvries", "Vegetables", 0, 24, 2.6, 0.8, 0.4, 2.3, "g", null],
		["bread", "Wholemeal bread", "Volkorenbrood", "Bread", 0, 235, 10, 39, 3, 7, "piece", 35],
		["cottage", "Cottage cheese", "Huttenkase", "Dairy", 0, 98, 11.5, 3, 4.3, 0, "g", null],
		["banana", "Banana", "Banaan", "Fruit", 0, 91, 1.2, 20, 0.3, 1.9, "piece", 120],
		["oil", "Olive oil", "Olijfolie", "Oils", 0, 884, 0, 0, 100, 0, "ml", null],
	];
	const ingById = Object.fromEntries(ING.map((i) => [i[0], i]));
	for (const i of ING) {
		sql.push(
			`INSERT INTO ingredients (id, name, name_nl, source, food_group, processed, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, unit, grams_per_unit) VALUES (${[`seed-ing-${i[0]}`, i[1], i[2], "user", ...i.slice(3)].map(q).join(", ")});`,
		);
	}

	const RECIPES = [
		{ id: "chicken-rice", title: "Chicken, rice and broccoli bowls", servings: 4, prep: 15, cook: 25, types: ["lunch", "dinner"], tags: ["high-protein", "meal-prep"], freezer: 1, lunchbox: 1, fridge: 4, rating: 4, steps: ["Cook the rice.", "Fry the chicken with the onion.", "Steam the broccoli and divide over 4 boxes."], ing: { chicken: 700, rice: 300, broccoli: 500, onion: 220, oil: 15 } },
		{ id: "chili", title: "Chili con carne", servings: 6, prep: 15, cook: 40, types: ["dinner"], tags: ["batch", "freezer"], freezer: 1, lunchbox: 1, fridge: 4, rating: 5, steps: ["Brown the mince with onion and pepper.", "Add tomatoes and beans, simmer 30 minutes.", "Serve with rice; freeze the rest in portions."], ing: { beef: 750, onion: 220, pepper: 320, tomatoes: 800, beans: 500, rice: 360, oil: 15 } },
		{ id: "lentil-soup", title: "Red lentil and carrot soup", servings: 6, prep: 10, cook: 30, types: ["lunch", "dinner"], tags: ["vegetarian", "freezer"], freezer: 1, lunchbox: 1, fridge: 4, rating: 4, steps: ["Soften onion and carrot.", "Add lentils and 1.5 l stock, simmer 25 minutes.", "Blend and portion."], ing: { lentils: 400, carrot: 500, onion: 220, tomatoes: 400, oil: 15 } },
		{ id: "salmon", title: "Salmon with sweet potato and spinach", servings: 1, prep: 5, cook: 15, types: ["dinner"], tags: ["quick", "fish"], freezer: 0, lunchbox: 0, fridge: 1, rating: 5, steps: ["Roast thin sweet potato wedges 15 minutes.", "Bake the salmon alongside for 12.", "Wilt the spinach."], ing: { salmon: 150, potato: 250, spinach: 150, oil: 5 } },
		{ id: "oats", title: "Overnight oats with Greek yoghurt", servings: 1, prep: 5, cook: 0, types: ["breakfast"], tags: ["quick"], freezer: 0, lunchbox: 1, fridge: 2, rating: 4, steps: ["Mix oats, yoghurt and banana; leave in the fridge overnight."], ing: { oats: 60, yoghurt: 250, banana: 120 } },
		{ id: "eggs-toast", title: "Scrambled eggs on toast", servings: 1, prep: 5, cook: 5, types: ["breakfast"], tags: ["quick"], freezer: 0, lunchbox: 0, fridge: 1, rating: 3, steps: ["Scramble 3 eggs.", "Serve on 2 slices of toast."], ing: { egg: 180, bread: 70 } },
		{ id: "cottage-snack", title: "Cottage cheese with banana", servings: 1, prep: 2, cook: 0, types: ["snack"], tags: ["quick", "high-protein"], freezer: 0, lunchbox: 1, fridge: 1, rating: 3, steps: ["Slice the banana over the cottage cheese."], ing: { cottage: 200, banana: 120 } },
	];
	const perPortion = (r) => {
		const t = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0 };
		for (const [k, g] of Object.entries(r.ing)) {
			const i = ingById[k];
			t.kcal += (i[5] * g) / 100;
			t.protein_g += (i[6] * g) / 100;
			t.carbs_g += (i[7] * g) / 100;
			t.fat_g += (i[8] * g) / 100;
			t.fiber_g += (i[9] * g) / 100;
		}
		return Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round((v / r.servings) * 10) / 10]));
	};
	const recipe = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
	for (const r of RECIPES) {
		sql.push(
			`INSERT INTO recipes (id, title, servings, prep_minutes, cook_minutes, steps, tags, meal_types, freezer_friendly, lunchbox_friendly, fridge_days, source, rating) VALUES (${[
				`seed-recipe-${r.id}`, r.title, r.servings, r.prep, r.cook, JSON.stringify(r.steps.map((text) => ({ text }))), JSON.stringify(r.tags), JSON.stringify(r.types), r.freezer, r.lunchbox, r.fridge, "ai", r.rating,
			].map(q).join(", ")});`,
			`INSERT INTO recipe_ingredients (recipe_id, ingredient_id, grams, sort_order) VALUES ${Object.entries(r.ing).map(([k, g], i) => `('seed-recipe-${r.id}', 'seed-ing-${k}', ${g}, ${i})`).join(", ")};`,
		);
	}

	// Batches: last Sunday's cook session (chicken bowls, chili) and soup in the freezer.
	const batch = (id, r, cookedOff, portions, left, storage, plan) => {
		const m = perPortion(recipe[r]);
		const useBy = storage === "freezer" ? d(cookedOff + 90) : d(cookedOff + recipe[r].fridge);
		sql.push(
			`INSERT INTO batches (id, recipe_id, plan_id, title, cooked_on, portions, portions_left, kcal, protein_g, carbs_g, fat_g, fiber_g, storage, use_by) VALUES (${[
				`seed-batch-${id}`, `seed-recipe-${r}`, plan, recipe[r].title, d(cookedOff), portions, left, m.kcal, m.protein_g, m.carbs_g, m.fat_g, m.fiber_g, storage, useBy,
			].map(q).join(", ")});`,
		);
	};

	// Last week (closed) and this week (confirmed).
	const plans = [
		{ id: "seed-plan-last", week: mon - 7, status: "closed" },
		{ id: "seed-plan-this", week: mon, status: "confirmed" },
	];
	for (const p of plans) {
		sql.push(
			`INSERT INTO meal_plans (id, week_start, status, budget, created_by, confirmed_at, closed_at) VALUES (${[p.id, d(p.week), p.status, 70, "ai", `${d(p.week - 1)}T18:00:00.000Z`, p.status === "closed" ? `${d(p.week + 7)}T08:00:00.000Z` : null].map(q).join(", ")});`,
		);
	}
	batch("soup", "lentil-soup", mon - 12, 6, 3, "freezer", "seed-plan-last");
	batch("bowls", "chicken-rice", mon - 1, 4, Math.max(0, 4 - Math.min(dowToday, 4)), "fridge", "seed-plan-this");
	batch("chili", "chili", mon - 1, 6, 6 - Math.min(dowToday + 1, 3), "fridge", "seed-plan-this");

	// A week: breakfast oats (eggs at the weekend), lunch bowls Mon–Thu, chili for dinner Mon–Wed,
	// salmon Thu, out Fri, soup Sat, salmon Sun; a snack on gym days.
	const slotsFor = (plan, week, batches) => {
		const rows = [];
		for (let i = 0; i < 7; i++) {
			const date = d(week + i);
			rows.push({ date, slot: "breakfast", kind: "recipe", recipe: i < 5 ? "oats" : "eggs-toast" });
			if (i < 4) rows.push({ date, slot: "lunch", kind: batches ? "batch" : "recipe", recipe: "chicken-rice", batch: batches ? "seed-batch-bowls" : null, location: i === 1 || i === 3 ? "office" : "home" });
			else rows.push({ date, slot: "lunch", kind: "batch", recipe: "lentil-soup", batch: "seed-batch-soup" });
			if (i < 3) rows.push({ date, slot: "dinner", kind: batches ? "batch" : "recipe", recipe: "chili", batch: batches ? "seed-batch-chili" : null });
			else if (i === 4) rows.push({ date, slot: "dinner", kind: "out", note: "Dinner with friends", kcal: 900, location: "out" });
			else if (i === 5) rows.push({ date, slot: "dinner", kind: "batch", recipe: "lentil-soup", batch: "seed-batch-soup" });
			else rows.push({ date, slot: "dinner", kind: "recipe", recipe: "salmon" });
			if (i === 0 || i === 2 || i === 4) rows.push({ date, slot: "snack", kind: "recipe", recipe: "cottage-snack" });
		}
		return rows.map((r, k) => ({ ...r, id: `${plan}-slot-${k}`, plan }));
	};
	const allSlots = [...slotsFor("seed-plan-last", mon - 7, false), ...slotsFor("seed-plan-this", mon, true)];
	for (const s of allSlots) {
		sql.push(
			`INSERT INTO meal_slots (id, plan_id, date, slot, kind, recipe_id, batch_id, portions, location, kcal_est, note, sort_order) VALUES (${[
				s.id, s.plan, s.date, s.slot, s.kind, s.kind === "out" ? null : `seed-recipe-${s.recipe}`, s.batch ?? null, 1, s.location ?? "home", s.kcal ?? null, s.note ?? null, 0,
			].map(q).join(", ")});`,
		);
	}

	// Meal logs: everything planned before today (a skipped snack and an off-plan lunch for realism), plus today's breakfast.
	let logN = 0;
	for (const s of allSlots) {
		if (s.date > d(0) || (s.date === d(0) && s.slot !== "breakfast")) continue;
		logN++;
		if (s.slot === "snack" && logN % 4 === 0) {
			sql.push(`INSERT INTO meal_logs (id, date, slot, status, slot_id) VALUES (${[`seed-log-${logN}`, s.date, s.slot, "skipped", s.id].map(q).join(", ")});`);
			continue;
		}
		if (s.slot === "lunch" && logN % 9 === 0) {
			sql.push(`INSERT INTO meal_logs (id, date, slot, status, slot_id, description, kcal, protein_g, accuracy, source) VALUES (${[`seed-log-${logN}`, s.date, s.slot, "eaten", s.id, "Broodje kroket at the office canteen", 520, 18, "estimate", "ai"].map(q).join(", ")});`);
			continue;
		}
		const m = s.kind === "out" ? { kcal: s.kcal, protein_g: 45, carbs_g: 80, fat_g: 40, fiber_g: 6 } : perPortion(recipe[s.recipe]);
		sql.push(
			`INSERT INTO meal_logs (id, date, slot, status, slot_id, batch_id, recipe_id, description, kcal, protein_g, carbs_g, fat_g, fiber_g, accuracy) VALUES (${[
				`seed-log-${logN}`, s.date, s.slot, "eaten", s.id, s.batch ?? null, s.kind === "out" ? null : `seed-recipe-${s.recipe}`, s.kind === "out" ? s.note : null, m.kcal, m.protein_g, m.carbs_g, m.fat_g, m.fiber_g, s.kind === "out" ? "estimate" : "computed",
			].map(q).join(", ")});`,
		);
	}

	// Cook sessions: last Sunday (done) and this Saturday (planned: soup for the freezer).
	sql.push(
		`INSERT INTO cook_sessions (id, plan_id, date, start_time, minutes, items, status) VALUES (${[
			"seed-cook-sun", "seed-plan-this", d(mon - 1), "16:00", 90, JSON.stringify([
				{ recipe_id: "seed-recipe-chicken-rice", title: recipe["chicken-rice"].title, portions: 4, freeze: 0, minutes: 40, start_offset: 0 },
				{ recipe_id: "seed-recipe-chili", title: recipe.chili.title, portions: 6, freeze: 3, minutes: 55, start_offset: 20 },
			]), "done",
		].map(q).join(", ")});`,
		`INSERT INTO cook_sessions (id, plan_id, date, start_time, minutes, items, status) VALUES (${[
			"seed-cook-sat", "seed-plan-this", d(mon + 5), "15:00", 45, JSON.stringify([{ recipe_id: "seed-recipe-lentil-soup", title: recipe["lentil-soup"].title, portions: 6, freeze: 4, minutes: 40, start_offset: 0 }]), d(mon + 5) < d(0) ? "done" : "planned",
		].map(q).join(", ")});`,
	);

	// Albert Heijn products (seen this week) for the list.
	const seen = `${d(-1)}T10:00:00.000Z`;
	const PRODUCTS = [
		["chicken", "1525", "AH Kipfilet", "500 g", 500, null, 6.49, "€ 12.98/kg", "25% korting", "Vlees, kip, vis"],
		["rice", "2011", "AH Basmati rijst", "1 kg", 1000, null, 2.79, "€ 2.79/kg", null, "Pasta, rijst, wereldkeuken"],
		["broccoli", "3301", "AH Broccoli", "500 g", 500, null, 1.69, "€ 3.38/kg", null, "Groente, aardappelen"],
		["onion", "3320", "AH Uien", "1 kg", 1000, null, 1.19, "€ 1.19/kg", null, "Groente, aardappelen"],
		["oats", "4410", "AH Havermout", "500 g", 500, null, 1.39, "€ 2.78/kg", null, "Ontbijtgranen, beleg"],
		["yoghurt", "5120", "AH Griekse yoghurt 0%", "1 kg", 1000, null, 3.49, "€ 3.49/kg", "2e halve prijs", "Zuivel, eieren"],
		["egg", "5201", "AH Scharreleieren", "10 stuks", null, 10, 3.29, "€ 0.33/st", null, "Zuivel, eieren"],
		["beef", "1610", "AH Rundergehakt mager", "500 g", 500, null, 5.99, "€ 11.98/kg", null, "Vlees, kip, vis"],
		["beans", "6022", "AH Kidneybonen", "400 g", 400, null, 0.89, "€ 2.23/kg", null, "Soepen, conserven"],
		["tomatoes", "6030", "AH Tomatenblokjes", "400 g", 400, null, 0.79, "€ 1.98/kg", null, "Soepen, conserven"],
		["pepper", "3350", "AH Paprika rood", "per stuk", null, 1, 0.89, "€ 0.89/st", null, "Groente, aardappelen"],
		["salmon", "1720", "AH Zalmfilet", "250 g", 250, null, 5.49, "€ 21.96/kg", "Bonus", "Vlees, kip, vis"],
		["potato", "3380", "AH Zoete aardappel", "1 kg", 1000, null, 2.99, "€ 2.99/kg", null, "Groente, aardappelen"],
		["spinach", "7010", "AH Spinazie diepvries", "450 g", 450, null, 1.49, "€ 3.31/kg", null, "Diepvries"],
		["banana", "3400", "AH Bananen", "5 stuks", null, 5, 1.79, "€ 0.36/st", null, "Fruit"],
		["cottage", "5150", "AH Huttenkase", "200 g", 200, null, 1.29, "€ 6.45/kg", null, "Zuivel, eieren"],
	];
	for (const p of PRODUCTS) {
		sql.push(
			`INSERT INTO products (id, store, supermarket, external_id, name, brand, category, pack_text, pack_grams, pack_pieces, price, unit_price_text, bonus_text, bonus_start, bonus_end, ingredient_id, url, last_seen_at) VALUES (${[
				`seed-prod-${p[0]}`, "ah", "ah", p[1], p[2], "AH", p[9], p[3], p[4], p[5], p[6], p[7], p[8], p[8] ? d(mon) : null, p[8] ? d(mon + 6) : null, `seed-ing-${p[0]}`, `https://www.ah.nl/producten/product/wi${p[1]}`, seen,
			].map(q).join(", ")});`,
		);
	}
	sql.push(`INSERT INTO settings (key, value) VALUES ('ah_refresh', ${json({ at: seen, supermarket: "ah", ingredients: 16, searched: [], errors: [] })}) ON CONFLICT (key) DO UPDATE SET value = excluded.value;`);

	// This week's list (made Sunday; bought Sunday, so ticked except two forgotten items).
	const LIST = [
		["chicken", "Kipfilet rauw", 700, 2, 12.98, 1],
		["rice", "Rijst wit rauw", 660, 1, 2.79, 1],
		["broccoli", "Broccoli rauw", 500, 1, 1.69, 1],
		["onion", "Ui rauw", 440, 1, 1.19, 1],
		["beef", "Rundergehakt mager rauw", 750, 2, 11.98, 1],
		["beans", "Kidneybonen in blik uitgelekt", 500, 2, 1.78, 1],
		["tomatoes", "Tomatenblokjes in blik", 800, 2, 1.58, 1],
		["pepper", "Paprika rood rauw", 320, 2, 1.78, 1],
		["salmon", "Zalm rauw", 300, 2, 10.98, 0],
		["potato", "Zoete aardappel rauw", 500, 1, 2.99, 1],
		["spinach", "Spinazie diepvries", 300, 1, 1.49, 0],
		["yoghurt", "Griekse yoghurt 0%", 1250, 2, 6.98, 1],
		["banana", "Banaan", null, 2, 3.58, 1],
		["egg", "Ei kippen- rauw", null, 1, 3.29, 1],
		["cottage", "Huttenkase", 600, 3, 3.87, 1],
	];
	const total = Math.round(LIST.reduce((t, l) => t + l[4], 0) * 100) / 100;
	sql.push(`INSERT INTO grocery_lists (id, plan_id, store, supermarket, status, budget, estimated_total) VALUES ('seed-list-this', 'seed-plan-this', 'ah', 'ah', 'open', 70, ${total});`);
	LIST.forEach((l, i) => {
		const p = PRODUCTS.find((x) => x[0] === l[0]);
		sql.push(
			`INSERT INTO grocery_items (id, list_id, ingredient_id, product_id, name, grams_needed, packs, section, est_price, checked, note, sort_order) VALUES (${[
				`seed-item-${i}`, "seed-list-this", `seed-ing-${l[0]}`, `seed-prod-${l[0]}`, l[1], l[2], l[3], p[9], l[4], l[5], `AH: ${p[2]} (${p[3]})${p[8] ? ` · Bonus: ${p[8]}` : ""}`, i,
			].map(q).join(", ")});`,
		);
	});

	// Pantry: staples, the rest of Sunday's shop, and something about to go off.
	const PANTRY = [
		["rice", "Rijst wit rauw", 640, "g", "pantry", null, "list"],
		["oats", "Havervlokken", 320, "g", "pantry", null, "user"],
		["oil", "Olijfolie", 450, "ml", "pantry", null, "user"],
		["lentils", "Linzen rood droog", 500, "g", "pantry", null, "user"],
		["tomatoes", "Tomatenblokjes in blik", 400, "g", "pantry", null, "list"],
		["yoghurt", "Griekse yoghurt 0%", 750, "g", "fridge", d(5), "receipt"],
		["egg", "Ei kippen- rauw", 7, "piece", "fridge", d(12), "receipt"],
		["potato", "Zoete aardappel rauw", 500, "g", "pantry", d(10), "receipt"],
		["cottage", "Huttenkase", 200, "g", "fridge", d(1), "receipt"],
		["carrot", "Wortel rauw", 300, "g", "fridge", d(2), "user"],
		["bread", "Volkorenbrood", 8, "piece", "freezer", d(40), "user"],
	];
	PANTRY.forEach((p, i) => {
		sql.push(
			`INSERT INTO pantry_items (id, ingredient_id, product_id, name, quantity, unit, location, use_by, source) VALUES (${[
				`seed-pantry-${i}`, `seed-ing-${p[0]}`, PRODUCTS.some((x) => x[0] === p[0]) ? `seed-prod-${p[0]}` : null, p[1], p[2], p[3], p[4], p[5], p[6],
			].map(q).join(", ")});`,
		);
	});

	// Sunday's receipt, linked to the list.
	const lines = LIST.filter((l) => l[5]).map((l) => {
		const p = PRODUCTS.find((x) => x[0] === l[0]);
		return { name: p[2], quantity: l[3], price: l[4], product_id: `seed-prod-${l[0]}`, ingredient_id: `seed-ing-${l[0]}` };
	});
	sql.push(
		`INSERT INTO receipts (id, store, purchased_at, total, lines, grocery_list_id) VALUES ('seed-receipt-sun', 'ah', ${q(d(mon - 1))}, ${Math.round(lines.reduce((t, l) => t + l.price, 0) * 100) / 100}, ${json(lines)}, 'seed-list-this');`,
	);
}

const dir = mkdtempSync(join(tmpdir(), "seed-"));
const file = join(dir, "seed.sql");
writeFileSync(file, sql.join("\n"));
execFileSync("npx", ["wrangler", "d1", "execute", "personal-finance-db", "--local", ...persist, "--file", file], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Seeded ${statements.length} statements and ${txs.length} transactions (synthetic) into the local database.`);
