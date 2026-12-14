// Supermarket products in D1: only what the meal plans need, at the store the
// user picked (rules.grocery_store, Albert Heijn by default). Each ingredient
// is looked up there when it has no product seen in the last week (weekly,
// and when a grocery list is built), then products are matched to list lines
// with a pack count.
import { addDays, weekdayIndex } from "../life/dates";
import { localToday, newId } from "../life/store";
import type { Supermarket } from "@life-optimizer/shared/meals";
import { fetchOff, searchStore, type ApifyConfig, type ProductDraft } from "./ah";
import { getProfile } from "./store";

export interface Product extends ProductDraft {
	id: string;
	ingredient_id: string | null;
	kcal_100g: number | null;
	protein_100g: number | null;
	carbs_100g: number | null;
	fat_100g: number | null;
	fiber_100g: number | null;
	nutrition_source: "off" | "user" | null;
	last_seen_at: string | null;
}

const now = () => new Date().toISOString();
const COLS = ["supermarket", "external_id", "barcode", "name", "brand", "category", "subcategory", "pack_text", "pack_grams", "pack_pieces", "price", "unit_price_text", "bonus_text", "bonus_start", "bonus_end", "nutriscore", "url", "image_url"] as const;

/** Insert or refresh products by store id. Links to ingredients and macros are kept. */
export async function upsertProducts(db: D1Database, items: ProductDraft[]): Promise<number> {
	const seen = now();
	const stmts = items.map((p) =>
		db
			.prepare(
				`INSERT INTO products (id, store, ${COLS.join(", ")}, last_seen_at) VALUES (?, 'ah', ${COLS.map(() => "?").join(", ")}, ?)
				 ON CONFLICT (store, external_id) DO UPDATE SET ${COLS.filter((c) => c !== "external_id" && c !== "barcode" && c !== "supermarket")
						.map((c) => `${c} = excluded.${c}`)
						.join(", ")}, barcode = coalesce(excluded.barcode, products.barcode), last_seen_at = excluded.last_seen_at, updated_at = excluded.last_seen_at`,
			)
			.bind(newId(), ...COLS.map((c) => p[c]), seen),
	);
	for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
	return items.length;
}

// --- Search and matching ----------------------------------------------------

/** Lowercase, no accents, split on anything that isn't a letter or digit. */
export const tokens = (s: string) =>
	s
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((t) => t.length > 1 && !STOP.has(t));
const STOP = new Set(["ah", "de", "het", "een", "en", "met", "van", "the", "and", "of", "with", "raw", "rauw", "fresh", "vers", "verse", "biologisch", "excellent", "basic", "terra", "rauw", "gekookt", "ongekookt", "onbereid", "gemiddeld", "bereid", "raw", "cooked", "uncooked", "average"]);

const FRESH_CATEGORY = /groente|aardappel|fruit|vlees|vis|kip|zuivel|eieren|kaas|brood/i;
const PROCESSED_CATEGORY = /maaltijd|kant-en-klaar|diepvries|soep|snack|chips|koek|snoep|conserven|saus|frisdrank|pizza/i;
const PROCESSED_NAME = /\b(gepaneerd|krokant|kant-en-klaar|maaltijd|saus|nuggets|schnitzel|burger|gemarineerd|kruidenmix|chips|pizza)\b/i;

export interface MatchIngredient {
	id: string;
	name: string;
	name_nl: string | null;
}

/**
 * How well a product name fits an ingredient, 0–1. Ingredient names lead with
 * the food ("Kipfilet rauw", "Ei kippen- rauw"), so the first word must be in
 * the product name; the other words add to the score.
 */
export function nameScore(ing: MatchIngredient, productName: string): number {
	const words = tokens(productName);
	const p = words.join(" ");
	// Long words match inside compounds ("kip" in "kipfilet"); short ones only at a word start ("ei" in "eieren", not "romeinse").
	const has = (w: string) => (w.length <= 3 ? words.some((x) => x.startsWith(w)) : p.includes(w));
	const fit = (name: string | null) => {
		const [head, ...rest] = name ? tokens(name) : [];
		if (!head) return 0;
		const found = rest.filter(has).length;
		if (!has(head)) return rest.length ? (0.3 * found) / rest.length : 0;
		return 0.7 + 0.3 * (rest.length ? found / rest.length : 1);
	};
	return Math.max(fit(ing.name_nl), fit(ing.name) * 0.9);
}

/** Search words for an ingredient: its Dutch name without preparation words. */
export const searchQuery = (ing: MatchIngredient) => tokens(ing.name_nl ?? ing.name).join(" ");

