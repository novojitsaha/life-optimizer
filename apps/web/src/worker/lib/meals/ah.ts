// Supermarket products through an Apify search actor (only the ingredients
// the plans need), plus Open Food Facts macros for packaged products that come
// with a barcode. Pure parsing lives here; the D1 side is in products.ts.
//
// The default actor searches 11 Dutch supermarkets; we ask it for the one the
// user picked (rules.grocery_store). The older AH-only actor
// (studio-amba~albert-heijn-scraper) still works via APIFY_AH_ACTOR, for AH
// only, and is the one that returns barcodes.
import { SUPERMARKETS, type Supermarket } from "@life-optimizer/shared/meals";

export interface ApifyConfig {
	token: string;
	/** Search by query. */
	searchActor: string;
}

export const DEFAULT_SEARCH_ACTOR = "harvestedge~dutch-supermarkets-all-11";
export const isMultiStore = (actor: string) => actor.startsWith("harvestedge~");

export function apifyConfig(env: { APIFY_TOKEN?: string; APIFY_AH_ACTOR?: string }): ApifyConfig | undefined {
	if (!env.APIFY_TOKEN) return undefined;
	return { token: env.APIFY_TOKEN, searchActor: (env.APIFY_AH_ACTOR || DEFAULT_SEARCH_ACTOR).replace("/", "~") };
}

/** A product row as stored in `products` (without ids and timestamps). */
export interface ProductDraft {
	supermarket: Supermarket;
	/** The actor's id; prefixed with the supermarket for anything but AH. */
	external_id: string;
	barcode: string | null;
	name: string;
	brand: string | null;
	category: string | null;
	subcategory: string | null;
	pack_text: string | null;
	pack_grams: number | null;
	pack_pieces: number | null;
	price: number | null;
	unit_price_text: string | null;
	bonus_text: string | null;
	bonus_start: string | null;
	bonus_end: string | null;
	nutriscore: string | null;
	url: string | null;
	image_url: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);
const num = (v: unknown): number | null => {
	if (typeof v === "number" && Number.isFinite(v)) return v;
	if (typeof v === "string") {
		const n = Number(v.replace(/[€\s]/g, "").replace(",", "."));
		return Number.isFinite(n) && v.trim() !== "" ? n : null;
	}
	return null;
};
const pick = (o: Record<string, unknown>, ...keys: string[]) => {
	for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
	return undefined;
};

/**
 * Pack size as grams (or ml, treated as grams) and pieces.
 * "500 g", "1,5 kg", "4 x 125 g", "ca. 450 g", "per stuk", "6 stuks", "1 l".
 */
