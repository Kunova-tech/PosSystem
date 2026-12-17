CREATE TABLE dining_tables (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 catalog_id BIGINT NOT NULL,
 name VARCHAR(80) NOT NULL,
 seats INT NOT NULL,
 status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE',
 UNIQUE KEY uk_dining_table_name (catalog_id, name),
 CONSTRAINT fk_dining_table_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id)
);
