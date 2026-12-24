ALTER TABLE pos_order_units DROP CONSTRAINT chk_unit_payment;
ALTER TABLE pos_order_units ADD CONSTRAINT chk_unit_payment CHECK (payment_status IN ('UNPAID', 'PAID', 'VOIDED'));
