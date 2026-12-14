-- The uploaded receipt (photo or PDF) in R2.
ALTER TABLE receipts ADD COLUMN r2_key TEXT;

-- What a logged meal took from the pantry (JSON [{ ingredient_id, grams }]), so removing the log puts it back.
ALTER TABLE meal_logs ADD COLUMN pantry_used TEXT;
