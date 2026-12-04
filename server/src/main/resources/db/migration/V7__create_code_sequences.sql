CREATE TABLE code_sequences (
    company_id BIGINT NOT NULL,
    code_type VARCHAR(8) NOT NULL,
    prefix VARCHAR(13) NOT NULL DEFAULT '',
    last_number BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (company_id, code_type, prefix),
    CONSTRAINT fk_code_sequence_company FOREIGN KEY (company_id)
        REFERENCES companies (id) ON DELETE RESTRICT,
    CONSTRAINT chk_code_sequence_type CHECK (code_type IN ('CATEGORY', 'ITEM')),
    CONSTRAINT chk_code_sequence_number CHECK (last_number >= 0)
);
