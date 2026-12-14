// Grocery receipts: lines matched to products and ingredients, stock added to
// the pantry, the week's grocery list ticked off, and the receipt linked to
// its bank transaction so finance and meals agree on what groceries cost.
import type { Receipt, ReceiptLine } from "@life-optimizer/shared/meals";
import type { ReceiptExtraction } from "../ai";

export type { Receipt, ReceiptLine };
import { addDays } from "../life/dates";
import { newId } from "../life/store";
import { addStock, locationFor, shelfDays, type StockInput } from "./pantry";
import { nameScore, tokens, type Product } from "./products";
import { selectRows } from "./store";



type Row = Omit<Receipt, "lines"> & { lines: string };
const parse = (r: Row): Receipt => ({ ...r, lines: JSON.parse(r.lines) as ReceiptLine[] });

interface Candidate {
	id: string;
	name: string;
	name_nl: string | null;
	unit: "g" | "ml" | "piece";
	grams_per_unit: number | null;
	food_group: string | null;
}

/**
 * Match a receipt line to an ingredient: through a catalogue product linked
 * to one, else the closest ingredient on the week's list or already at home.
 */
export function matchLine(
	line: { name: string },
	products: Pick<Product, "id" | "name" | "ingredient_id" | "pack_grams" | "pack_pieces" | "category">[],
	candidates: Candidate[],
): { product: (typeof products)[number] | null; ingredient: Candidate | null } {
	const words = tokens(line.name);
	if (!words.length) return { product: null, ingredient: null };
	const asIng = { id: "", name: line.name, name_nl: line.name };
	let product: (typeof products)[number] | null = null;
	let best = 0.69;
	for (const p of products) {
		const s = nameScore(asIng, p.name);
		if (s > best || (s === best && product && p.name.length < product.name.length)) {
			best = s;
			product = p;
		}
	}
	let ingredient = product?.ingredient_id ? (candidates.find((c) => c.id === product!.ingredient_id) ?? null) : null;
	if (!ingredient) {
		let top = 0.69;
		for (const c of candidates) {
			const s = Math.max(nameScore(c, line.name), nameScore(c, product?.name ?? ""));
			if (s > top) {
				top = s;
				ingredient = c;
			}
		}
	}
	return { product, ingredient };
}

/**
 * Amount for the pantry: the weight, else packs × pack size, else pieces,
 * else what the grocery list said to buy.
 */
export function lineAmount(
	line: { quantity: number; weight_grams: number | null },
	product: Pick<Product, "pack_grams" | "pack_pieces"> | null,
	ingredient: Pick<Candidate, "unit" | "grams_per_unit"> | null,
	listed?: { grams_needed: number | null; packs: number | null } | null,
): { quantity: number; unit: "g" | "ml" | "piece" } | null {
	if (line.weight_grams) return { quantity: Math.round(line.weight_grams), unit: "g" };
	if (ingredient?.unit === "piece") {
		if (product?.pack_pieces) return { quantity: line.quantity * product.pack_pieces, unit: "piece" };
		if (product?.pack_grams && ingredient.grams_per_unit) return { quantity: Math.round((line.quantity * product.pack_grams) / ingredient.grams_per_unit), unit: "piece" };
		if (!product?.pack_grams) return { quantity: line.quantity, unit: "piece" };
	}
	if (product?.pack_grams) return { quantity: Math.round(line.quantity * product.pack_grams), unit: "g" };
	if (listed?.grams_needed) return { quantity: Math.round(listed.grams_needed), unit: "g" };
	return null;
}

/** The open grocery list nearest the purchase date (the week's shop). */
async function listFor(db: D1Database, date: string): Promise<{ id: string } | null> {
	return db
		.prepare(
			"SELECT l.id FROM grocery_lists l LEFT JOIN meal_plans p ON p.id = l.plan_id WHERE p.week_start BETWEEN ? AND ? ORDER BY abs(julianday(p.week_start) - julianday(?)), l.created_at DESC LIMIT 1",
		)
		.bind(addDays(date, -6), addDays(date, 3), date)
		.first<{ id: string }>();
}

