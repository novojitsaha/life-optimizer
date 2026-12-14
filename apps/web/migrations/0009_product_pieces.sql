-- Pieces per pack ("6 stuks", "4 x 125 g"), for items counted in pieces.
ALTER TABLE products ADD COLUMN pack_pieces REAL;
CREATE INDEX products_name ON products (name);
