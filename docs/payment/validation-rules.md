# Validation and review cases

## Proposed invariants

- Authorize the company or group and the cashier operation. Reject cross-catalog references even if a supplied ID exists. Restrict method configuration to an approved role.
- Require a nonempty set of distinct, unpaid units from one current visit. Check versions after acquiring the lock. Reject edits, transfers and order voids affecting paid units.
- Use integer sen in UI calculations and exact decimals on the server. Reject negative, over-precision, non-finite or out-of-range amounts. Check the aggregate against the database precision.
- For a positive checkout, every tender applies a positive amount. The applied sum equals the stored selection total. Only cash may exceed its application, and only the final cash tender may produce change. Calculate change as received minus applied.
- A zero total requires a valid reason and zero tenders. Preserve the existing Open Item validation at order entry.
- Trim method names, reject blank or case-insensitive duplicates within a catalog, validate type and display order, and retain at least one enabled method. Recheck availability on save. Historical labels stay fixed.
- A repeated request key with different content must fail. A new key cannot settle an already paid unit. No success response should precede commit.

## Manual prototype checks

Open [the demo](prototype/payment-demo.html). Reload between independent cases. All payments are fictional.

| Case | Steps | Expected result |
| --- | --- | --- |
| Cash | Pay RM20 for the default RM18 selection | RM2 change, one receipt, RM46 left |
| Partial quantity | Return to the table after the cash case | One of the three Cokes remains selectable |
| Mixed methods | Enter 5, add cash, select DuitNow QR | RM13 prefilled. Confirm for one RM18 receipt with two entries |
| Overpayment | Select card, tap the amount, enter 19 | Confirmation blocked for RM18 due |
| Free item | Deselect the current selection, select only the complimentary ice cream | Zero-amount receipt without a tender |
| Duplicate | Select 重复提交, choose card, confirm repeatedly | One receipt and one reduction in unpaid units |
| Failed save | Select 保存失败, choose card, confirm | Selection stays intact. Re-saving succeeds once |
| Timeout | Try 超时 · 已入账 and 超时 · 未入账 separately | Check the original transaction first. Only a confirmed unsaved record offers re-save |
| History | Open 付款记录, then 查看示例记录 on a fresh page | Filtering by a method counts only that method's applied amount. Receipt retains the full total |
| Method change | Rename a method after a sale and reopen the old receipt | Existing receipt keeps its original label |
| New visit | Select all, pay, return to the table and add a new item | Previous receipts remain in history and do not count toward the new visit |

## Backend acceptance tests still required

| Test | Expected result |
| --- | --- |
| Two terminals submit the same key and payload concurrently | Same payment and receipt returned, one set of writes |
| Same key with altered unit IDs, tender order or received cash | Conflict even when totals match |
| Two different keys share one unit | Only one transaction settles it. The losing checkout writes nothing |
| Transfer, edit or void between selection and payment | Stale version rejected. Reload the current units |
| Failure after tender insert or unit update | Entire transaction rolls back, including receipt counter |
| Response lost after commit and application restarted | Scoped lookup or identical replay returns the original receipt |
| Wrong catalog, closed session or unauthorized cashier | Rejection without exposing other tenants' receipts |
| Session still contains a complimentary portion | Visit stays open until that unit is resolved under A1 |
| Midnight, sequence 9999 and first payment in a second catalog | Correct business date and independent numbering, no wraparound |
| Old order, modified menu and Open Item override | Receipt uses saved unit data and charges each option only once |

These backend cases cannot be established by a browser-only prototype.