/** Packs to buy: up to 5% short of the need is fine (a 500 g pack for 520 g). */
export function packsFor(p: Pick<Product, "pack_grams" | "pack_pieces">, need: { grams: number | null; pieces: number | null }): number | null {
	if (need.pieces && p.pack_pieces && !p.pack_grams) return Math.max(1, Math.ceil(need.pieces / p.pack_pieces));
	if (need.grams && p.pack_grams) return Math.max(1, Math.ceil((need.grams * 0.95) / p.pack_grams));
	if (need.pieces && p.pack_pieces) return Math.max(1, Math.ceil(need.pieces / p.pack_pieces));
	return null;
}

export interface Choice {
	product: Product;
	packs: number | null;
	score: number;
}

/**
 * The product for one list line. A product linked to the ingredient wins;
 * otherwise the best name match, preferring fresh categories (when the user
 * prefers fresh), the least waste, and then the lower price.
 */
export function chooseProduct(
	ing: MatchIngredient,
	need: { grams: number | null; pieces: number | null },
	products: Product[],
	opts: { preferFresh: boolean; today?: string },
): Choice | null {
	const linked = products.filter((p) => p.ingredient_id === ing.id);
	const pool = linked.length ? linked : products.filter((p) => !p.ingredient_id || p.ingredient_id === ing.id);
	let best: (Choice & { rank: number }) | null = null;
	for (const p of pool) {
		const s = linked.length ? 1 : nameScore(ing, p.name);
		if (s < 0.6) continue;
		const packs = packsFor(p, need);
		let rank = s;
		if (opts.preferFresh) {
			if (p.category && FRESH_CATEGORY.test(p.category)) rank += 0.2;
			if ((p.category && PROCESSED_CATEGORY.test(p.category)) || PROCESSED_NAME.test(p.name)) rank -= 0.4;
		}
		// Shorter names are usually the plain product ("AH Kipfilet" over "AH Kipfilet met kruiden").
		rank -= Math.max(0, tokens(p.name).length - 2) * 0.03;
		if (packs != null && need.grams && p.pack_grams) rank -= Math.min(0.2, ((packs * p.pack_grams - need.grams) / need.grams) * 0.1);
		if (packs == null) rank -= 0.1;
		if (p.price != null && packs != null) rank -= Math.min(0.1, (p.price * packs) / 200);
		if (!best || rank > best.rank) best = { product: p, packs, score: s, rank };
	}
	return best && { product: best.product, packs: best.packs, score: best.score };
}

/** Products of one supermarket. */
export const storeProducts = async (db: D1Database, supermarket: Supermarket) =>
	(await db.prepare("SELECT * FROM products WHERE supermarket = ?").bind(supermarket).all<Product>()).results;

/** Catalogue search for the chat and the Groceries tab (local, no Apify call). */
export async function searchProducts(db: D1Database, query: string, limit = 10, supermarket?: Supermarket): Promise<Product[]> {
	const words = tokens(query);
	if (!words.length) return [];
	const { results } = await db
		.prepare(
			`SELECT * FROM products WHERE ${words.map(() => "lower(name) LIKE ?").join(" AND ")}${supermarket ? " AND supermarket = ?" : ""} ORDER BY (bonus_text IS NOT NULL) DESC, length(name) LIMIT ?`,
		)
		.bind(...words.map((w) => `%${w}%`), ...(supermarket ? [supermarket] : []), limit)
		.all<Product>();
	return results;
}

export const getProduct = (db: D1Database, id: string) => db.prepare("SELECT * FROM products WHERE id = ?").bind(id).first<Product>();

/** Search a supermarket live (Apify), store the results, and add Open Food Facts macros where there's a barcode. */
export async function searchLive(db: D1Database, cfg: ApifyConfig, query: string, max = 10, supermarket: Supermarket = "ah"): Promise<Product[]> {
	const found = await searchStore(cfg, query, max, supermarket);
	await upsertProducts(db, found);
	await addOffMacros(db, found.flatMap((p) => (p.barcode ? [p.external_id] : [])));
	if (!found.length) return [];
	const { results } = await db
		.prepare(`SELECT * FROM products WHERE store = 'ah' AND supermarket = ? AND external_id IN (${found.map(() => "?").join(",")})`)
		.bind(supermarket, ...found.map((p) => p.external_id))
		.all<Product>();
	return results;
}

/** Fill per-100 g macros from Open Food Facts for products that have a barcode and no macros yet. */
export async function addOffMacros(db: D1Database, externalIds: string[]): Promise<number> {
	if (!externalIds.length) return 0;
	const { results } = await db
		.prepare(`SELECT id, barcode FROM products WHERE kcal_100g IS NULL AND barcode IS NOT NULL AND external_id IN (${externalIds.map(() => "?").join(",")})`)
		.bind(...externalIds)
		.all<{ id: string; barcode: string }>();
	let n = 0;
	for (const r of results.slice(0, 10)) {
		const m = await fetchOff(r.barcode).catch(() => null);
		if (!m) continue;
		await db
			.prepare("UPDATE products SET kcal_100g = ?, protein_100g = ?, carbs_100g = ?, fat_100g = ?, fiber_100g = ?, nutrition_source = 'off', updated_at = ? WHERE id = ?")
			.bind(m.kcal_100g, m.protein_100g, m.carbs_100g, m.fat_100g, m.fiber_100g, now(), r.id)
			.run();
		n++;
	}
	return n;
}

