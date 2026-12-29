# Checkout requirements

## What the cashier settles

One table visit can contain multiple orders. A cashier can select unpaid portions across those orders, settle some or all of them and issue one receipt for that selection. The unpaid remainder stays available for another checkout or an additional order.

| Operation | Example | Result |
| --- | --- | --- |
| Split bill | Pay for two of three identical drinks | Two specific units become paid. The third stays unpaid. |
| Split payment | Pay RM18 using RM10 cash and RM8 card | One receipt with two tender entries |
| Combine both | Settle selected drinks using cash and QR | Only the selected units are paid, with one receipt for both tenders |

Each unit is settled in full. Dividing the price of a single unit between separate receipts is outside this design.

## Agreed scope

- Configure payment methods per catalog. Start with cash, card and DuitNow QR. The cashier manually confirms external payments. A QR label does not initiate a transfer.
- Number receipts independently for each catalog and business date using `RyyyyMMddNNNN`.
- Allow a selection of complimentary units to close at RM0 with a recorded reason and no fabricated tender. The demo uses a fixed gift reason. A zero-priced selection does not override the existing positive-price rule for Open Items.
- Preserve the order-time name, options, remarks and final unit price. A menu change must leave earlier receipts unchanged.

## Prototype interactions

| Area | Expected behavior |
| --- | --- |
| Cash | Calculator entry, two decimal places, exact balance and suggested cash amounts. Show change prominently. |
| Card and QR | Prefill the outstanding balance. Tap the amount to reveal the keypad and replace it. |
| Split payment | Add a smaller amount to the draft. Update the balance and allow removal before confirmation. |
| Success | Show the amount, change where applicable, receipt link and remaining portions. |
| Table | Separate paid receipts from selectable unpaid units. Show the current visit only. |
| History | Search by receipt or item, filter by date and method, show grouped tenders with expandable entries, and reopen the receipt. |
| Method management | Add, rename, reorder or deactivate methods. Preserve previous receipt labels and keep one usable method. |

For an RM38 receipt with cash entries of RM10, RM10 and RM3, a card entry of RM10 and a QR entry of RM5, show cash RM23, card RM10 and QR RM5. If the last cash tender received RM5, cash received totals RM25 and change is RM2. Filtering by cash contributes RM23 to the filtered sum. The receipt still totals RM38.

## Decisions still open

With [A1, B1 and C1](README.md#confirmed-decisions) confirmed, decide who can manage payment methods, where cashier and store identity come from, the business-day cutoff, and whether closing a session also makes the table immediately available. Agree on recovery for a lost draft after actual cash or external payment has been received.

Discounts, tax, service charges, cash rounding, refunds, post-payment voids, gateway integration and printer support require separate decisions. The demo uses the exact sum of stored unit prices and an on-screen receipt.
