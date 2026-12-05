-- Changes the chat made (calendar events, habit ticks), with what was there
-- before, so each one can be undone from the chat.
CREATE TABLE ai_actions (
	id TEXT PRIMARY KEY,
	conversation_id TEXT,
	-- create_event | update_event | delete_event | log_habit
	tool TEXT NOT NULL,
	-- short human description: 'Added "Dinner with Sam" on Fri 5 Dec 19:30'
	summary TEXT NOT NULL,
	-- JSON: the state before the change (event rows + exceptions, or the habit log)
	before TEXT NOT NULL,
	-- JSON: ids created by the change
	created TEXT NOT NULL DEFAULT '[]',
	undone_at TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX ai_actions_conversation ON ai_actions (conversation_id, created_at);
