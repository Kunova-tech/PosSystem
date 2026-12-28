# POS payment design review

**Status: draft for review.** This proposal covers manual checkout for dine-in orders. The repository baseline is Flyway V25. The payment tables, endpoints and concurrency guarantees described here are proposed work.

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

## Decisions requested

| ID | Proposed starting point | Alternative |
| --- | --- | --- |
| A1 | Close the session when no unpaid portions remain | Require a cashier to close the table |
| B1 | Move unpaid portions only, leaving receipts with the source session | Move the whole visit and its history |
| C1 | Stage tenders locally and save one complete checkout | Persist each tender and resume unfinished payments across devices |

All three decisions are **pending confirmation**. C1 needs particular attention if a cashier can receive money before the last tender is entered. A page reload would lose that draft.

The prototype demonstrates interactions and simulated outcomes. It does not verify funds, access a payment terminal, authenticate a cashier or provide durable duplicate protection.