export function parsePack(text: string | null | undefined): { grams: number | null; pieces: number | null } {
	if (!text) return { grams: null, pieces: null };
	const t = text.toLowerCase().replace(/ca\.?\s*/g, "").replace(",", ".");
	const multi = t.match(/(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(kg|g|gram|l|liter|ml|cl)\b/);
	const unit = (n: number, u: string) => n * ({ kg: 1000, g: 1, gram: 1, l: 1000, liter: 1000, ml: 1, cl: 10 }[u] ?? 1);
	if (multi) return { grams: Math.round(Number(multi[1]) * unit(Number(multi[2]), multi[3])), pieces: Number(multi[1]) };
	const single = t.match(/(\d+(?:\.\d+)?)\s*(kg|g|gram|l|liter|ml|cl)\b/);
	if (single) return { grams: Math.round(unit(Number(single[1]), single[2])), pieces: null };
	const pcs = t.match(/(\d+)\s*(stuks?|st\b|eieren|stuk)/);
	if (pcs) return { grams: null, pieces: Number(pcs[1]) };
	if (/per stuk|^stuk$|per bos|per krop/.test(t)) return { grams: null, pieces: 1 };
	return { grams: null, pieces: null };
}

/**
 * Pack size text. The multi-store actor gives `unit_size` (a number or text)
 * with `unit` as kg, l or st; the AH actors give text like "500 g".
 */
function packTextOf(raw: Record<string, unknown>): string | null {
	const size = raw.unit_size;
	const unit = str(raw.unit);
	if (size != null && size !== "") {
		const n = num(size);
		if (n != null && unit) return unit === "st" ? `${n} stuks` : `${n} ${unit}`;
		return str(size);
	}
	return str(pick(raw, "salesUnitSize", "unit", "unitSize", "size"));
}

/** One actor item (either actor's field names) → a product draft. Null when unusable. */
export function normaliseProduct(raw: Record<string, unknown>): ProductDraft | null {
	const name = str(pick(raw, "title", "name", "productName"));
	const id = str(pick(raw, "webshopId", "sku", "id", "productId", "hqId", "ean"));
	if (!name || !id) return null;
	const code = str(raw.supermarket)?.toLowerCase() ?? "ah";
	if (!(code in SUPERMARKETS)) return null;
	const supermarket = code as Supermarket;
	const ext = supermarket === "ah" || id.startsWith(`${supermarket}:`) ? id : `${supermarket}:${id}`;
	const url = str(pick(raw, "url", "link"));
	const images = raw.images;
	const image =
		str(pick(raw, "imageUrl", "image")) ??
		(Array.isArray(images) && images.length ? str((images as Record<string, unknown>[]).reduce((a, b) => (num(b.width) ?? 0) > (num(a.width) ?? 0) ? b : a).url) : null);
	const packText = packTextOf(raw);
	const pack = parsePack(packText);
	const wasPrice = num(raw.discount);
	const isBonus = raw.isBonus === true || raw.isBonusPrice === true || pick(raw, "promotionPrice", "bonusMechanism") != null || wasPrice != null;
	const labels = Array.isArray(raw.discountLabels) ? (raw.discountLabels as Record<string, unknown>[]).map((l) => str(l.defaultDescription)).filter(Boolean) : [];
	const bonusText = isBonus
		? (str(raw.bonusMechanism) ?? (labels.join(", ") || str(raw.bonusPeriodDescription) || (wasPrice != null ? `Was € ${wasPrice.toFixed(2)}` : "Bonus")))
		: null;
	const price = num(pick(raw, "promotionPrice", "currentPrice", "price", "price_eur", "priceBeforeBonus"));
	const unitPrice = num(raw.unit_price_eur);
	const unitWord = str(raw.unit);
	return {
		supermarket,
		external_id: ext,
		barcode: str(pick(raw, "ean", "gtin", "barcode")),
		name,
		brand: str(raw.brand),
		category: str(pick(raw, "mainCategory", "category")),
		subcategory: str(pick(raw, "subCategory", "subcategory")),
		pack_text: packText,
		pack_grams: pack.grams,
		pack_pieces: pack.pieces,
		price,
		unit_price_text: str(pick(raw, "unitPriceDescription", "unitPrice")) ?? (unitPrice != null ? `€ ${unitPrice.toFixed(2)}/${unitWord ?? "st"}` : null),
		bonus_text: bonusText,
		bonus_start: isBonus ? str(raw.bonusStartDate) : null,
		bonus_end: isBonus ? str(raw.bonusEndDate) : null,
		nutriscore: str(pick(raw, "nutriscore", "nutriScore"))?.toUpperCase() ?? null,
		url: url ?? (supermarket === "ah" && /^\d+$/.test(ext) ? `https://www.ah.nl/producten/product/wi${ext}` : null),
		image_url: image,
	};
}

const API = "https://api.apify.com/v2";
const auth = (cfg: ApifyConfig) => ({ Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" });

async function apify<T>(cfg: ApifyConfig, path: string, init?: RequestInit): Promise<T> {
	const res = await fetch(`${API}${path}`, { ...init, headers: { ...auth(cfg), ...init?.headers } });
	if (!res.ok) throw new Error(`Apify ${res.status}: ${(await res.text()).slice(0, 200)}`);
	return (await res.json()) as T;
}

/**
 * Run the search actor for one supermarket and wait for its items (Apify
 * allows up to 300 s). The AH-only actor returns nothing for other stores.
 */
export async function searchStore(cfg: ApifyConfig, query: string, max = 10, supermarket: Supermarket = "ah"): Promise<ProductDraft[]> {
	const multi = isMultiStore(cfg.searchActor);
	if (!multi && supermarket !== "ah") return [];
	const input = multi ? { keyterms: [query], supermarkets: [supermarket], maxResults: max, throttleDelay: 500 } : { searchQuery: query, maxResults: max, fetchDetails: true };
	const items = await apify<Record<string, unknown>[]>(cfg, `/acts/${cfg.searchActor}/run-sync-get-dataset-items?timeout=120&clean=true`, {
		method: "POST",
		body: JSON.stringify(input),
	});
	return items
		.map(normaliseProduct)
		.filter((p): p is ProductDraft => !!p && p.supermarket === supermarket);
}

export interface OffNutrition {
	kcal_100g: number | null;
	protein_100g: number | null;
	carbs_100g: number | null;
	fat_100g: number | null;
	fiber_100g: number | null;
}

/** Per-100 g macros from Open Food Facts nutriments; null when it has no energy value. */
export function offMacros(nutriments: Record<string, unknown> | undefined): OffNutrition | null {
	if (!nutriments) return null;
	const kj = num(nutriments["energy-kj_100g"]);
	const kcal = num(nutriments["energy-kcal_100g"]) ?? (kj != null ? Math.round(kj / 4.184) : null);
	if (kcal == null) return null;
	return {
		kcal_100g: kcal,
		protein_100g: num(nutriments.proteins_100g),
		carbs_100g: num(nutriments.carbohydrates_100g),
		fat_100g: num(nutriments.fat_100g),
		fiber_100g: num(nutriments.fiber_100g),
	};
}

export async function fetchOff(barcode: string): Promise<OffNutrition | null> {
	if (!/^\d{8,14}$/.test(barcode)) return null;
	const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}?fields=nutriments`, { headers: { "User-Agent": "LifeOptimizer/1.0 (personal meal planner)" } });
	if (!res.ok) return null;
	const j = (await res.json()) as { status?: number; product?: { nutriments?: Record<string, unknown> } };
	return j.status === 1 ? offMacros(j.product?.nutriments) : null;
}
