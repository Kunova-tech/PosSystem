ALTER TABLE dining_tables ADD COLUMN shape VARCHAR(8) NOT NULL DEFAULT 'SQUARE';
ALTER TABLE dining_tables ADD CONSTRAINT chk_dining_table_shape CHECK (shape IN ('ROUND', 'SQUARE'));
