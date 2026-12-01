INSERT INTO company_groups (id, code, name)
VALUES
    (1, 'KUNZZ', 'KUNZZ HOLDINGS SDN BHD'),
    (2, 'TOKYO-CUISINE', 'TOKYO JAPANESE CUISINE SDN BHD');

INSERT INTO companies (id, group_id, code, name)
VALUES
    (1, 1, 'RETAIL', 'Acme Retail'),
    (2, 1, 'WHOLESALE', 'Acme Wholesale'),
    (3, 2, 'J1', 'J1 (MIDVALLEY)'),
    (4, 2, 'J2', 'J2 (PARADIGM MALL)'),
    (5, NULL, 'TOKYO-I', 'TOKYO IZAKAYA SDN BHD');