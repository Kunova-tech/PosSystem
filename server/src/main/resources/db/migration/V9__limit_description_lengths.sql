-- Preserve the first 255 characters of existing values before narrowing the columns.
UPDATE categories
SET description = LEFT(description, 255)
WHERE CHAR_LENGTH(description) > 255;

UPDATE items
SET long_description = LEFT(long_description, 255)
WHERE CHAR_LENGTH(long_description) > 255;

ALTER TABLE categories
    MODIFY COLUMN description VARCHAR(255) NULL;

ALTER TABLE items
    MODIFY COLUMN long_description VARCHAR(255) NULL;
