-- NULL means the original request predates this marker. The current menu cannot
-- tell us which fields the cashier supplied when that order was created.
ALTER TABLE pos_order_units
    ADD COLUMN open_item_fields VARCHAR(16) NULL
        CONSTRAINT chk_order_unit_open_item_fields
        CHECK (open_item_fields IN ('NONE', 'PRICE_ONLY', 'NAME_AND_PRICE'));
