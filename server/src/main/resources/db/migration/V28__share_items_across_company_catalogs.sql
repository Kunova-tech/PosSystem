CREATE TABLE item_catalogs (
    catalog_id BIGINT NOT NULL,
    item_id BIGINT NOT NULL,
    category_id BIGINT NULL,
    revision BIGINT NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (catalog_id, item_id),
    KEY idx_item_catalogs_item (item_id, catalog_id),
    CONSTRAINT fk_item_catalogs_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id),
    CONSTRAINT fk_item_catalogs_item FOREIGN KEY (item_id) REFERENCES items(id),
    CONSTRAINT fk_item_catalogs_category FOREIGN KEY (catalog_id, category_id)
        REFERENCES categories(catalog_id, id)
);

INSERT INTO item_catalogs (catalog_id, item_id, category_id)
SELECT catalog_id, id, category_id FROM items;

ALTER TABLE item_prices
    DROP FOREIGN KEY fk_item_price_catalog_item;

ALTER TABLE item_prices
    ADD CONSTRAINT fk_item_price_listing FOREIGN KEY (catalog_id, item_id)
        REFERENCES item_catalogs(catalog_id, item_id);
