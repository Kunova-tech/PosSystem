ALTER TABLE companies ADD COLUMN (
    ssm_registration_no VARCHAR(50) NOT NULL DEFAULT '',
    old_registration_no VARCHAR(50) NOT NULL DEFAULT '',
    sst_registration_no VARCHAR(50) NOT NULL DEFAULT ''
);
