-- The weekly grocery run in the calendar, made when the plan is confirmed.
ALTER TABLE meal_plans ADD COLUMN grocery_event_id TEXT REFERENCES events (id) ON DELETE SET NULL;
