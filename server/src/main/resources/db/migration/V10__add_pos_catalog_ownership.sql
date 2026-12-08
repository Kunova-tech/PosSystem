-- 1. Each catalog belongs to exactly one company or group.
CREATE TABLE pos_catalogs (
    id BIGINT NOT NULL AUTO_INCREMENT,
    company_id BIGINT NULL,
    group_id BIGINT NULL,

    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uk_pos_catalog_company (company_id),
    UNIQUE KEY uk_pos_catalog_group (group_id),

    CONSTRAINT fk_pos_catalog_company
        FOREIGN KEY (company_id)
        REFERENCES companies (id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_pos_catalog_group
        FOREIGN KEY (group_id)
        REFERENCES company_groups (id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_pos_catalog_owner
        CHECK (
            (company_id IS NOT NULL AND group_id IS NULL)
            OR
            (company_id IS NULL AND group_id IS NOT NULL)
        )
);

-- Include inactive owners so existing data retains its ownership.
INSERT INTO pos_catalogs (company_id)
SELECT id
FROM companies;

INSERT INTO pos_catalogs (group_id)
SELECT id
FROM company_groups;


-- 2. Add the new ownership column.
ALTER TABLE categories
    ADD COLUMN catalog_id BIGINT NULL AFTER id;

ALTER TABLE items
    ADD COLUMN catalog_id BIGINT NULL AFTER id;

ALTER TABLE item_prices
    ADD COLUMN catalog_id BIGINT NULL AFTER id;


-- 3. Map existing records to their company's catalog.
-- Preserve their existing updated_at timestamps.
UPDATE categories AS category
JOIN pos_catalogs AS catalog
    ON catalog.company_id = category.company_id
SET category.catalog_id = catalog.id,
    category.updated_at = category.updated_at;

UPDATE items AS item
JOIN pos_catalogs AS catalog
    ON catalog.company_id = item.company_id
SET item.catalog_id = catalog.id,
    item.updated_at = item.updated_at;

UPDATE item_prices AS price
JOIN pos_catalogs AS catalog
    ON catalog.company_id = price.company_id
SET price.catalog_id = catalog.id,
    price.updated_at = price.updated_at;


-- 4. Require catalog ownership and add catalog-scoped indexes.
ALTER TABLE categories
    MODIFY COLUMN catalog_id BIGINT NOT NULL,

    ADD UNIQUE KEY uk_category_catalog_id (catalog_id, id),
    ADD UNIQUE KEY uk_category_catalog_code (catalog_id, code),

    ADD INDEX idx_category_catalog_parent_order (
        catalog_id, parent_id, display_order, id
    ),

    ADD CONSTRAINT fk_category_catalog
        FOREIGN KEY (catalog_id)
        REFERENCES pos_catalogs (id)
        ON DELETE RESTRICT;

ALTER TABLE items
    MODIFY COLUMN catalog_id BIGINT NOT NULL,

    ADD UNIQUE KEY uk_item_catalog_id (catalog_id, id),
    ADD UNIQUE KEY uk_item_catalog_code (catalog_id, code),

    -- Active and inactive items reserve names until soft deletion.
    ADD UNIQUE KEY uk_item_catalog_name (
        catalog_id, name, name_live_marker
    ),

    ADD INDEX idx_item_catalog_category (catalog_id, category_id),
    ADD INDEX idx_item_catalog_barcode (catalog_id, barcode),
    ADD INDEX idx_item_catalog_deleted (catalog_id, deleted_at),

    ADD CONSTRAINT fk_item_catalog
        FOREIGN KEY (catalog_id)
        REFERENCES pos_catalogs (id)
        ON DELETE RESTRICT;

ALTER TABLE item_prices
    MODIFY COLUMN catalog_id BIGINT NOT NULL,

    ADD UNIQUE KEY uk_item_price_catalog_name (
        catalog_id, item_id, price_name
    ),

    ADD UNIQUE KEY uk_item_price_catalog_default (
        catalog_id, item_id, default_marker
    );


-- 5. Enforce relationships within the same catalog.
ALTER TABLE categories
    ADD CONSTRAINT fk_category_catalog_parent
        FOREIGN KEY (catalog_id, parent_id)
        REFERENCES categories (catalog_id, id)
        ON DELETE RESTRICT;

ALTER TABLE items
    ADD CONSTRAINT fk_item_catalog_category
        FOREIGN KEY (catalog_id, category_id)
        REFERENCES categories (catalog_id, id)
        ON DELETE RESTRICT;

ALTER TABLE item_prices
    ADD CONSTRAINT fk_item_price_catalog_item
        FOREIGN KEY (catalog_id, item_id)
        REFERENCES items (catalog_id, id)
        ON DELETE RESTRICT;


-- 6. Remove old relationships, starting with child tables.
ALTER TABLE item_prices
    DROP FOREIGN KEY fk_item_price_item;

ALTER TABLE items
    DROP FOREIGN KEY fk_item_category,
    DROP FOREIGN KEY fk_item_company;

ALTER TABLE categories
    DROP FOREIGN KEY fk_category_parent;


-- Some existing databases may have this manually added constraint.
-- It is not present in the repository's original category migration.
SET @drop_category_company_fk = IF(
    EXISTS (
        SELECT 1
        FROM information_schema.TABLE_CONSTRAINTS
        WHERE CONSTRAINT_SCHEMA = DATABASE()
          AND TABLE_NAME = 'categories'
          AND CONSTRAINT_NAME = 'fk_category_company'
          AND CONSTRAINT_TYPE = 'FOREIGN KEY'
    ),
    'ALTER TABLE categories DROP FOREIGN KEY fk_category_company',
    'SELECT 1'
);

PREPARE drop_category_company_fk FROM @drop_category_company_fk;
EXECUTE drop_category_company_fk;
DEALLOCATE PREPARE drop_category_company_fk;


-- 7. Remove the old ownership indexes and columns.
ALTER TABLE item_prices
    DROP INDEX uk_item_price_name,
    DROP INDEX uk_item_default_price,
    DROP COLUMN company_id;

ALTER TABLE items
    DROP INDEX uk_item_company_id,
    DROP INDEX uk_item_company_code,
    DROP INDEX uk_item_company_name,
    DROP INDEX idx_item_category,
    DROP INDEX idx_item_barcode,
    DROP INDEX idx_item_company_deleted,
    DROP COLUMN company_id;

ALTER TABLE categories
    DROP INDEX uk_category_company_id,
    DROP INDEX uk_category_company_code,
    DROP INDEX idx_category_parent_order,
    DROP COLUMN company_id;