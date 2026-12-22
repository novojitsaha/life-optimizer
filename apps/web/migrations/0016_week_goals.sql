-- Weekly goals: a short list of things to get done each week. A weekly goal can
-- be a step towards one of the month's goals.
CREATE TABLE week_goals (
	id TEXT PRIMARY KEY,
	-- the Monday inside the week (YYYY-MM-DD), also when weeks start on Sunday,
	-- so changing that setting never moves a goal to another week
	week TEXT NOT NULL,
	title TEXT NOT NULL,
	area TEXT NOT NULL DEFAULT 'other'
		CHECK (area IN ('health','fitness','sleep','nutrition','finance','learning','work','relationships','other')),
	month_goal_id TEXT REFERENCES month_goals (id) ON DELETE SET NULL,
	-- set when ticked off, NULL while open
	done_at TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX week_goals_week ON week_goals (week, sort_order);
CREATE INDEX week_goals_month_goal ON week_goals (month_goal_id);
