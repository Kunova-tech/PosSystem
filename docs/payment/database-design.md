# Payment schema proposal

## Receipt profile snapshots (V37)

[V37](../../server/src/main/resources/db/migration/V37__add_receipt_profile_snapshots.sql) adds nullable fields without backfilling previous sales. Apply V37 before deploying the snapshot reader and writer. Keep Flyway disabled until rollout is approved.

- Store the six contact and registration fields in version 1 JSON. The existing merchant name stays on the payment. A blank captured profile has a version. A missing snapshot stays SQL NULL.
- Hash the exact ASCII PNG or JPEG data URL with SHA-256 and store the 32 raw digest bytes. Reuse identical logos within a catalog. Insert a new row when the logo changes and retain referenced rows.
- During settlement, check for an existing request first. Capture the profile and logo together for new payments in the payment transaction. A retry must reuse the saved receipt even after a profile edit. Profile data stays outside the request fingerprint.
- On receipt reads, use only the saved fields and the referenced logo. For legacy payments or a group without a company profile, omit unavailable fields. Never reconstruct history from current settings.

## Existing contracts

- [V10](../../server/src/main/resources/db/migration/V10__add_pos_catalog_ownership.sql) scopes a catalog to a company or group. Resolve the catalog from the route and authorized owner as in [OrderController](../../server/src/main/java/com/aiosnova/possystem/order/OrderController.java).
- [V12](../../server/src/main/resources/db/migration/V12__create_dining_tables.sql) defines table configuration. Keep `ACTIVE` and `INACTIVE` separate from occupancy.
- [V15](../../server/src/main/resources/db/migration/V15__create_pos_orders.sql) already stores one stable unit per portion, option snapshots, original order table and transfer history. [V19](../../server/src/main/resources/db/migration/V19__allow_voided_portions.sql) adds `VOIDED`.
- [OrderPricing.price](../../server/src/main/java/com/aiosnova/possystem/order/OrderPricing.java) includes extras in the final unit price. Sum `unit_price` once per selected unit. [OrderService.load](../../server/src/main/java/com/aiosnova/possystem/order/OrderService.java) limits the order list to unpaid units. Use a separate session query for paid history.

## Proposed relationships

```mermaid
erDiagram
    dining_tables ||--o{ pos_table_sessions : hosts
    pos_table_sessions ||--o{ pos_order_units : contains
    pos_orders ||--|{ pos_order_units : owns
    pos_order_units ||--o{ pos_order_unit_options : includes
    pos_table_sessions ||--o{ pos_payments : settles
    pos_payments o|--|{ pos_order_units : pays
    pos_payments ||--o{ pos_payment_tenders : records
    pos_payment_methods ||--o{ pos_payment_tenders : identifies
```

One unit can have at most one successful payment. This allows a nullable payment reference on the unit. A payment can span orders in the same session. A separate payment-item join table would become relevant if a single portion could be split across receipts.

## Five proposed tables

Use `catalog_id BIGINT` throughout, referencing `pos_catalogs.id`. Use UUID strings (`VARCHAR(36)`) for session and payment IDs, generated BIGINT IDs for methods and tenders, `DECIMAL(16,2)` for RM amounts and `DATETIME` for timestamps.

| Table | Main fields | Integrity and access |
| --- | --- | --- |
| `pos_table_sessions` | id, table_id, status, opened_at, closed_at, version | One OPEN session per catalog and table. A generated column returns table_id for OPEN and NULL for CLOSED. Make it unique with catalog_id. |
| `pos_payment_methods` | id, name, method_type, display_order, active, created_at, updated_at | Unique normalized name per catalog. Types CASH, CARD, QR, OTHER. Index catalog, active, display_order and id. |
| `pos_payments` | id, session_id, request_key, request_fingerprint, receipt_number, total_amount, paid_at, zero_amount_reason, table_name, merchant_name, cashier_id, cashier_name | Separate unique keys on (catalog_id, request_key) and (catalog_id, receipt_number). Index history by catalog, paid_at and id. Standalone POS uses the stable account ID with a `pos:` prefix. |
| `pos_payment_tenders` | id, payment_id, payment_method_id, method_name, method_type, applied_amount, received_amount, display_order, created_at | Unique position per payment. Index catalog, payment_method_id and payment_id. Keep repeated methods as separate entries. |
| `pos_receipt_daily_sequences` | catalog_id, receipt_date, last_sequence | Composite primary key (catalog_id, receipt_date). Lock the counter until commit. |

