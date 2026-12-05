// Albert Heijn products for grocery list lines: which product, how many packs,
// an estimated price and the AH aisle. Works from the stored catalogue; with an
// Apify token, lines the catalogue can't match are searched live first.
import type { ApifyConfig } from "./ah";
import type { Decorate, ListItemDraft } from "./plans";
import { chooseProduct, searchLive, searchQuery, type MatchIngredient, type Product } from "./products";
import { getProfile, selectRows } from "./store";

const LIVE_SEARCH_MAX = 6;

export async function groceryDecorator(db: D1Database, cfg?: ApifyConfig): Promise<Decorate | undefined> {
	const { n } = (await db.prepare("SELECT count(*) AS n FROM products").first<{ n: number }>()) ?? { n: 0 };
	if (!n && !cfg) return undefined;
	const preferFresh = (await getProfile(db)).rules.prefer_fresh;
	return async (items) => {
		const ids = [...new Set(items.flatMap((i) => (i.ingredient_id ? [i.ingredient_id] : [])))];
		const ings = new Map(((await selectRows(db, "ingredients", "id", ids)) as unknown as MatchIngredient[]).map((i) => [i.id, i]));
		let products = (await db.prepare("SELECT * FROM products").all<Product>()).results;
		const pick = (i: ListItemDraft) => {
			const ing = i.ingredient_id ? ings.get(i.ingredient_id) : undefined;
			const need = { grams: i.packs ? null : i.grams_needed, pieces: i.packs };
			return ing ? chooseProduct(ing, need, products, { preferFresh }) : null;
		};
		if (cfg) {
			const missing = items.filter((i) => i.ingredient_id && ings.has(i.ingredient_id) && !pick(i)).slice(0, LIVE_SEARCH_MAX);
			if (missing.length) {
				await Promise.all(
					missing.map((i) => {
						const ing = ings.get(i.ingredient_id!)!;
						return searchLive(db, cfg, searchQuery(ing), 8).catch((e) => console.error("AH search", ing.name, e));
					}),
				);
				products = (await db.prepare("SELECT * FROM products").all<Product>()).results;
			}
		}
		return items.map((i) => {
			const c = pick(i);
			if (!c) return i;
			const p = c.product;
			const bits = [`AH: ${p.name}${p.pack_text ? ` (${p.pack_text})` : ""}`, p.bonus_text ? `Bonus: ${p.bonus_text}` : null, i.note];
			return {
				...i,
				product_id: p.id,
				packs: c.packs ?? i.packs,
				est_price: p.price != null && c.packs != null ? Math.round(p.price * c.packs * 100) / 100 : null,
				section: p.category ?? i.section,
				note: bits.filter(Boolean).join(" · "),
			};
		});
	};
}
