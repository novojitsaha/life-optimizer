// Client-side state of a statement review: the categories the user changed,
// kept in the browser until they confirm.
import type { ReviewTransaction } from "@life-optimizer/shared/api";
import type { Category } from "@life-optimizer/shared/categories";

/** Row index -> category the user picked (only where it differs from the suggestion). */
export type ReviewEdits = Record<number, Category>;

export const editable = (t: ReviewTransaction) => t.existing === null;

/** Category shown for a row: the stored one if already saved, else the user's pick or the suggestion. */
export function shownCategory(t: ReviewTransaction, edits: ReviewEdits): Category {
	return t.existing?.category ?? edits[t.index] ?? t.category;
}

/** Set rows to a category, dropping edits that are back at the suggestion. */
export function setCategories(edits: ReviewEdits, rows: ReviewTransaction[], category: Category): ReviewEdits {
	const next = { ...edits };
	for (const t of rows) {
		if (!editable(t)) continue;
		if (category === t.category) delete next[t.index];
		else next[t.index] = category;
	}
	return next;
}

const merchantOf = (t: ReviewTransaction) => (t.merchant ?? t.description).trim().toLowerCase();

/** Other editable rows from the same merchant (same direction of money) not yet in `category`. */
export function sameMerchantRows(all: ReviewTransaction[], row: ReviewTransaction, edits: ReviewEdits, category: Category): ReviewTransaction[] {
	return all.filter(
		(t) =>
			t.index !== row.index &&
			editable(t) &&
			merchantOf(t) === merchantOf(row) &&
			t.amount < 0 === row.amount < 0 &&
			shownCategory(t, edits) !== category,
	);
}

export const toChanges = (edits: ReviewEdits) => Object.entries(edits).map(([index, category]) => ({ index: Number(index), category }));
