CREATE TABLE category_catalogs (
    category_id BIGINT NOT NULL,
    catalog_id BIGINT NOT NULL,
    PRIMARY KEY (category_id, catalog_id),
    KEY idx_category_catalogs_catalog (catalog_id, category_id),
    CONSTRAINT fk_category_catalogs_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE CASCADE,
    CONSTRAINT fk_category_catalogs_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs (id)
);

-- The owner stays on the category. A shared parent or item category can cross catalog boundaries.
ALTER TABLE categories ADD CONSTRAINT fk_category_shared_parent
    FOREIGN KEY (parent_id) REFERENCES categories (id) ON DELETE RESTRICT;
ALTER TABLE items ADD CONSTRAINT fk_item_shared_category
    FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE RESTRICT;
ALTER TABLE categories DROP FOREIGN KEY fk_category_catalog_parent;
ALTER TABLE items DROP FOREIGN KEY fk_item_catalog_category;

CREATE TABLE category_sharing_lock (id INT PRIMARY KEY);
INSERT INTO category_sharing_lock (id) VALUES (1);