/** Point an ingredient at a product (one product per ingredient in each supermarket). */
export async function linkProduct(db: D1Database, ingredientId: string, productId: string): Promise<void> {
	await db.batch([
		db
			.prepare("UPDATE products SET ingredient_id = NULL, updated_at = ? WHERE ingredient_id = ? AND id != ? AND supermarket = (SELECT supermarket FROM products WHERE id = ?)")
			.bind(now(), ingredientId, productId, productId),
		db.prepare("UPDATE products SET ingredient_id = ?, updated_at = ? WHERE id = ?").bind(ingredientId, now(), productId),
	]);
}

// --- Targeted refresh ---------------------------------------------------------

const DAY = 86_400_000;
/** Products older than this are looked up again (prices and bonus offers change weekly). */
export const STALE_DAYS = 6;

export interface RefreshState {
	at: string;
	supermarket: Supermarket;
	ingredients: number;
	searched: string[];
	errors: string[];
}
const KEY = "ah_refresh";

export async function refreshState(db: D1Database): Promise<RefreshState | null> {
	const r = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(KEY).first<{ value: string }>();
	try {
		return r ? (JSON.parse(r.value) as RefreshState) : null;
	} catch {
		return null;
	}
}

/**
 * Look up at the supermarket only the ingredients that have no product there
 * seen in the last STALE_DAYS (or none at all). A few searches run at once;
 * at most `max`.
 */
export async function refreshIngredients(
	db: D1Database,
	cfg: ApifyConfig,
	ingredientIds: string[],
	opts: { max?: number; at?: Date; supermarket?: Supermarket } = {},
): Promise<RefreshState> {
	const at = opts.at ?? new Date();
	const supermarket = opts.supermarket ?? "ah";
	const ids = [...new Set(ingredientIds)];
	const ings = ids.length
		? (await db.prepare(`SELECT id, name, name_nl FROM ingredients WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all<MatchIngredient>()).results
		: [];
	const cutoff = new Date(at.getTime() - STALE_DAYS * DAY).toISOString();
	const fresh = (await db.prepare("SELECT * FROM products WHERE supermarket = ? AND last_seen_at >= ?").bind(supermarket, cutoff).all<Product>()).results;
	const stale = ings.filter((i) => !chooseProduct(i, { grams: 100, pieces: null }, fresh, { preferFresh: false }) && !fresh.some((p) => p.ingredient_id === i.id));
	const todo = stale.slice(0, opts.max ?? 25);
	const errors: string[] = [];
	for (let k = 0; k < todo.length; k += 4) {
		await Promise.all(
			todo.slice(k, k + 4).map((i) =>
				searchLive(db, cfg, searchQuery(i), 8, supermarket).catch((e: Error) => {
					errors.push(`${i.name}: ${e.message.slice(0, 120)}`);
				}),
			),
		);
	}
	const state: RefreshState = { at: at.toISOString(), supermarket, ingredients: ings.length, searched: todo.map((i) => i.name), errors };
	await db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(KEY, JSON.stringify(state)).run();
	return state;
}

/** Ingredients of the planned recipes from `from` to the end of next week. */
export async function plannedIngredients(db: D1Database, from: string): Promise<string[]> {
	const { results } = await db
		.prepare(
			`SELECT DISTINCT ri.ingredient_id FROM meal_slots s JOIN recipe_ingredients ri ON ri.recipe_id = s.recipe_id
			 WHERE s.kind = 'recipe' AND s.date BETWEEN ? AND ? AND ri.optional = 0`,
		)
		.bind(from, addDays(from, 13))
		.all<{ ingredient_id: string }>();
	return results.map((r) => r.ingredient_id);
}

/**
 * Cron tick: once a week, on Saturday (local), refresh the products for the
 * planned meals, so bonus offers and prices are current for Sunday's list.
 */
export async function weeklyRefresh(db: D1Database, cfg: ApifyConfig | undefined, at = new Date()): Promise<RefreshState | null> {
	if (!cfg) return null;
	const today = await localToday(db);
	const last = await refreshState(db);
	const supermarket = (await getProfile(db)).rules.grocery_store;
	if (weekdayIndex(today) !== 5 || (last && last.supermarket === supermarket && at.getTime() - Date.parse(last.at) < STALE_DAYS * DAY)) return null;
	return refreshIngredients(db, cfg, await plannedIngredients(db, today), { at, supermarket });
}
