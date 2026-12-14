-- Cook sessions: batch-cooking blocks in the calendar for a week's plan.
CREATE TABLE cook_sessions (
	id TEXT PRIMARY KEY,
	plan_id TEXT NOT NULL REFERENCES meal_plans (id) ON DELETE CASCADE,
	event_id TEXT REFERENCES events (id) ON DELETE SET NULL,
	date TEXT NOT NULL,
	-- local wall-clock start, HH:MM
	start_time TEXT NOT NULL,
	minutes INTEGER NOT NULL,
	-- JSON: [{ recipe_id, title, portions, freeze, minutes, start_offset }]
	items TEXT NOT NULL DEFAULT '[]',
	status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','done','skipped')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX cook_sessions_plan ON cook_sessions (plan_id, date);
