-- Content-addressed logos are shared only within a catalog. Never update a saved logo.
CREATE TABLE pos_receipt_logos (
    catalog_id BIGINT NOT NULL,
    logo_hash BINARY(32) NOT NULL,
    logo MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (catalog_id, logo_hash),
    CONSTRAINT fk_receipt_logo_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id),
    CONSTRAINT chk_receipt_logo_hash CHECK (logo_hash = UNHEX(SHA2(logo, 256)))
);

-- NULL means that no profile was captured. Existing receipts must not inherit today's profile.
ALTER TABLE pos_payments
    ADD COLUMN receipt_profile_snapshot JSON NULL,
    ADD COLUMN receipt_logo_hash BINARY(32) NULL,
    ADD KEY idx_payment_receipt_logo (catalog_id, receipt_logo_hash),
    ADD CONSTRAINT fk_payment_receipt_logo FOREIGN KEY (catalog_id, receipt_logo_hash)
        REFERENCES pos_receipt_logos(catalog_id, logo_hash),
    ADD CONSTRAINT chk_payment_receipt_profile CHECK (
        (receipt_profile_snapshot IS NULL AND receipt_logo_hash IS NULL)
        OR (receipt_profile_snapshot IS NOT NULL
            AND JSON_TYPE(receipt_profile_snapshot) = 'OBJECT'
            AND JSON_CONTAINS_PATH(receipt_profile_snapshot, 'one', '$.version') = 1
            AND JSON_CONTAINS_PATH(receipt_profile_snapshot, 'one', '$.logo') = 0)
    );
