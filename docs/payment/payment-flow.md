# Payment flow

Phase 4D exposes the [payment API](README.md#payment-api) in the database profile. The [prototype](prototype/payment-demo.html) simulates the outcomes locally.

## 1. Open a table

Call `POST /checkout/{tableId}` on the payment collection. The server resolves the catalog and loads the active visit, creating one only when unpaid portions need it. Use the returned unit IDs and versions. Keep payment IDs to reopen individual receipts. An empty unpaid list alone cannot reconstruct a closed visit.

[CheckoutTransactions](../../server/src/main/java/com/aiosnova/possystem/payment/CheckoutTransactions.java) reads the table, session links and portions in a read-only `REPEATABLE_READ` transaction. Empty tables and fully linked visits skip the catalog lock and perform no writes. If any unpaid portion has no session, the read ends before a separate transaction acquires the catalog lock. That transaction rechecks table status and unpaid portions before attaching legacy units. A concurrent settlement can leave the table empty. A closed or inconsistent session link returns 409.

Opening checkout does not reserve portions. A concurrent write may commit after the snapshot. Settlement always takes the catalog lock and checks the submitted IDs, versions and prices again for a new payment.

- Under A1, create the visit on first order, append additional orders and close it when the last unpaid unit is paid, voided or transferred away. Count outstanding portions even when their sum is zero.
- Under B1, move only unpaid units. Change table and session together, retaining the original order and transfer history. Join the destination visit or create one. Leave receipts in the source visit.
- When increasing a quantity, new units inherit the current session. Block deactivation of a table with an outstanding visit.

## 2. Build a checkout

Select individual unit IDs. If the UI groups three identical drinks and the cashier chooses two, send two distinct IDs with their versions. Keep differently priced portions and customizations distinguishable.

Under C1 the cashier can add or remove draft tenders before final confirmation. A smaller payment amount updates the remaining balance. It does not mark an arbitrary subset of units paid. Preserve staged money when navigating or changing payment settings. Require deliberate reconciliation before discarding a draft after money has changed hands.

On confirmation freeze the table, session, selected units, expected total, ordered tender details and any zero-amount reason. Generate one request key per checkout intent. Keep the key and intent across retries. Derive cashier identity from trusted server context.

Example [PaymentRequest](../../server/src/main/java/com/aiosnova/possystem/payment/PaymentRequest.java) for RM 18 with RM 10 by card and RM 10 received in cash, including RM 2 change. Method IDs are illustrative.

```json
{
  "requestKey": "00000000-0000-4000-8000-000000000009",
  "sessionId": "00000000-0000-4000-8000-000000000001",
  "tableId": 10,
  "units": [
    {"id": "00000000-0000-4000-8000-000000000002", "version": 0},
    {"id": "00000000-0000-4000-8000-000000000003", "version": 1}
  ],
  "totalAmount": 18.00,
  "tenders": [
    {"paymentMethodId": 2, "expectedMethodType": "CARD", "expectedMethodName": "Card", "appliedAmount": 10.00, "receivedAmount": 10.00},
    {"paymentMethodId": 1, "expectedMethodType": "CASH", "expectedMethodName": "Cash", "appliedAmount": 8.00, "receivedAmount": 10.00}
  ],
  "zeroAmountReason": null
}
```

Validate the DTO before generating the fingerprint. A zero total requires an empty tender list and a nonblank reason. The server supplies the catalog and cashier (from the POS session for standalone checkout). Only the last tender may give change and it must be cash. The settlement service must verify the actual method types and amounts. New unselected units do not invalidate a checkout. Recheck every selected unit and its version before a new settlement.

### Validate and calculate

[PaymentValidationService.validateAndCalculate](../../server/src/main/java/com/aiosnova/possystem/payment/PaymentValidationService.java) requires a trusted catalog ID and a V26 session. It reads the selected unpaid units on the active table in one query and verifies each version. Stored unit prices already include options. For a positive total, one additional query loads active methods in the catalog. The result includes the table name, total, ordered tender snapshots and change.

- HTTP 400 covers malformed selections, invalid zero settlements, insufficient or excess applied amounts, under-received tenders and invalid change.
- HTTP 409 covers unavailable sessions, stale portions, mismatched totals, unavailable methods and changes to a selected method's type or name. Compare each tender's original `expectedMethodType` and `expectedMethodName` with the active method under the catalog lock. The database method determines change eligibility and receipt details. Never automatically replace a draft's type or name with current catalog values.

This read-only calculation does not reserve portions or record payments. During settlement, resolve any legacy session links and run the calculation inside the catalog-locked transaction after checking for a completed retry.

## 3. Save atomically

[PaymentTransactionService.settle](../../server/src/main/java/com/aiosnova/possystem/payment/PaymentTransactionService.java) runs the following steps within one Spring `@Transactional` operation.

1. Use the existing catalog lock order from [OrderService](../../server/src/main/java/com/aiosnova/possystem/order/OrderService.java) so transfer, edit, void and payment serialize consistently. Measure contention before changing lock granularity.
2. Look up the scoped request key **before** checking current session or unit status. A completed request with the same normalized payload returns its original receipt, including after the session has closed. Reject a different payload under the same key.
3. Validate the open session, table ownership, unit IDs, versions, statuses and active methods. Sum stored prices with `BigDecimal`. Compare against the expected total and applied tenders.
4. Allocate the receipt number and insert the payment and tender snapshots. Mark each selected unit PAID, attach payment_id, increment version and update updated_at. Condition updates on catalog, table, session, unit ID, version and UNPAID status. Require exactly one affected row per unit.
5. Close the visit if no unpaid units remain. Commit before showing success. A failed write rolls back all payment rows, unit updates, session changes and counter allocation.

The service returns a payment header and ordered tenders, including their stored IDs. New settlements notify order subscribers after commit. Replays and rollbacks emit no updates. The payment and its tenders share one UTC instant. The receipt number uses the date of that instant in the order time zone (default `Asia/Kuala_Lumpur`). See [time zones](README.md#time-zones) for the client display contract. The merchant label comes from the active catalog owner. Standalone checkout snapshots `pos:<accountId>` and the display name. A rename preserves the original receipt on retry. Another account cannot replay or recover that key. Private management demo payments retain `demo` / `Demo User`.

[PaymentRequestFingerprint](../../server/src/main/java/com/aiosnova/possystem/payment/PaymentRequestFingerprint.java) hashes a versioned UTF-8 representation (`payment-v2`, SHA-256). It includes catalog, session, table, expected total, cashier ID, trimmed zero-amount reason, units sorted by ID with versions and ordered tender method IDs with expected types and applied and received amounts. Money uses integer sen. The request key is a separate lookup key. Display names, receipt numbers and timestamps are excluded.

Completed retries compare each supplied name with the corresponding receipt snapshot, even if the current method changed or was disabled. Legacy retries may omit names for completed payments. For a stored v1 fingerprint, each submitted type must also match its saved tender in order. Look up legacy drafts by request key first. An explicit retry of an unresolved draft uses the same key and the original labels stored alongside the tenders.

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
