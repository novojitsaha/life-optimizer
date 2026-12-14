import { describe, expect, it, vi } from "vitest";
import { mealRules, parseMealRules } from "@life-optimizer/shared/meals";
import { normaliseProduct, offMacros, parsePack, searchStore } from "./ah";
import { chooseProduct, nameScore, packsFor, type Product } from "./products";

describe("parsePack", () => {
	it.each([
		["500 g", 500, null],
		["1 kg", 1000, null],
		["1,5 kg", 1500, null],
		["ca. 450 g", 450, null],
		["4 x 125 g", 500, 4],
		["1 l", 1000, null],
		["250 ml", 250, null],
		["10 stuks", null, 10],
		["per stuk", null, 1],
		["", null, null],
	])("%s", (text, grams, pieces) => expect(parsePack(text)).toEqual({ grams, pieces }));
});

describe("normaliseProduct", () => {
	it("reads the catalogue actor's fields", () => {
		const p = normaliseProduct({
			webshopId: 123456,
			title: "AH Scharrel eieren",
			brand: "AH",
			salesUnitSize: "10 stuks",
			images: [{ width: 200, url: "https://img/s.jpg" }, { width: 800, url: "https://img/l.jpg" }],
			priceBeforeBonus: 3.89,
			currentPrice: 2.92,
			isBonus: true,
			bonusStartDate: "2025-11-03",
			bonusEndDate: "2025-11-09",
			discountLabels: [{ defaultDescription: "25% korting" }],
			mainCategory: "Zuivel, eieren",
			unitPriceDescription: "€ 0.39/st",
		});
		expect(p).toMatchObject({ external_id: "123456", pack_pieces: 10, pack_grams: null, price: 2.92, bonus_text: "25% korting", bonus_end: "2025-11-09", image_url: "https://img/l.jpg", url: "https://www.ah.nl/producten/product/wi123456" });
	});

	it("reads the search actor's fields", () => {
		const p = normaliseProduct({ name: "AH Kipfilet", sku: "wi200", ean: "8710400000001", price: "6,49", unit: "500 g", category: "Vlees", url: "https://www.ah.nl/x" });
		expect(p).toMatchObject({ external_id: "wi200", barcode: "8710400000001", price: 6.49, pack_grams: 500, bonus_text: null, url: "https://www.ah.nl/x" });
	});

	it("reads the multi-store actor's fields", () => {
		const p = normaliseProduct({ id: "ah-1525", query: "kipfilet", supermarket: "ah", name: "AH Kipfilet", price_eur: 5.49, unit_price_eur: 10.98, unit: "kg", unit_size: 0.5, discount: 6.99, url: "https://www.ah.nl/producten/product/wi1525" });
		expect(p).toMatchObject({ external_id: "ah-1525", barcode: null, price: 5.49, pack_grams: 500, unit_price_text: "€ 10.98/kg", bonus_text: "Was € 6.99", url: "https://www.ah.nl/producten/product/wi1525" });
		expect(normaliseProduct({ id: "e", name: "Eieren", price_eur: 2.5, unit: "st", unit_size: 10 })).toMatchObject({ pack_pieces: 10, bonus_text: null });
	});

	it("keeps the supermarket and prefixes ids outside AH", () => {
		expect(normaliseProduct({ id: "123", supermarket: "jumbo", name: "Jumbo Kipfilet", price_eur: 5 })).toMatchObject({ supermarket: "jumbo", external_id: "jumbo:123", url: null });
		expect(normaliseProduct({ id: "123", supermarket: "costco", name: "X" })).toBeNull();
		expect(normaliseProduct({ name: "AH Kipfilet", sku: "wi200" })?.supermarket).toBe("ah");
	});

	it("skips items without a name or id", () => expect(normaliseProduct({ price: 1 })).toBeNull());
});

describe("searchStore", () => {
	it("asks the multi-store actor for one store and drops the others", async () => {
		const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
			expect(JSON.parse(String(init?.body))).toMatchObject({ keyterms: ["kipfilet"], supermarkets: ["jumbo"], maxResults: 5 });
			return Response.json([
				{ id: "1", supermarket: "jumbo", name: "Jumbo Kipfilet", price_eur: 5 },
				{ id: "2", supermarket: "ah", name: "AH Kipfilet", price_eur: 6 },
			]);
		});
		vi.stubGlobal("fetch", fetch);
		const found = await searchStore({ token: "t", searchActor: "harvestedge~dutch-supermarkets-all-11" }, "kipfilet", 5, "jumbo");
		expect(found.map((p) => p.external_id)).toEqual(["jumbo:1"]);
		vi.unstubAllGlobals();
	});

	it("the AH-only actor finds nothing at other stores", async () => {
		const fetch = vi.fn();
		vi.stubGlobal("fetch", fetch);
		expect(await searchStore({ token: "t", searchActor: "studio-amba~albert-heijn-scraper" }, "kip", 5, "lidl")).toEqual([]);
		expect(fetch).not.toHaveBeenCalled();
		vi.unstubAllGlobals();
	});
});

