ALTER TABLE items
    ADD COLUMN product_mode VARCHAR(20) NOT NULL DEFAULT 'ITEM',
    ADD CONSTRAINT chk_item_product_mode
        CHECK (product_mode IN ('ITEM', 'CHOOSER', 'COMBO'));

CREATE TABLE item_classes (
    id BIGINT NOT NULL AUTO_INCREMENT,
    catalog_id BIGINT NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    class_type VARCHAR(20) NOT NULL,
    description VARCHAR(255) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    deleted_at DATETIME NULL,

    PRIMARY KEY (id),
    UNIQUE KEY uk_item_class_catalog_id (catalog_id, id),
    -- Soft-deleted classes continue to reserve their codes, like items.
    UNIQUE KEY uk_item_class_catalog_code (catalog_id, code),
    KEY idx_item_class_catalog_deleted (catalog_id, deleted_at, code),

    CONSTRAINT fk_item_class_catalog
        FOREIGN KEY (catalog_id) REFERENCES pos_catalogs (id) ON DELETE RESTRICT,
    CONSTRAINT chk_item_class_code CHECK (CHAR_LENGTH(TRIM(code)) > 0),
    CONSTRAINT chk_item_class_name CHECK (CHAR_LENGTH(TRIM(name)) > 0),
    CONSTRAINT chk_item_class_type CHECK (class_type IN ('ITEM', 'REMARK')),
    CONSTRAINT chk_item_class_status CHECK (status IN ('ACTIVE', 'INACTIVE')),
    CONSTRAINT chk_item_class_deleted CHECK (deleted_at IS NULL OR status = 'INACTIVE')
);

CREATE TABLE item_class_options (
    id BIGINT NOT NULL AUTO_INCREMENT,
    catalog_id BIGINT NOT NULL,
    class_id BIGINT NOT NULL,
    item_id BIGINT NULL,
    remark_text VARCHAR(150) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
    additional_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    display_order INT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uk_item_class_option_item (catalog_id, class_id, item_id),
    UNIQUE KEY uk_item_class_option_remark (catalog_id, class_id, remark_text),
    KEY idx_item_class_option_order (catalog_id, class_id, display_order, id),
    KEY idx_item_class_option_reference (catalog_id, item_id, class_id),

    CONSTRAINT fk_item_class_option_class
        FOREIGN KEY (catalog_id, class_id) REFERENCES item_classes (catalog_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_item_class_option_item
        FOREIGN KEY (catalog_id, item_id) REFERENCES items (catalog_id, id)
        ON DELETE RESTRICT,
    -- The service also checks the parent class type and referenced item mode.
    CONSTRAINT chk_item_class_option_source CHECK (
        (item_id IS NOT NULL AND remark_text IS NULL)
        OR (item_id IS NULL AND remark_text IS NOT NULL
            AND CHAR_LENGTH(TRIM(remark_text)) > 0
            AND CHAR_LENGTH(remark_text) = CHAR_LENGTH(TRIM(remark_text)))
    ),
    CONSTRAINT chk_item_class_option_price CHECK (additional_price >= 0),
    CONSTRAINT chk_item_class_option_order CHECK (display_order >= 0),
    CONSTRAINT chk_item_class_option_status CHECK (status IN ('ACTIVE', 'INACTIVE'))
);

CREATE TABLE item_class_assignments (
    id BIGINT NOT NULL AUTO_INCREMENT,
    catalog_id BIGINT NOT NULL,
    item_id BIGINT NOT NULL,
    class_id BIGINT NOT NULL,
    min_selection INT NOT NULL,
    max_selection INT NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    pricing_mode VARCHAR(30) NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),
    UNIQUE KEY uk_item_class_assignment (catalog_id, item_id, class_id),
    KEY idx_item_class_assignment_order (catalog_id, item_id, display_order, id),
    KEY idx_item_class_assignment_class (catalog_id, class_id, item_id),

    CONSTRAINT fk_item_class_assignment_item
        FOREIGN KEY (catalog_id, item_id) REFERENCES items (catalog_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT fk_item_class_assignment_class
        FOREIGN KEY (catalog_id, class_id) REFERENCES item_classes (catalog_id, id)
        ON DELETE RESTRICT,
    CONSTRAINT chk_item_class_assignment_selection CHECK (
        min_selection >= 0 AND max_selection >= 1 AND max_selection >= min_selection
    ),
    CONSTRAINT chk_item_class_assignment_order CHECK (display_order >= 0),
    CONSTRAINT chk_item_class_assignment_pricing CHECK (
        pricing_mode IN ('ITEM_PRICE', 'ADDITIONAL_PRICE', 'INCLUDED')
    ),
    CONSTRAINT chk_item_class_assignment_chooser CHECK (
        pricing_mode <> 'ITEM_PRICE' OR (min_selection = 1 AND max_selection = 1)
    )
);