### Existing table changes

Add `session_id` and nullable `payment_id` to `pos_order_units`. Index (catalog_id, session_id, payment_status) and (catalog_id, payment_id). Require a payment for PAID units and NULL for UNPAID or VOIDED units after legacy reconciliation.

Use matching unique parent keys for composite foreign keys. Enforce (catalog_id, table_id) on the session, (catalog_id, session_id, table_id) on unit membership and (catalog_id, session_id, payment_id) on its settlement. This also needs a supporting unique key on `dining_tables(catalog_id, id)`. Scope both tender references by catalog. Restrict deletion of referenced history.

### Receipts and money

Generate the receipt from immutable paid units, option snapshots, payment header and tender rows. Snapshot table, merchant, cashier and method labels at checkout. Do not depend on current menu or method names. Never store card numbers, credentials or QR payloads.

The receipt code is 13 characters. It follows the locking pattern from [OrderNumbers](../../server/src/main/java/com/aiosnova/possystem/order/OrderNumbers.java) with a separate catalog-scoped counter. After locking the catalog and checking for a replay, the merchant query reads MySQL epoch seconds with `UNIX_TIMESTAMP()`. The payment, tenders, settled units and any session closed by that payment share this instant. Transfers and voids continue to close sessions using `CURRENT_TIMESTAMP`. It derives the calendar day for `receipt_date` in `ORDER_TIME_ZONE` (default `Asia/Kuala_Lumpur`) and rejects sequence overflow beyond 9999 without wrapping.

Store `pos_payments.paid_at` and `pos_payment_tenders.created_at` as UTC values in the existing `DATETIME` columns. JDBC binds and reads these as UTC `LocalDateTime` values at the repository boundary. Domain and API timestamps use `Instant`. Keep the MySQL session clock at UTC for database-generated session, order and payment method timestamps. Verify the connection with `SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), CURRENT_TIMESTAMP())` (expected zero). Changing the business zone must not reinterpret stored instants. Reconcile any earlier local-time payment rows before enabling UTC reads on a database with existing payments.

### Compatibility and rollout

1. Before writing a migration, recheck Flyway head, existing payment statuses, table ownership, active orders and the treatment of any historic PAID rows.
2. Add new structures and initially nullable references. Seed default methods for existing and future catalogs. Coordinate writes while assigning current unpaid units to open sessions by catalog and current table.
3. Do not infer historical visits from table ID alone. Reconcile legacy paid and voided units separately. Leave unresolved historical links nullable until a migration policy is approved.
4. Verify totals, row counts, orphan checks and session uniqueness before enforcing constraints. Test rollback on a disposable copy. Preserve recorded payments during an application rollback.

[V26](../../server/src/main/resources/db/migration/V26__create_pos_payments.sql) is the expansion step only. Flyway runs by default on database profile startup. Set `FLYWAY_ENABLED=false` for local runs until the migration is approved. V26 seeds existing catalogs only. Provision future catalogs when implementing method management. The optional cashier ID stores an opaque string. Existing demo receipts keep their original identity.

[TableSessionService](../../server/src/main/java/com/aiosnova/possystem/table/TableSessionService.java) detects the session column on first use and caches the result. Restart every backend instance after upgrading. Avoid mixed writers because a V25 transfer only changes table_id and cannot move a session-linked unit. Coordinate rollback before any session links are written.

On V26, the first order write on a table associates outstanding unlinked units with the open session. A transfer changes table and session together. A void or transfer closes the source visit once no unpaid portions remain. Paid and voided history stays untouched. Read-only order loading does not create sessions. Settlement links legacy unpaid units only to the requested open session and reconciles the visit within the same transaction. For a legacy table without an open session, the checkout entry flow must establish a session under the catalog lock before building the request.
