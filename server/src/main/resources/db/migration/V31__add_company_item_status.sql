ALTER TABLE item_catalogs
    ADD COLUMN sale_status VARCHAR(8) NULL,
    ADD CONSTRAINT chk_item_catalog_sale_status CHECK (sale_status IN ('ACTIVE', 'INACTIVE'));

UPDATE item_catalogs listing
JOIN pos_catalogs catalog ON catalog.id = listing.catalog_id AND catalog.company_id IS NOT NULL
JOIN items item ON item.id = listing.item_id
SET listing.sale_status = item.status;
