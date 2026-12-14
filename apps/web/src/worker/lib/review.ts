// Review step for analyzed statements. The workflow stores the extracted
// transactions with their suggested categories as a draft (saveForReview);
// nothing reaches `transactions` until the user confirms the review, with any
// categories they changed (commitReview).
import { CATEGORIES, type Category } from "@life-optimizer/shared/categories";
import type { ReviewTransaction } from "@life-optimizer/shared/api";
import { dedupeHashes, pairNearDuplicates, type StatementExtraction, type StoredTransaction } from "./extraction";

export type ReviewHeader = Omit<StatementExtraction, "transactions">;

export interface DraftTransaction {
	date: string;
	description: string;
	merchant: string | null;
	amount: number;
	currency: string;
}

export interface PendingRow extends DraftTransaction {
	idx: number;
	category: Category;
	category_source: "ai" | "user";
	existing_transaction_id: string | null;
}

/** First and last day the statement covers. */
export function statementPeriod(header: ReviewHeader, transactions: { date: string }[]): { start: string; end: string } {
	const dates = transactions.map((t) => t.date).sort();
	return { start: header.period_start ?? dates[0], end: header.period_end ?? dates.at(-1)! };
}

/**
 * Which of the statement's transactions are already stored, from an
 * overlapping statement of the same account: exactly (same dedupe hash) or as
 * a near-duplicate (same payment read with a date 1-2 days off).
 * Returns the hashes and new-row index -> stored transaction id.
 */
export async function findExisting(
	db: D1Database,
	statementId: string,
	accountKey: string,
	transactions: DraftTransaction[],
	period: { start: string; end: string },
): Promise<{ hashes: string[]; near: Map<number, string>; existing: Map<number, string> }> {
	const hashes = await dedupeHashes(accountKey, transactions);
	const { results: stored } = await db
		.prepare(
			`SELECT t.id, t.date, t.amount, t.dedupe_hash, t.merchant, t.description,
			        MIN(s.period_start) AS period_start, MAX(s.period_end) AS period_end
			 FROM transactions t
			 JOIN statement_transactions st ON st.transaction_id = t.id
			 JOIN statements s ON s.id = st.statement_id
			 WHERE s.account_key = ? AND s.id != ? AND t.date BETWEEN ? AND ?
			 GROUP BY t.id`,
		)
		.bind(accountKey, statementId, period.start, period.end)
		.all<StoredTransaction>();
	const near = pairNearDuplicates(transactions, hashes, stored, period);
	const byHash = new Map(stored.map((s) => [s.dedupe_hash, s.id]));
	const existing = new Map<number, string>();
	hashes.forEach((h, i) => {
		const id = near.get(i) ?? byHash.get(h);
		if (id) existing.set(i, id);
	});
	return { hashes, near, existing };
}

