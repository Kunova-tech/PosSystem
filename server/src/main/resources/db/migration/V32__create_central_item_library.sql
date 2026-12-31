-- A catalog for managing original products. Existing catalog IDs remain the storage scope
-- for legacy item classes and their composite foreign keys.
ALTER TABLE pos_catalogs DROP CHECK chk_pos_catalog_owner;
ALTER TABLE pos_catalogs
    ADD COLUMN central_marker TINYINT NULL,
    ADD UNIQUE KEY uk_pos_catalog_central (central_marker),
    ADD CONSTRAINT chk_pos_catalog_owner CHECK (
        (company_id IS NOT NULL AND group_id IS NULL AND central_marker IS NULL)
        OR (company_id IS NULL AND group_id IS NOT NULL AND central_marker IS NULL)
        OR (company_id IS NULL AND group_id IS NULL AND central_marker IS NOT NULL AND central_marker = 1)
    );
INSERT INTO pos_catalogs (central_marker) VALUES (1);

UPDATE item_catalogs listing
JOIN items item ON item.id = listing.item_id
SET listing.sale_status = item.status
WHERE listing.sale_status IS NULL;

INSERT INTO item_catalogs (catalog_id, item_id, enabled)
SELECT central_catalog.id, item.id, TRUE
FROM items item CROSS JOIN pos_catalogs central_catalog
WHERE central_catalog.central_marker = 1 AND item.deleted_at IS NULL;

INSERT INTO item_prices (catalog_id, item_id, price_name, selling_price, is_default)
SELECT central_catalog.id, price.item_id, price.price_name, price.selling_price, price.is_default
FROM item_prices price
JOIN items item ON item.id = price.item_id AND item.catalog_id = price.catalog_id AND item.deleted_at IS NULL
CROSS JOIN pos_catalogs central_catalog
WHERE central_catalog.central_marker = 1;
