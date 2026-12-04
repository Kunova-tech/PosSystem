ALTER TABLE items
    ADD COLUMN name VARCHAR(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL AFTER code,
    ADD COLUMN item_quantity DECIMAL(14, 3) NOT NULL DEFAULT 0 AFTER uom_code;

-- Existing descriptions may be duplicated. Use unique initial names without
-- changing those descriptions; users can rename existing items afterwards.
UPDATE items SET name = CONCAT(code, ' [', id, ']');

ALTER TABLE items
    MODIFY COLUMN name VARCHAR(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
    -- Both active and inactive items reserve their names until soft deletion.
    ADD COLUMN name_live_marker TINYINT GENERATED ALWAYS AS (
        CASE WHEN deleted_at IS NULL THEN 1 ELSE NULL END
    ) VIRTUAL,
    ADD UNIQUE KEY uk_item_company_name (company_id, name, name_live_marker),
    ADD CONSTRAINT chk_item_name CHECK (CHAR_LENGTH(TRIM(name)) > 0),
    ADD CONSTRAINT chk_item_quantity CHECK (item_quantity >= 0);
