CREATE TABLE pos_orders (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    original_table_id BIGINT NOT NULL,
    request_key VARCHAR(36) NOT NULL,
    request_snapshot MEDIUMTEXT NOT NULL,
    kitchen_note VARCHAR(250) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_order_request (catalog_id, request_key),
    UNIQUE KEY uk_order_catalog (catalog_id, id),
    CONSTRAINT fk_order_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id),
    CONSTRAINT fk_order_table FOREIGN KEY (original_table_id) REFERENCES dining_tables(id)
);

-- Each row is ONE portion, never an aggregate quantity. Payments and transfers
-- can refer to this stable id without affecting the other portions in an order.
CREATE TABLE pos_order_units (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    order_id VARCHAR(36) NOT NULL,
    item_id BIGINT NOT NULL,
    item_code VARCHAR(50) NOT NULL,
    item_name VARCHAR(150) NOT NULL,
    unit_price DECIMAL(16,2) NOT NULL,
    table_id BIGINT NOT NULL,
    payment_status VARCHAR(12) NOT NULL DEFAULT 'UNPAID',
    kitchen_status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    version INT NOT NULL DEFAULT 0,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_unit_catalog (catalog_id, id),
    KEY idx_unit_table_payment (catalog_id, table_id, payment_status),
    CONSTRAINT fk_unit_order FOREIGN KEY (catalog_id, order_id) REFERENCES pos_orders(catalog_id, id),
    CONSTRAINT fk_unit_table FOREIGN KEY (table_id) REFERENCES dining_tables(id),
    CONSTRAINT chk_unit_price CHECK (unit_price >= 0),
    CONSTRAINT chk_unit_payment CHECK (payment_status IN ('UNPAID', 'PAID')),
    CONSTRAINT chk_unit_kitchen CHECK (kitchen_status IN ('PENDING', 'PREPARING', 'READY', 'SERVED'))
);

CREATE TABLE pos_order_unit_options (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    unit_id VARCHAR(36) NOT NULL,
    class_id BIGINT NOT NULL,
    option_id BIGINT NOT NULL,
    option_item_id BIGINT NULL,
    class_name VARCHAR(150) NOT NULL,
    option_name VARCHAR(150) NOT NULL,
    pricing_mode VARCHAR(24) NOT NULL,
    price DECIMAL(16,2) NOT NULL,
    UNIQUE KEY uk_unit_option (unit_id, class_id, option_id),
    CONSTRAINT fk_unit_option FOREIGN KEY (catalog_id, unit_id) REFERENCES pos_order_units(catalog_id, id)
);

CREATE TABLE pos_order_unit_transfers (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    unit_id VARCHAR(36) NOT NULL,
    from_table_id BIGINT NOT NULL,
    to_table_id BIGINT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_transfer_unit FOREIGN KEY (catalog_id, unit_id) REFERENCES pos_order_units(catalog_id, id),
    CONSTRAINT fk_transfer_from FOREIGN KEY (from_table_id) REFERENCES dining_tables(id),
    CONSTRAINT fk_transfer_to FOREIGN KEY (to_table_id) REFERENCES dining_tables(id)
);
