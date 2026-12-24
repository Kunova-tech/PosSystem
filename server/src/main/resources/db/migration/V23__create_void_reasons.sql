CREATE TABLE pos_void_reasons (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    reason VARCHAR(500) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_void_reason (catalog_id, reason),
    CONSTRAINT fk_void_reason_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id)
);
