-- Independent POS identities and exact catalog access; no terminal or feature roles.
CREATE TABLE pos_accounts (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 created_catalog_id BIGINT NOT NULL,
 username VARCHAR(80) NOT NULL,
 display_name VARCHAR(80) NOT NULL,
 password_hash VARCHAR(100) NOT NULL,
 status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE',
 note VARCHAR(500) NOT NULL DEFAULT '',
 UNIQUE KEY uk_pos_account_username (username),
 CONSTRAINT fk_pos_account_catalog FOREIGN KEY (created_catalog_id) REFERENCES pos_catalogs(id)
);
CREATE TABLE pos_account_catalogs (
 account_id BIGINT NOT NULL,
 catalog_id BIGINT NOT NULL,
 status VARCHAR(8) NOT NULL DEFAULT 'ACTIVE',
 PRIMARY KEY (account_id, catalog_id),
 CONSTRAINT fk_pos_account_catalog_grant_account FOREIGN KEY (account_id) REFERENCES pos_accounts(id) ON DELETE CASCADE,
 CONSTRAINT fk_pos_account_catalog_grant_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id)
);
CREATE TABLE pos_sessions (
 token_hash CHAR(64) NOT NULL PRIMARY KEY,
 csrf_hash CHAR(64) NOT NULL,
 account_id BIGINT NOT NULL,
 catalog_id BIGINT NOT NULL,
 expires_at TIMESTAMP NOT NULL,
 CONSTRAINT fk_pos_session_account FOREIGN KEY (account_id) REFERENCES pos_accounts(id) ON DELETE CASCADE,
 CONSTRAINT fk_pos_session_catalog FOREIGN KEY (catalog_id) REFERENCES pos_catalogs(id)
);
CREATE TABLE pos_access_audit (
 id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
 account_id BIGINT NOT NULL,
 catalog_id BIGINT NULL,
 action VARCHAR(60) NOT NULL,
 occurred_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
