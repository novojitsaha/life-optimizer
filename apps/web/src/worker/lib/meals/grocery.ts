// Supermarket products for grocery list lines: which product, how many packs,
// an estimated price and the aisle, at the store in rules.grocery_store. With
// an Apify token, the list's ingredients without a product there seen in the
// last week are looked up first.
import { SUPERMARKETS } from "@life-optimizer/shared/meals";
import type { ApifyConfig } from "./ah";
import type { Decorate, ListItemDraft } from "./plans";
import { chooseProduct, refreshIngredients, storeProducts, type MatchIngredient } from "./products";
import { getProfile, selectRows } from "./store";

const LIVE_SEARCH_MAX = 25;

export async function groceryDecorator(db: D1Database, cfg?: ApifyConfig): Promise<Decorate | undefined> {
	const { prefer_fresh: preferFresh, grocery_store: supermarket } = (await getProfile(db)).rules;
	const { n } = (await db.prepare("SELECT count(*) AS n FROM products WHERE supermarket = ?").bind(supermarket).first<{ n: number }>()) ?? { n: 0 };
	if (!n && !cfg) return undefined;
	const short = supermarket === "ah" ? "AH" : SUPERMARKETS[supermarket];
	return async (items) => {
		const ids = [...new Set(items.flatMap((i) => (i.ingredient_id ? [i.ingredient_id] : [])))];
		const ings = new Map(((await selectRows(db, "ingredients", "id", ids)) as unknown as MatchIngredient[]).map((i) => [i.id, i]));
		let products = await storeProducts(db, supermarket);
		const pick = (i: ListItemDraft) => {
			const ing = i.ingredient_id ? ings.get(i.ingredient_id) : undefined;
			const need = { grams: i.packs ? null : i.grams_needed, pieces: i.packs };
			return ing ? chooseProduct(ing, need, products, { preferFresh }) : null;
		};
		if (cfg) {
			// Look up only this list's ingredients with no product there from the last week.
			const r = await refreshIngredients(db, cfg, [...ings.keys()], { max: LIVE_SEARCH_MAX, supermarket });
			if (r.searched.length) products = await storeProducts(db, supermarket);
		}
		return items.map((i) => {
			const c = pick(i);
			if (!c) return i;
			const p = c.product;
			const bits = [`${short}: ${p.name}${p.pack_text ? ` (${p.pack_text})` : ""}`, p.bonus_text ? `Bonus: ${p.bonus_text}` : null, i.note];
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
