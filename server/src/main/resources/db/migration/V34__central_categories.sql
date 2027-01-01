-- Keep every category ID and all existing product and parent references.
-- Disambiguate repeated local codes without merging unrelated categories.
UPDATE categories c
JOIN (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY code ORDER BY id) AS position_in_code
    FROM categories
) ranked ON ranked.id = c.id
SET c.code = CONCAT(LEFT(c.code, 29), '-', c.id)
WHERE ranked.position_in_code > 1;

UPDATE categories c
JOIN pos_catalogs central ON central.central_marker = 1
SET c.catalog_id = central.id;
