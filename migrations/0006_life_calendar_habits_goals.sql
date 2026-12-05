-- Life: calendar, habits and goals, in the same database as the finance data.
-- Dates written as YYYY-MM-DD are local calendar dates in settings.timezone.
-- Streaks and goal progress are computed when read, never stored.

-- Profile values shared by every domain.
CREATE TABLE settings (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES ('timezone', 'Europe/Amsterdam'), ('week_start', 'monday');

CREATE TABLE goals (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	-- motivation, shown to the AI
	why TEXT,
	area TEXT NOT NULL DEFAULT 'other'
		CHECK (area IN ('health','fitness','sleep','nutrition','finance','learning','work','relationships','other')),
	horizon TEXT NOT NULL DEFAULT 'quarter'
		CHECK (horizon IN ('week','month','quarter','year','someday')),
	-- a yearly goal can hold quarterly goals
	parent_id TEXT REFERENCES goals (id) ON DELETE SET NULL,
	-- how progress is measured
	metric TEXT NOT NULL DEFAULT 'none'
		CHECK (metric IN ('none','manual','habits','finance')),
	direction TEXT CHECK (direction IN ('at_least','at_most')),
	baseline_value REAL,
	target_value REAL,
	-- 'km', 'EUR', 'books', '%'
	unit TEXT,
	-- manual goals: 'latest' check-in (weight) or the 'sum' of check-ins (km run)
	aggregate TEXT NOT NULL DEFAULT 'latest' CHECK (aggregate IN ('latest','sum')),
	-- JSON, metric = 'finance' only: { measure, category?, merchant?, per }
	finance_rule TEXT,
	start_date TEXT NOT NULL,
	-- NULL = no deadline
	target_date TEXT,
	status TEXT NOT NULL DEFAULT 'active'
		CHECK (status IN ('active','paused','achieved','dropped')),
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	-- when achieved or dropped
	closed_at TEXT
);
CREATE INDEX goals_status ON goals (status, target_date);

-- Manual progress entries: 'ran 12 km', 'weight 78.4'.
CREATE TABLE goal_checkins (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	goal_id TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
	date TEXT NOT NULL,
	-- NULL = a note without a number
	value REAL,
	note TEXT,
	source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','ai','import')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX goal_checkins_goal ON goal_checkins (goal_id, date);

CREATE TABLE habits (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	-- build: do it (gym). avoid: stay clean (no sugar).
	kind TEXT NOT NULL CHECK (kind IN ('build','avoid')),
	goal_id TEXT REFERENCES goals (id) ON DELETE SET NULL,
	area TEXT NOT NULL DEFAULT 'other',
	-- when the habit is due
	schedule TEXT NOT NULL DEFAULT 'daily'
		CHECK (schedule IN ('daily','weekdays','per_week')),
	-- bitmask Mon=1 Tue=2 Wed=4 Thu=8 Fri=16 Sat=32 Sun=64, schedule = 'weekdays'
	weekdays INTEGER,
	-- 1 to 7, schedule = 'per_week'
	per_week INTEGER,
	-- '8 glasses' = 8; a plain tick = 1
	target_count INTEGER NOT NULL DEFAULT 1,
	unit TEXT,
	-- days before this are not counted
	start_date TEXT NOT NULL,
	-- hidden, history kept
	archived_at TEXT,
	color TEXT,
	-- lucide icon name
	icon TEXT,
	sort_order INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per habit per local day. No row = not logged.
-- build: done = did it. avoid: done = stayed clean, missed = slipped.
-- skipped = excused (sick, travel): neither breaks nor extends a streak.
CREATE TABLE habit_logs (
	habit_id TEXT NOT NULL REFERENCES habits (id) ON DELETE CASCADE,
	date TEXT NOT NULL,
	status TEXT NOT NULL CHECK (status IN ('done','missed','skipped')),
	-- toward target_count
	count INTEGER NOT NULL DEFAULT 1,
	note TEXT,
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	PRIMARY KEY (habit_id, date)
);
CREATE INDEX habit_logs_date ON habit_logs (date);

-- Calendars imported read-only from an iCal feed (Google's "secret address
-- in iCal format").
CREATE TABLE calendar_sources (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'ics' CHECK (kind IN ('ics')),
	url TEXT NOT NULL,
	color TEXT,
	enabled INTEGER NOT NULL DEFAULT 1,
	last_synced_at TEXT,
	last_error TEXT,
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE events (
	id TEXT PRIMARY KEY,
	title TEXT NOT NULL,
	notes TEXT,
	location TEXT,
	all_day INTEGER NOT NULL DEFAULT 0,
	-- timed: UTC instants (ISO). all-day: local dates, end exclusive.
	start TEXT NOT NULL,
	end TEXT NOT NULL,
	-- zone the event was created in; repeats keep their wall-clock time in it
	timezone TEXT NOT NULL,
	-- RFC 5545 RRULE value without the 'RRULE:' prefix; NULL = one-off
	rrule TEXT,
	area TEXT,
	goal_id TEXT REFERENCES goals (id) ON DELETE SET NULL,
	-- a time block for a habit
	habit_id TEXT REFERENCES habits (id) ON DELETE SET NULL,
	color TEXT,
	-- app = made here (editable); ics = imported (read-only)
	source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app','ics')),
	source_id TEXT REFERENCES calendar_sources (id) ON DELETE CASCADE,
	-- id in the imported calendar (iCal UID)
	external_id TEXT,
	-- 'ai' when the chat created or last changed it
	created_by TEXT NOT NULL DEFAULT 'user' CHECK (created_by IN ('user','ai','import')),
	created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX events_start ON events (start);
CREATE INDEX events_recurring ON events (rrule) WHERE rrule IS NOT NULL;
CREATE UNIQUE INDEX events_external ON events (source_id, external_id) WHERE external_id IS NOT NULL;

-- One occurrence of a repeating event moved, changed or cancelled.
CREATE TABLE event_exceptions (
	event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
	-- local date of the original occurrence
	occurrence_date TEXT NOT NULL,
	cancelled INTEGER NOT NULL DEFAULT 0,
	-- JSON: any of title, start, end, location, notes, all_day
	override TEXT,
	PRIMARY KEY (event_id, occurrence_date)
);
