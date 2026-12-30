ALTER TABLE dining_tables ADD UNIQUE KEY uk_table_catalog_id (catalog_id, id);

CREATE TABLE pos_table_sessions (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    table_id BIGINT NOT NULL,
    status VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at DATETIME NULL,
    version INT NOT NULL DEFAULT 0,
    -- NULL permits any number of closed visits to the same table.
    open_table_id BIGINT GENERATED ALWAYS AS (
        CASE WHEN status = 'OPEN' THEN table_id ELSE NULL END
    ) STORED,
    UNIQUE KEY uk_session_catalog (catalog_id, id),
    UNIQUE KEY uk_session_table (catalog_id, id, table_id),
    UNIQUE KEY uk_session_open_table (catalog_id, open_table_id),
    KEY idx_session_table_status (catalog_id, table_id, status),
    CONSTRAINT fk_session_table FOREIGN KEY (catalog_id, table_id)
        REFERENCES dining_tables(catalog_id, id),
    CONSTRAINT chk_session_lifetime CHECK (
        (status = 'OPEN' AND closed_at IS NULL) OR
        (status = 'CLOSED' AND closed_at IS NOT NULL AND closed_at >= opened_at)
    ),
    CONSTRAINT chk_session_version CHECK (version >= 0)
);

CREATE TABLE pos_payment_methods (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    name VARCHAR(100) NOT NULL,
    normalized_name VARCHAR(100) GENERATED ALWAYS AS (LOWER(TRIM(name))) STORED,
    method_type VARCHAR(8) NOT NULL,
    display_order INT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_method_catalog (catalog_id, id),
    UNIQUE KEY uk_method_name (catalog_id, normalized_name),
    KEY idx_method_display (catalog_id, active, display_order, id),
    CONSTRAINT fk_method_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id),
    CONSTRAINT chk_method_name CHECK (CHAR_LENGTH(TRIM(name)) > 0),
    CONSTRAINT chk_method_type CHECK (method_type IN ('CASH', 'CARD', 'QR', 'OTHER')),
    CONSTRAINT chk_method_order CHECK (display_order >= 1),
    CONSTRAINT chk_method_active CHECK (active IN (0, 1))
);

INSERT INTO pos_payment_methods (catalog_id, name, method_type, display_order)
SELECT id, 'Cash', 'CASH', 1 FROM pos_catalogs
UNION ALL SELECT id, 'Card', 'CARD', 2 FROM pos_catalogs
UNION ALL SELECT id, 'DuitNow QR', 'QR', 3 FROM pos_catalogs;

CREATE TABLE pos_receipt_daily_sequences (
    catalog_id BIGINT NOT NULL,
    receipt_date DATE NOT NULL,
    last_sequence INT NOT NULL,
    PRIMARY KEY (catalog_id, receipt_date),
    CONSTRAINT fk_receipt_sequence_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id),
    CONSTRAINT chk_receipt_sequence CHECK (last_sequence BETWEEN 0 AND 9999)
);

-- Only completed checkouts are persisted. The same request key must replay
-- the original receipt only when the submitted intent also matches.
CREATE TABLE pos_payments (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    session_id VARCHAR(36) NOT NULL,
    request_key VARCHAR(36) NOT NULL,
    request_fingerprint CHAR(64) NOT NULL,
    receipt_number VARCHAR(13) NOT NULL,
    total_amount DECIMAL(16,2) NOT NULL,
    table_name VARCHAR(80) NOT NULL,
    merchant_name VARCHAR(255) NOT NULL,
    cashier_id VARCHAR(100) NULL,
    cashier_name VARCHAR(150) NOT NULL,
    zero_amount_reason VARCHAR(255) NULL,
    paid_at DATETIME NOT NULL,
    UNIQUE KEY uk_payment_catalog (catalog_id, id),
    UNIQUE KEY uk_payment_session (catalog_id, session_id, id),
    UNIQUE KEY uk_payment_request (catalog_id, request_key),
    UNIQUE KEY uk_payment_receipt (catalog_id, receipt_number),
    KEY idx_payment_history (catalog_id, paid_at, id),
    CONSTRAINT fk_payment_session FOREIGN KEY (catalog_id, session_id)
        REFERENCES pos_table_sessions(catalog_id, id),
    CONSTRAINT chk_payment_receipt CHECK (receipt_number REGEXP '^R[0-9]{12}$'),
    CONSTRAINT chk_payment_fingerprint CHECK (CHAR_LENGTH(request_fingerprint) = 64),
    CONSTRAINT chk_payment_total CHECK (
        (total_amount > 0 AND zero_amount_reason IS NULL) OR
        (total_amount = 0 AND zero_amount_reason IS NOT NULL AND CHAR_LENGTH(TRIM(zero_amount_reason)) > 0)
    )
);

CREATE TABLE pos_payment_tenders (
    id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    catalog_id BIGINT NOT NULL,
    payment_id VARCHAR(36) NOT NULL,
    payment_method_id BIGINT NOT NULL,
    method_name VARCHAR(100) NOT NULL,
    method_type VARCHAR(8) NOT NULL,
    applied_amount DECIMAL(16,2) NOT NULL,
    received_amount DECIMAL(16,2) NOT NULL,
    display_order INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uk_tender_position (catalog_id, payment_id, display_order),
    KEY idx_tender_method (catalog_id, payment_method_id, payment_id),
    CONSTRAINT fk_tender_payment FOREIGN KEY (catalog_id, payment_id)
        REFERENCES pos_payments(catalog_id, id),
    CONSTRAINT fk_tender_method FOREIGN KEY (catalog_id, payment_method_id)
        REFERENCES pos_payment_methods(catalog_id, id),
    CONSTRAINT chk_tender_order CHECK (display_order >= 1),
    CONSTRAINT chk_tender_type CHECK (method_type IN ('CASH', 'CARD', 'QR', 'OTHER')),
    CONSTRAINT chk_tender_amount CHECK (
        applied_amount > 0 AND received_amount >= applied_amount AND
        (method_type = 'CASH' OR received_amount = applied_amount)
    )
);

ALTER TABLE pos_order_units
    ADD COLUMN session_id VARCHAR(36) NULL,
    ADD COLUMN payment_id VARCHAR(36) NULL,
    ADD KEY idx_unit_session_status (catalog_id, session_id, payment_status),
    ADD KEY idx_unit_payment (catalog_id, payment_id),
    ADD CONSTRAINT fk_unit_session_table FOREIGN KEY (catalog_id, session_id, table_id)
        REFERENCES pos_table_sessions(catalog_id, id, table_id),
    ADD CONSTRAINT fk_unit_payment FOREIGN KEY (catalog_id, session_id, payment_id)
        REFERENCES pos_payments(catalog_id, session_id, id),
    ADD CONSTRAINT chk_unit_settlement CHECK (
        (session_id IS NULL AND payment_id IS NULL) OR
        (session_id IS NOT NULL AND (
            (payment_status = 'PAID' AND payment_id IS NOT NULL) OR
            (payment_status IN ('UNPAID', 'VOIDED') AND payment_id IS NULL)
        ))
    );
