CREATE TABLE menu_books (
    id CHAR(36) PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    revision BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE menu_book_items (
    book_id CHAR(36) NOT NULL,
    item_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, item_id),
    FOREIGN KEY (book_id) REFERENCES menu_books(id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items(id)
);
CREATE TABLE menu_book_outlets (
    book_id CHAR(36) NOT NULL,
    catalog_id BIGINT NOT NULL,
    PRIMARY KEY (book_id, catalog_id),
    FOREIGN KEY (book_id) REFERENCES menu_books(id) ON DELETE CASCADE,
    FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id)
);
ALTER TABLE item_catalogs ADD COLUMN menu_managed BOOLEAN NOT NULL DEFAULT FALSE;