/**
 * Store a read receipt: match lines, add stock, tick the list, link the bank
 * transaction. Lines it can't match are kept for the user to sort out.
 */
export async function saveReceipt(db: D1Database, x: ReceiptExtraction, opts: { today: string; r2_key?: string | null }): Promise<Receipt> {
	const purchased = x.purchased_at ?? opts.today;
	const list = await listFor(db, purchased);
	const { results: products } = await db.prepare("SELECT id, name, ingredient_id, pack_grams, pack_pieces, category FROM products").all<Product>();
	const { results: candidates } = await db
		.prepare(
			`SELECT DISTINCT i.id, i.name, i.name_nl, i.unit, i.grams_per_unit, i.food_group FROM ingredients i
			 WHERE i.id IN (SELECT ingredient_id FROM grocery_items WHERE list_id = ?)
			    OR i.id IN (SELECT ingredient_id FROM pantry_items)
			    OR i.id IN (SELECT ingredient_id FROM products)
			    OR i.id IN (SELECT ingredient_id FROM recipe_ingredients)`,
		)
		.bind(list?.id ?? "")
		.all<Candidate>();
	const { results: listed } = await db
		.prepare("SELECT ingredient_id, grams_needed, packs FROM grocery_items WHERE list_id = ? AND ingredient_id IS NOT NULL")
		.bind(list?.id ?? "")
		.all<{ ingredient_id: string; grams_needed: number | null; packs: number | null }>();
	const lines: ReceiptLine[] = [];
	for (const l of x.lines) {
		const { product, ingredient } = matchLine(l, products, candidates);
		const amount = ingredient ? lineAmount(l, product, ingredient, listed.find((i) => i.ingredient_id === ingredient.id)) : null;
		let pantryId: string | null = null;
		if (ingredient && amount) {
			const where = locationFor([product?.category, ingredient.food_group, ingredient.name].filter(Boolean).join(" "));
			const days = shelfDays([product?.category, ingredient.food_group, ingredient.name].filter(Boolean).join(" "), where);
			const stock: StockInput = {
				ingredient_id: ingredient.id,
				product_id: product?.id ?? null,
				name: ingredient.name,
				quantity: amount.quantity,
				unit: amount.unit,
				location: where,
				use_by: days ? addDays(purchased, days) : null,
				source: "receipt",
			};
			[pantryId] = await addStock(db, [stock]);
		}
		lines.push({ ...l, product_id: product?.id ?? null, ingredient_id: ingredient?.id ?? null, ingredient_name: ingredient?.name ?? null, pantry_id: pantryId, added: pantryId ? amount : null });
	}
	const ticked = [...new Set(lines.flatMap((l) => (l.ingredient_id ? [l.ingredient_id] : [])))];
	if (list && ticked.length) {
		await db
			.prepare(`UPDATE grocery_items SET checked = 1 WHERE list_id = ? AND ingredient_id IN (${ticked.map(() => "?").join(",")})`)
			.bind(list.id, ...ticked)
			.run();
	}
	const r: Receipt = {
		id: newId(),
		store: "ah",
		purchased_at: purchased,
		total: x.total,
		lines,
		transaction_id: null,
		grocery_list_id: list?.id ?? null,
		r2_key: opts.r2_key ?? null,
		created_at: new Date().toISOString(),
	};
	await db
		.prepare("INSERT INTO receipts (id, store, purchased_at, total, lines, grocery_list_id, r2_key) VALUES (?, 'ah', ?, ?, ?, ?, ?)")
		.bind(r.id, r.purchased_at, r.total, JSON.stringify(lines), r.grocery_list_id, r.r2_key)
		.run();
	await linkTransactions(db, [r.id]);
	return (await getReceipt(db, r.id))!;
}

export async function getReceipt(db: D1Database, id: string): Promise<Receipt | null> {
	const r = await db.prepare("SELECT * FROM receipts WHERE id = ?").bind(id).first<Row>();
	return r ? parse(r) : null;
}

