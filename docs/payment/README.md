# POS payment design review

**Phase 4I: payment timestamps.** Checkout, settlement and receipt lookup require V26. V25 keeps the existing order paths. The [prototype](prototype/payment-demo.html) remains offline. See the [rollout notes](database-design.md#compatibility-and-rollout) before starting the database profile.

## Payment API

Use `/api/companies/{companyId}/payments` or `/api/groups/{groupId}/payments` in the database profile. Keep these endpoints private during development. These private management routes retain Demo User. Keep them inaccessible to untrusted clients. Role checks are pending. Card and QR tenders record externally confirmed amounts only.

Standalone `/pos` uses `/api/pos-runtime/{companies|groups}/{ownerId}`. The authenticated account can read active payment methods, open checkout, settle and recover its own request key. Payment history and method administration stay private. The browser isolates recovery drafts by catalog and account. Its `X-POS-Expected-Cashier` header detects a session switch in another tab. Only the server session supplies cashier identity.

| Method and relative path | Successful response (HTTP 200) |
| --- | --- |
| `POST /checkout/{tableId}` | Table name, session ID, unpaid units with versions and options, and total across all unpaid units. Only unlinked legacy portions require the catalog lock. Empty tables return a null session, empty units and zero total. |
| `POST` at the collection | Submit the [checkout request](payment-flow.md#2-build-a-checkout) for selected units. First success and identical retries return the same receipt. |
| `GET /by-request/{requestKey}` | Recover a committed receipt after losing the response. An in-flight payment can still return 404. Retain the original request and key until reconciled. |
| `GET` at the collection | Payment history with `page`, `size`, `totalCount`, `totalAmount` and `items`. Use each item's `paymentId` to reopen the receipt. |
| `GET /{paymentId}` | Reopen the receipt, including paid portions, order-time options, remarks, ordered tenders, applied total, amount received and change. |

History accepts optional `keyword` (literal substring of receipt number, order number or paid item name, up to 255 characters), `dateFrom` and `dateTo` (inclusive YYYY-MM-DD in the configured order time zone), and `paymentMethodId`. Results sort by payment time and then ID, both descending. Page numbering starts at 1 and defaults to 10 receipts per page, with a maximum of 100.

The optional history filter `kind=MIXED` matches receipts with at least two distinct payment methods. `kind=FREE` matches zero-amount receipts.

Receipt contract: `totalAmount` equals the sum of saved unit prices and the sum of applied tender amounts. Only the final cash tender may include change. Before adding order-level discounts, fees or rounding, expose those adjustments in the API and update both server and client reconciliation rules.

Receipts and history pages (including empty pages) return the current order `timeZone` configured by `ORDER_TIME_ZONE`. Use it for local date presets, grouping and display. `paidAt` remains a UTC instant. Changing the configured zone changes the display of older payments without renumbering receipts.

Counts and totals cover all matches before pagination. When filtering by method, the page's `totalAmount` sums the matching applied amounts only. Each item's `matchedAmount` shows that contribution while its `totalAmount` and `tenders` retain the full receipt. Without a method filter, complimentary receipts are included.

Select units by `id` and `version`. For a partial checkout, send only the selected portions and their combined price. Fetch active methods from the [payment method API](#payment-method-api). Refresh checkout after success to see any remaining portions, including free items. Never repeat external collection solely because a lookup returned 404.

Each settlement request accepts 1–1,000 distinct portions and up to 50 tenders, including repeated methods. Positive totals require at least one tender. Zero totals require an empty tender list and a reason. Exceeding either limit returns HTTP 400 before settlement. These limits do not truncate checkout listings or receipts.

Each new tender requires `expectedMethodType` (`CASH`, `CARD`, `QR` or `OTHER`) and `expectedMethodName` (exact display name, 1–100 characters). Capture both when the cashier selects the method. Retain them across refreshes and retries. If either changes before settlement, reconcile money already received before taking further action.

Invalid input, including a missing type or name for a new settlement, returns 400. Unknown or out-of-scope resources return 404. Stale selections, changed totals, changed method types or names and conflicting key reuse return 409. Missing payment tables return 503. Successful responses and lookup misses disable caching.

### Time zones

Receipt `paidAt` and payment method `createdAt` and `updatedAt` now include a UTC suffix, for example `2026-12-29T16:00:00Z`. Parse the complete ISO string. Format it in the business time zone, which defaults to `Asia/Kuala_Lumpur`. The example is midnight on 30 December in Malaysia and belongs to receipt day `20261230`. Keep the original timestamp on retries and reprints.

```ts
new Intl.DateTimeFormat(locale, {
  timeZone: 'Asia/Kuala_Lumpur',
  dateStyle: 'medium',
  timeStyle: 'medium',
}).format(new Date(receipt.paidAt))
```

The existing Order API still returns a timestamp without an offset. Its display logic is unchanged.

## Payment method API

Use `/api/companies/{companyId}/payment-methods` or `/api/groups/{groupId}/payment-methods`. Catalog IDs come from the active owner. Like the existing development APIs, these routes do not authenticate staff. Keep them private until role checks are integrated.

| Endpoint relative to the collection | Behavior |
| --- | --- |
| `GET` | List in display order. Add `?activeOnly=true` for checkout. |
| `GET /{id}` | Fetch a method in this catalog. |
| `POST` | Create with `{"name":"Touch 'n Go","methodType":"QR"}`. New methods start active at the end of the list. |
| `PUT /{id}` | Update name and type using the same body. Status and order are preserved. |
| `PUT /{id}/active` | Send `{"active":false}` to deactivate. One method must stay active. |
| `PUT /order` | Send every ID exactly once, including inactive methods, e.g. `{"orderedIds":[3,1,2]}`. |
| `DELETE /{id}` | Remove only an inactive method with no tender history. |

Types are `CASH`, `CARD`, `QR` and `OTHER`. Names are unique after trimming and case normalization within the catalog. Invalid requests return 400, unavailable IDs return 404, and duplicates, stale membership or blocked changes return 409. MySQL missing-table errors return 503 on these routes. The offline demo remains independent of this API.

Payment method conflicts return a `code` and `message`. The codes are `DUPLICATE_NAME`, `LAST_ACTIVE`, `STALE_ORDER`, `STILL_ACTIVE` and `IN_USE`. An unknown conflict requires refreshing the list. If a write times out or the response is lost, keep the draft and check the refreshed list before attempting another write.

## History query checks

The H2 test `historyHandlesTenThousandReceiptsWithIndexedFilters` checks counts, applied totals and page sizes for 10,000 synthetic receipts. V26 supplies `idx_payment_history`, `idx_unit_payment`, `idx_tender_method` and `uk_tender_position`. Before tuning MySQL, compare both aggregate and page queries with `EXPLAIN ANALYZE` on a representative test dataset. Check rows examined for a narrow date range, keyword, specific method, mixed payments and late pages. The substring search can still scan many candidate receipts.

## Try the checkout

Download [payment-demo.html](prototype/payment-demo.html) using the GitHub file download button, or open the file from a local checkout in Chrome or Edge. No server, credentials or database are needed. The Chinese-language demo uses simulated data in memory. Reloading clears the entire session. Use fictional inputs only.

1. Start with Table 01. One chicken rice and two of three Cokes are selected for RM18 out of RM64.
2. Press **RM 20** and **确认收款**. Check RM2 change, open **查看收据**, then return to the table. Four portions remain, worth RM46.
3. Pay for the remaining Coke by card. Check that the table now shows RM21 paid and RM43 outstanding. Add another Coke to see the balance return to RM46.
4. Open **付款记录** and inspect the two receipts. On a fresh page, **查看示例记录** opens a separate set of examples.
5. Reload and choose **超时 · 已入账** under **模拟场景**. Select card, confirm and choose **核对原交易**. Expect one receipt.

## Review guide

| Read | Review focus |
| --- | --- |
| [Business requirements](business-requirements.md) | Cashier workflows, scope and pending decisions |
| [Database design](database-design.md) | Existing schema, session boundaries, proposed keys and rollout |
| [Payment flow](payment-flow.md) | Checkout transaction, timeout recovery and simultaneous checkouts |
| [Validation and test cases](validation-rules.md) | Expected outcomes and checks that require a real backend |

## Confirmed decisions

| ID | Selected behavior | Alternative considered |
| --- | --- | --- |
| A1 | Close the session when no unpaid portions remain | Require a cashier to close the table |
| B1 | Move unpaid portions only, leaving receipts with the source session | Move the whole visit and its history |
| C1 | Stage tenders locally and save one complete checkout | Persist each tender and resume unfinished payments across devices |

C1 needs particular attention if a cashier can receive money before the last tender is entered. A page reload would lose that draft.

The prototype demonstrates interactions and simulated outcomes. It does not verify funds, access a payment terminal, authenticate a cashier or provide durable duplicate protection.
