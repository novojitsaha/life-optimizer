-- Review step: after a statement is analyzed, its transactions wait here
-- with their suggested categories until the user confirms them. Only then
-- are they written to `transactions`.
--
-- A statement waiting for review keeps status = 'processing' in the
-- statements table (its CHECK constraint can't be changed without rebuilding
-- the table, which would cascade-delete transactions); the API reports it as
-- 'review' while a row exists here.

CREATE TABLE statement_reviews (
	statement_id TEXT PRIMARY KEY REFERENCES statements (id) ON DELETE CASCADE,
	account_key TEXT NOT NULL,
	extraction_method TEXT NOT NULL,
	warning TEXT,
	header TEXT NOT NULL,               -- JSON: bank, account, currency, period, balances
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE pending_transactions (
	statement_id TEXT NOT NULL REFERENCES statement_reviews (statement_id) ON DELETE CASCADE,
	idx INTEGER NOT NULL,               -- position in the statement
	date TEXT NOT NULL,
	description TEXT NOT NULL,
	merchant TEXT,
	amount REAL NOT NULL,
	currency TEXT NOT NULL,
	category TEXT NOT NULL,             -- suggested category
	category_source TEXT NOT NULL CHECK (category_source IN ('ai', 'user')),
	-- Set when this transaction is already stored (from an overlapping
	-- statement): it keeps its stored category and is only linked on confirm.
	existing_transaction_id TEXT,
	PRIMARY KEY (statement_id, idx)
);