/** Store the analyzed statement as a draft waiting for review. Safe to retry. */
export async function saveForReview(
	db: D1Database,
	statementId: string,
	draft: {
		accountKey: string;
		method: string;
		warning: string | null;
		extraction: StatementExtraction;
		categorized: { category: Category; source: "ai" | "user" }[];
	},
): Promise<{ pending: number; existing: number }> {
	const { transactions, ...header } = draft.extraction;
	const { existing } = await findExisting(db, statementId, draft.accountKey, transactions, statementPeriod(header, transactions));
	const insert = db.prepare(
		`INSERT INTO pending_transactions (statement_id, idx, date, description, merchant, amount, currency, category, category_source, existing_transaction_id)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	);
	await db.batch([
		db.prepare("DELETE FROM pending_transactions WHERE statement_id = ?").bind(statementId),
		db.prepare("DELETE FROM statement_reviews WHERE statement_id = ?").bind(statementId),
		db
			.prepare("INSERT INTO statement_reviews (statement_id, account_key, extraction_method, warning, header) VALUES (?, ?, ?, ?, ?)")
			.bind(statementId, draft.accountKey, draft.method, draft.warning, JSON.stringify(header)),
		...transactions.map((t, i) =>
			insert.bind(
				statementId,
				i,
				t.date,
				t.description,
				t.merchant,
				t.amount,
				t.currency,
				draft.categorized[i].category,
				draft.categorized[i].source,
				existing.get(i) ?? null,
			),
		),
		// Show what was read in the statements list while it waits for review.
		db
			.prepare(
				`UPDATE statements SET bank = ?, account_iban_or_name = ?, currency = ?, period_start = ?, period_end = ?,
				   opening_balance = ?, closing_balance = ?, extraction_method = ?, warning = ?, transaction_count = ?
				 WHERE id = ?`,
			)
			.bind(
				header.bank,
				header.account,
				header.currency,
				header.period_start,
				header.period_end,
				header.opening_balance,
				header.closing_balance,
				draft.method,
				draft.warning,
				transactions.length,
				statementId,
			),
	]);
	return { pending: transactions.length, existing: existing.size };
}

/** The draft's transactions, with the stored category of those already saved. */
export async function loadReview(db: D1Database, statementId: string): Promise<ReviewTransaction[] | null> {
	const [review, rows] = await db.batch([
		db.prepare("SELECT 1 FROM statement_reviews WHERE statement_id = ?").bind(statementId),
		db
			.prepare(
				`SELECT p.idx, p.date, p.description, p.merchant, p.amount, p.currency, p.category, p.category_source,
				        p.existing_transaction_id, t.category AS existing_category
				 FROM pending_transactions p LEFT JOIN transactions t ON t.id = p.existing_transaction_id
				 WHERE p.statement_id = ? ORDER BY p.idx`,
			)
			.bind(statementId),
	]);
	if (!review.results.length) return null;
	return (rows.results as unknown as (PendingRow & { existing_category: Category | null })[]).map((r) => ({
		index: r.idx,
		date: r.date,
		description: r.description,
		merchant: r.merchant,
		amount: r.amount,
		currency: r.currency,
		category: r.category,
		category_source: r.category_source,
		existing: r.existing_transaction_id && r.existing_category ? { id: r.existing_transaction_id, category: r.existing_category } : null,
	}));
}

export class ReviewError extends Error {}

/**
 * Apply the user's category changes to the draft rows. A changed category
 * counts as set by the user. Rejects unknown rows and categories.
 */
export function applyChanges(rows: PendingRow[], changes: unknown): PendingRow[] {
	if (!Array.isArray(changes)) throw new ReviewError("'changes' must be a list.");
	const byIdx = new Map<number, Category>();
	const known = new Set(rows.map((r) => r.idx));
	for (const c of changes as { index?: unknown; category?: unknown }[]) {
		if (typeof c?.index !== "number" || !known.has(c.index)) throw new ReviewError(`Unknown transaction ${String(c?.index)}.`);
		if (!CATEGORIES.includes(c.category as Category)) throw new ReviewError(`Unknown category ${String(c.category)}.`);
		byIdx.set(c.index, c.category as Category);
	}
	return rows.map((r) => {
		const category = byIdx.get(r.idx);
		return category && category !== r.category ? { ...r, category, category_source: "user" as const } : r;
	});
}

/**
 * Save a reviewed statement: insert its new transactions with the (possibly
 * changed) categories, link the ones already stored, mark the statement done
 * and drop the draft. One batch, so it's all or nothing.
 * Returns null when the statement has no review waiting.
 */
export async function commitReview(
	db: D1Database,
	statementId: string,
	changes: unknown,
): Promise<{ inserted: number; months: string[] } | null> {
	const [reviewRes, rowsRes] = await db.batch([
		db.prepare("SELECT account_key, extraction_method, warning, header FROM statement_reviews WHERE statement_id = ?").bind(statementId),
		db.prepare("SELECT * FROM pending_transactions WHERE statement_id = ? ORDER BY idx").bind(statementId),
	]);
	const review = reviewRes.results[0] as { account_key: string; extraction_method: string; warning: string | null; header: string } | undefined;
	if (!review) return null;
	const rows = applyChanges(rowsRes.results as unknown as PendingRow[], changes);
	const header = JSON.parse(review.header) as ReviewHeader;
	const key = review.account_key;

	// Recomputed rather than trusted from the draft: another statement may
	// have been saved while this one waited for review.
	const { hashes, near } = await findExisting(db, statementId, key, rows, statementPeriod(header, rows));
	const insert = db.prepare(
		`INSERT INTO transactions (id, statement_id, date, description, merchant, amount, currency, category, category_source, dedupe_hash)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT (dedupe_hash) DO NOTHING`,
	);
	// Link this statement to each of its transactions, whether just inserted
	// or already stored from an overlapping statement.
	const link = db.prepare(
		`INSERT OR IGNORE INTO statement_transactions (statement_id, transaction_id)
		 SELECT ?, id FROM transactions WHERE dedupe_hash = ?`,
	);
	const linkId = db.prepare("INSERT OR IGNORE INTO statement_transactions (statement_id, transaction_id) VALUES (?, ?)");
	const writes = rows.flatMap((t, i) => {
		const twin = near.get(i);
		if (twin) return [linkId.bind(statementId, twin)];
		return [
			insert.bind(crypto.randomUUID(), statementId, t.date, t.description, t.merchant, t.amount, t.currency, t.category, t.category_source, hashes[i]),
			link.bind(statementId, hashes[i]),
		];
	});
	const update = db
		.prepare(
			`UPDATE statements SET status = 'done', error = NULL, warning = ?, bank = ?, account_iban_or_name = ?, account_key = ?, currency = ?,
			   period_start = ?, period_end = ?, opening_balance = ?, closing_balance = ?, extraction_method = ?,
			   transaction_count = ?, inserted_count = (SELECT COUNT(*) FROM transactions WHERE statement_id = ?),
			   processed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
			 WHERE id = ?
			 RETURNING inserted_count`,
		)
		.bind(
			review.warning,
			header.bank,
			header.account,
			key,
			header.currency,
			header.period_start,
			header.period_end,
			header.opening_balance,
			header.closing_balance,
			review.extraction_method,
			rows.length,
			statementId,
			statementId,
		);
	const results = await db.batch([
		...writes,
		update,
		db.prepare("DELETE FROM pending_transactions WHERE statement_id = ?").bind(statementId),
		db.prepare("DELETE FROM statement_reviews WHERE statement_id = ?").bind(statementId),
	]);
	const inserted = (results.at(-3)?.results?.[0] as { inserted_count: number } | undefined)?.inserted_count ?? 0;
	const months = [...new Set(rows.map((t) => t.date.slice(0, 7)))].sort();
	return { inserted, months };
}
