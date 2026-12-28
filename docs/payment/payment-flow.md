# Proposed payment flow

The backend would follow the existing Spring Boot controller, service and `JdbcTemplate` pattern. All steps below describe a proposed contract. The [prototype](prototype/payment-demo.html) simulates the outcomes locally.

## 1. Open a table

Resolve the authorized catalog and load the active visit. Reuse the current unit IDs, table IDs and versions from [orderService.ts](../../src/modules/customer-revenue/pos/services/orderService.ts). Fetch successful payments for the same visit separately. An empty unpaid list alone cannot reconstruct a closed visit.

- Under A1, create the visit on first order, append additional orders and close it when the last unpaid unit is paid, voided or transferred away. Count outstanding portions even when their sum is zero.
- Under B1, move only unpaid units. Change table and session together, retaining the original order and transfer history. Join the destination visit or create one. Leave receipts in the source visit.
- When increasing a quantity, new units inherit the current session. Block deactivation of a table with an outstanding visit.

## 2. Build a checkout

Select individual unit IDs. If the UI groups three identical drinks and the cashier chooses two, send two distinct IDs with their versions. Keep differently priced portions and customizations distinguishable.

Under C1 the cashier can add or remove draft tenders before final confirmation. A smaller payment amount updates the remaining balance. It does not mark an arbitrary subset of units paid. Preserve staged money when navigating or changing payment settings. Require deliberate reconciliation before discarding a draft after money has changed hands.

On confirmation freeze the table, session, selected units, expected total, ordered tender details and any zero-amount reason. Generate one request key per checkout intent. Keep the key and intent across retries. Derive cashier identity from trusted server context.

## 3. Save atomically

Within one proposed Spring `@Transactional` service operation:

1. Use the existing catalog lock order from [OrderService](../../server/src/main/java/com/aiosnova/possystem/order/OrderService.java) so transfer, edit, void and payment serialize consistently. Measure contention before changing lock granularity.
2. Look up the scoped request key **before** checking current session or unit status. A completed request with the same normalized payload returns its original receipt, including after the session has closed. Reject a different payload under the same key.
3. Validate the open session, table ownership, unit IDs, versions, statuses and active methods. Sum stored prices with `BigDecimal`. Compare against the expected total and applied tenders.
4. Allocate the receipt number and insert the payment and tender snapshots. Mark each selected unit PAID, attach payment_id, increment version and update updated_at. Condition updates on catalog, table, session, unit ID, version and UNPAID status. Require exactly one affected row per unit.
5. Apply A1 if approved. Commit before showing success. A failed write rolls back all payment rows, unit updates, session changes and counter allocation.

For a proposed request fingerprint, use a deterministic representation of the original intent. Sort units by ID, preserve tender order, normalize money to integer sen and include method IDs, amounts received and applied, session, table, acting identity and zero-amount reason. Exclude generated receipt numbers and timestamps.

## 4. Handle uncertainty

| Observation | Cashier experience | Proposed backend behavior |
| --- | --- | --- |
| Save in progress | Lock checkout controls | Serialize writes and enforce a unique scoped key |
| Confirmed success | Show receipt, change and remaining portions | Return the committed receipt |
| Confirmed rollback | Retain amounts and allow saving the same intent again | Retry the same key for an unchanged request |
| Timeout or disconnected client | Block a new charge. Check the original request. | Query the authoritative record by catalog and key |
| Another terminal already settled a unit | Refresh the table and reconcile money already received | Reject the entire stale selection |

A missing lookup result can mean an earlier transaction is still running. Continue reconciling or safely replay the identical request with the same key. Never infer an external card or QR failure from an absent POS record. Confirm any external payment separately before collecting money again.

The demo uses timers and preset outcomes. Production still needs durable request recovery, authenticated lookups, database constraints and a policy for interrupted draft tenders.
