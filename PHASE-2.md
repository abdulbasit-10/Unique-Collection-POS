# Phase 2 scope and status

Phase 2 started with the local customer workflow. Client APIs and Phase 1 shop hardware acceptance are deferred.

| Requirement | Status |
| --- | --- |
| FR-CUS-02 Customer profiles | Implemented store-scoped profiles with name, normalized phone, optional city, recent purchases and available voucher credit tied to receipt-based returns. Existing receipts are found by phone without rewriting historical sales. Managers and owners can maintain profiles. Checkout can identify a saved customer by phone. |
| FR-CUS-03 Udhaar | Customer-level credit limits, online credit and split-tender sales, per-receipt cash and referenced non-cash repayments, append-only account history, and repayment detail in shift reports. Return refunds offset the receipt’s own unpaid amount before refunding collected money. Managers and owners maintain limits and collect repayments. |
| FR-CUS-04 WhatsApp receipt | Implemented a click-to-WhatsApp receipt draft for receipts with a valid international phone number. The user sends the message from WhatsApp. |
| FR-CUS-05 WhatsApp reminders | Pending udhaar balances and configurable reminder text. |
| Website integration and other Phase 2 scope | Client integration deferred. Remaining requirements will be tracked as they are picked up. |

All migrations replayed in an isolated PostgreSQL schema. The checks covered phone normalization, profile edits, store isolation, older receipts, available voucher balance, and the WhatsApp draft URL.
