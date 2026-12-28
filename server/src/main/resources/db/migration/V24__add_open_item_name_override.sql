ALTER TABLE items
    ADD COLUMN allow_name_override BOOLEAN NOT NULL DEFAULT FALSE AFTER open_item,
    ADD CONSTRAINT chk_item_name_override CHECK (
        allow_name_override IN (0, 1) AND (allow_name_override = FALSE OR open_item = TRUE)
    );
