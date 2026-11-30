CREATE TABLE categories (
    id BIGINT NOT NULL AUTO_INCREMENT,
    company_id BIGINT NOT NULL,
    parent_id BIGINT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    description TEXT NULL,
    item_prefix VARCHAR(12) NULL,
    display_order INT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uk_category_company_id (company_id, id),
    UNIQUE KEY uk_category_company_code (company_id, code),
    KEY idx_category_parent_order (company_id, parent_id, display_order, id),
    CONSTRAINT fk_category_parent
        FOREIGN KEY(company_id, parent_id)
        REFERENCES categories (company_id, id)
        ON DELETE RESTRICT
);