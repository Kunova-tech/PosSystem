CREATE TABLE pos_order_daily_sequences (
    order_date DATE NOT NULL PRIMARY KEY,
    last_sequence INT NOT NULL,
    CONSTRAINT chk_daily_sequence CHECK (last_sequence BETWEEN 0 AND 9999)
);

ALTER TABLE pos_orders ADD COLUMN order_code VARCHAR(12) NULL;

-- Preserve historical orders and generate their display numbers chronologically.
CREATE TABLE pos_order_number_backfill (
    order_id VARCHAR(36) NOT NULL PRIMARY KEY,
    order_date DATE NOT NULL,
    day_number INT NOT NULL,
    CONSTRAINT chk_backfill_sequence CHECK (day_number BETWEEN 1 AND 9999)
);
INSERT INTO pos_order_number_backfill (order_id, order_date, day_number)
SELECT id, CAST(created_at AS DATE),
       ROW_NUMBER() OVER (PARTITION BY CAST(created_at AS DATE) ORDER BY order_number)
FROM pos_orders;

UPDATE pos_orders SET order_code = (
    SELECT CONCAT(REPLACE(CAST(b.order_date AS CHAR(10)), '-', ''), LPAD(b.day_number, 4, '0'))
    FROM pos_order_number_backfill b WHERE b.order_id = pos_orders.id
);
INSERT INTO pos_order_daily_sequences (order_date, last_sequence)
SELECT order_date, MAX(day_number) FROM pos_order_number_backfill GROUP BY order_date;

ALTER TABLE pos_orders MODIFY COLUMN order_code VARCHAR(12) NOT NULL;
CREATE UNIQUE INDEX uk_order_code ON pos_orders(order_code);
DROP TABLE pos_order_number_backfill;
