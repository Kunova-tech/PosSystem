CREATE TABLE items(
    id BIGINT NOT NULL AUTO_INCREMENT,
    company_id BIGINT NOT NULL,
    category_id BIGINT NULL,

    code VARCHAR(50) NOT NULL,
    description VARCHAR(150) NOT NULL,
    long_description TEXT NULL,
    short_description VARCHAR(180) NULL,
    kitchen_description VARCHAR(300) NULL,

    barcode VARCHAR(50) NULL,
    uom_code VARCHAR(20) NOT NULL,
    kitchen_queue VARCHAR(50) NULL,

    weighing_item BOOLEAN NOT NULL DEFAULT FALSE,
    lot_tracking BOOLEAN NOT NULL DEFAULT FALSE,
    open_item BOOLEAN NOT NULL DEFAULT FALSE,

    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',

    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    
    PRIMARY KEY(id),

    UNIQUE KEY uk_item_company_id (company_id, id),
    UNIQUE KEY uk_item_company_code (company_id, code),

    KEY idx_item_category (company_id, category_id),
    KEY idx_item_barcode (company_id, barcode),

    CONSTRAINT fk_item_company
        FOREIGN KEY(company_id)
        REFERENCES companies (id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_item_category
        FOREIGN KEY (company_id, category_id)
        REFERENCES categories (company_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_item_status
        CHECK (status IN ('ACTIVE', 'INACTIVE')),

    CONSTRAINT chk_item_flags
        CHECK (
            weighing_item IN (0, 1)
            AND lot_tracking IN (0, 1)
            AND open_item IN (0, 1)
        )
);

CREATE TABLE item_prices (
    id BIGINT NOT NULL AUTO_INCREMENT,
    company_id BIGINT NOT NULL,
    item_id BIGINT NOT NULL,

    price_name VARCHAR(50) NOT NULL,
    selling_price DECIMAL(12, 2) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,

    default_marker TINYINT GENERATED ALWAYS AS (
        CASE WHEN is_default = 1 THEN 1 ELSE NULL END
    ) VIRTUAL,

    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uk_item_price_name (
        company_id,
        item_id,
        price_name
    ),

    UNIQUE KEY uk_item_default_price (
        company_id,
        item_id,
        default_marker
    ),

    CONSTRAINT fk_item_price_item
        FOREIGN KEY (company_id, item_id)
        REFERENCES items (company_id, id)
        ON DELETE RESTRICT,

    CONSTRAINT chk_item_price_amount
        CHECK (selling_price >= 0),

    CONSTRAINT chk_item_price_default
        CHECK (is_default IN (0, 1))
);
