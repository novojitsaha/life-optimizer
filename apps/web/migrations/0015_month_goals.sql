-- Monthly goals: a short list of things to get done each month, ticked off as
-- they happen, plus one highlight per month. The year recap is computed when read.
CREATE TABLE month_goals (
	id TEXT PRIMARY KEY,
	-- YYYY-MM
	month TEXT NOT NULL,
	title TEXT NOT NULL,
	area TEXT NOT NULL DEFAULT 'other'
		CHECK (area IN ('health','fitness','sleep','nutrition','finance','learning','work','relationships','other')),
	-- set when ticked off, NULL while open
	done_at TEXT,
	-- a line on how it went
	note TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX month_goals_month ON month_goals (month, sort_order);

-- The month's highlight: what stood out, written at or after the end of the month.
CREATE TABLE month_highlights (
	month TEXT PRIMARY KEY,
	highlight TEXT NOT NULL,
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
