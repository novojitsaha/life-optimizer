-- Which supermarket a product or grocery list is from. The old `store`
-- columns only allow 'ah' (a CHECK that SQLite can't drop without rebuilding
-- the tables, which would cascade into grocery items and pantry rows), so the
-- supermarket gets its own column. Codes are the Apify actor's: ah, jumbo, ...
ALTER TABLE products ADD COLUMN supermarket TEXT NOT NULL DEFAULT 'ah';
CREATE INDEX products_supermarket ON products (supermarket, last_seen_at);
ALTER TABLE grocery_lists ADD COLUMN supermarket TEXT NOT NULL DEFAULT 'ah';
