-- Keep existing stable IDs and their relationships intact. These numeric
-- sequences are the human-facing order and portion numbers.
ALTER TABLE pos_orders
    ADD COLUMN order_number BIGINT NOT NULL AUTO_INCREMENT UNIQUE;

ALTER TABLE pos_order_units
    ADD COLUMN unit_number BIGINT NOT NULL AUTO_INCREMENT UNIQUE;
