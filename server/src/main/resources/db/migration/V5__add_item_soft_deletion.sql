ALTER TABLE items
    ADD COLUMN deleted_at DATETIME NULL DEFAULT NULL,
    ADD INDEX idx_item_company_deleted (company_id, deleted_at);