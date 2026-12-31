-- Category is a shared item field. Company listings only control availability and prices.
ALTER TABLE item_catalogs DROP FOREIGN KEY fk_item_catalogs_category;
ALTER TABLE item_catalogs DROP COLUMN category_id;