export async function listReceipts(db: D1Database, limit = 20): Promise<Receipt[]> {
	await linkTransactions(db);
	const { results } = await db.prepare("SELECT * FROM receipts ORDER BY purchased_at DESC, created_at DESC LIMIT ?").bind(limit).all<Row>();
	return results.map(parse);
}

/**
 * Link receipts to their bank transaction: an Albert Heijn payment of the
 * same amount, on the day or up to 4 days later (card payments book late).
 * Statements arrive later than receipts, so this runs again when receipts
 * are listed.
 */
export async function linkTransactions(db: D1Database, ids?: string[]): Promise<number> {
	const { results } = await db
		.prepare(`SELECT id, purchased_at, total FROM receipts WHERE transaction_id IS NULL AND total IS NOT NULL ${ids ? `AND id IN (${ids.map(() => "?").join(",")})` : ""}`)
		.bind(...(ids ?? []))
		.all<{ id: string; purchased_at: string; total: number }>();
	let n = 0;
	for (const r of results) {
		const t = await db
			.prepare(
				`SELECT t.id FROM transactions t WHERE t.amount BETWEEN ? AND ? AND t.date BETWEEN ? AND ?
				   AND (lower(coalesce(t.merchant, '')) LIKE '%albert heijn%' OR lower(t.description) LIKE '%albert heijn%' OR t.description LIKE 'AH %' OR t.description LIKE '% AH %')
				   AND t.id NOT IN (SELECT transaction_id FROM receipts WHERE transaction_id IS NOT NULL)
				 ORDER BY abs(julianday(t.date) - julianday(?)) LIMIT 1`,
			)
			.bind(-r.total - 0.005, -r.total + 0.005, r.purchased_at, addDays(r.purchased_at, 4), r.purchased_at)
			.first<{ id: string }>();
		if (!t) continue;
		await db.prepare("UPDATE receipts SET transaction_id = ? WHERE id = ?").bind(t.id, r.id).run();
		n++;
	}
	return n;
}

/** Delete a receipt and take back the stock it added (what's still there). */
export async function deleteReceipt(db: D1Database, id: string): Promise<boolean> {
	const r = await getReceipt(db, id);
	if (!r) return false;
	const stmts: D1PreparedStatement[] = [db.prepare("DELETE FROM receipts WHERE id = ?").bind(id)];
	const rows = new Map((await selectRows(db, "pantry_items", "id", r.lines.flatMap((l) => (l.pantry_id ? [l.pantry_id] : [])))).map((p) => [String(p.id), p]));
	for (const l of r.lines) {
		const p = l.pantry_id ? rows.get(l.pantry_id) : undefined;
		if (!p || !l.added) continue;
		const left = Number(p.quantity) - l.added.quantity;
		p.quantity = left;
		stmts.push(left <= 0.01 ? db.prepare("DELETE FROM pantry_items WHERE id = ?").bind(l.pantry_id) : db.prepare("UPDATE pantry_items SET quantity = ? WHERE id = ?").bind(left, l.pantry_id));
	}
	await db.batch(stmts);
	return true;
}

/** Grocery spend in a date range: receipts, and AH bank payments without a receipt. */
export async function grocerySpend(db: D1Database, from: string, to: string): Promise<{ receipts: number; bank_only: number; total: number }> {
	const r = await db.prepare("SELECT coalesce(sum(total), 0) AS s FROM receipts WHERE purchased_at BETWEEN ? AND ?").bind(from, to).first<{ s: number }>();
	const b = await db
		.prepare(
			`SELECT coalesce(sum(-amount), 0) AS s FROM transactions WHERE date BETWEEN ? AND ? AND amount < 0
			   AND (lower(coalesce(merchant, '')) LIKE '%albert heijn%' OR lower(description) LIKE '%albert heijn%')
			   AND id NOT IN (SELECT transaction_id FROM receipts WHERE transaction_id IS NOT NULL)`,
		)
		.bind(from, to)
		.first<{ s: number }>();
	const receipts = Math.round((r?.s ?? 0) * 100) / 100;
	const bank = Math.round((b?.s ?? 0) * 100) / 100;
	return { receipts, bank_only: bank, total: Math.round((receipts + bank) * 100) / 100 };
}
