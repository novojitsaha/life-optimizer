// Store layer for grocery lists. Until the Albert Heijn catalogue is imported
// (PR 4) items stay generic: no products, packs or prices.
import type { Decorate } from "./plans";

export async function groceryDecorator(db: D1Database): Promise<Decorate | undefined> {
	void db;
	return undefined;
}