describe("grocery_store rule", () => {
	it("defaults to Albert Heijn and rejects unknown stores", () => {
		expect(mealRules.parse({}).grocery_store).toBe("ah");
		expect(parseMealRules(JSON.stringify({ grocery_store: "jumbo" })).grocery_store).toBe("jumbo");
		expect(parseMealRules(JSON.stringify({ grocery_store: "costco", prefer_fresh: false }))).toMatchObject({ grocery_store: "ah", prefer_fresh: false });
	});
});

describe("offMacros", () => {
	it("uses kcal, or converts kJ", () => {
		expect(offMacros({ "energy-kcal_100g": 120, proteins_100g: 10, carbohydrates_100g: 5, fat_100g: 6, fiber_100g: 1 })).toEqual({ kcal_100g: 120, protein_100g: 10, carbs_100g: 5, fat_100g: 6, fiber_100g: 1 });
		expect(offMacros({ "energy-kj_100g": 418.4 })?.kcal_100g).toBe(100);
		expect(offMacros({})).toBeNull();
	});
});

const prod = (p: Partial<Product>): Product => ({
	supermarket: "ah",
	id: p.name ?? "x",
	external_id: p.name ?? "x",
	barcode: null,
	name: "",
	brand: null,
	category: null,
	subcategory: null,
	pack_text: null,
	pack_grams: null,
	pack_pieces: null,
	price: null,
	unit_price_text: null,
	bonus_text: null,
	bonus_start: null,
	bonus_end: null,
	nutriscore: null,
	url: null,
	image_url: null,
	ingredient_id: null,
	kcal_100g: null,
	protein_100g: null,
	carbs_100g: null,
	fat_100g: null,
	fiber_100g: null,
	nutrition_source: null,
	last_seen_at: null,
	...p,
});

describe("matching", () => {
	const chicken = { id: "ing-chicken", name: "Chicken breast", name_nl: "Kipfilet" };

	it("scores Dutch and English names", () => {
		expect(nameScore(chicken, "AH Kipfilet")).toBe(1);
		expect(nameScore({ id: "b", name: "Broccoli raw", name_nl: null }, "AH Broccoli")).toBeCloseTo(0.9);
		expect(nameScore({ id: "e", name: "Egg chicken raw", name_nl: "Ei kippen- rauw" }, "AH Scharrel eieren")).toBeCloseTo(0.7);
		expect(nameScore(chicken, "AH Halfvolle melk")).toBe(0);
	});

	it("counts packs with a little slack", () => {
		expect(packsFor({ pack_grams: 500, pack_pieces: null }, { grams: 520, pieces: null })).toBe(1);
		expect(packsFor({ pack_grams: 500, pack_pieces: null }, { grams: 900, pieces: null })).toBe(2);
		expect(packsFor({ pack_grams: null, pack_pieces: 6 }, { grams: null, pieces: 8 })).toBe(2);
		expect(packsFor({ pack_grams: null, pack_pieces: null }, { grams: 100, pieces: null })).toBeNull();
	});

	const products = [
		prod({ name: "AH Kipfilet", category: "Vlees, kip, vis", pack_grams: 500, price: 6.49 }),
		prod({ name: "AH Kipfilet", external_id: "big", category: "Vlees, kip, vis", pack_grams: 1000, price: 11.99 }),
		prod({ name: "AH Krokante kipfilet gepaneerd", category: "Vlees, kip, vis", pack_grams: 300, price: 4 }),
		prod({ name: "AH Kipfilet maaltijd", category: "Maaltijden, salades", pack_grams: 450, price: 5 }),
	];

	it("prefers plain fresh products with the least waste", () => {
		expect(chooseProduct(chicken, { grams: 950, pieces: null }, products, { preferFresh: true })).toMatchObject({ product: { external_id: "big" }, packs: 1 });
		expect(chooseProduct(chicken, { grams: 450, pieces: null }, products, { preferFresh: true })).toMatchObject({ product: { pack_grams: 500 }, packs: 1 });
	});

	it("uses a linked product first", () => {
		const linked = [...products, prod({ name: "Plus kipfilet", ingredient_id: "ing-chicken", pack_grams: 300, price: 4 })];
		expect(chooseProduct(chicken, { grams: 450, pieces: null }, linked, { preferFresh: true })).toMatchObject({ product: { name: "Plus kipfilet" }, packs: 2 });
	});

	it("returns null without a match", () => expect(chooseProduct({ id: "t", name: "Tofu", name_nl: "Tofu" }, { grams: 200, pieces: null }, products, { preferFresh: true })).toBeNull());
});
