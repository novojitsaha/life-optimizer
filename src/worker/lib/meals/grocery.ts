// Albert Heijn products for grocery list lines: which product, how many packs,
// an estimated price and the AH aisle. With an Apify token, the list's
// ingredients without a product seen in the last week are looked up first.
import type { ApifyConfig } from "./ah";
import type { Decorate, ListItemDraft } from "./plans";
import { chooseProduct, refreshIngredients, type MatchIngredient, type Product } from "./products";
import { getProfile, selectRows } from "./store";

const LIVE_SEARCH_MAX = 25;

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
			// Look up on AH only this list's ingredients with no product from the last week.
			const r = await refreshIngredients(db, cfg, [...ings.keys()], { max: LIVE_SEARCH_MAX });
			if (r.searched.length) products = (await db.prepare("SELECT * FROM products").all<Product>()).results;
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
