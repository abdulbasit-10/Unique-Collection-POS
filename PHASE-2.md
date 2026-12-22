# Phase 2 scope and status

Phase 2 started with the local customer workflow. Client APIs and Phase 1 shop hardware acceptance are deferred.

| Requirement | Status |
| --- | --- |
| FR-CUS-02 Customer profiles | Implemented store-scoped profiles with name, normalized phone, optional city, recent purchases and available voucher credit tied to receipt-based returns. Existing receipts are found by phone without rewriting historical sales. Managers and owners can maintain profiles. Checkout can identify a saved customer by phone. |
| FR-CUS-03 Udhaar | Customer-level credit limits, online credit and split-tender sales, per-receipt cash and referenced non-cash repayments, append-only account history, and repayment detail in shift reports. Return refunds offset the receipt’s own unpaid amount before refunding collected money. Managers and owners maintain limits and collect repayments. |
| FR-CUS-04 WhatsApp receipt | Implemented a click-to-WhatsApp receipt draft for receipts with a valid international phone number. The user sends the message from WhatsApp. |
| FR-CUS-05 WhatsApp reminders | Owners can save a reminder template per store with `{customer}`, `{store}` and required `{balance}`. Managers and owners can open a WhatsApp draft from the udhaar account. The draft reads the current outstanding balance at click time and requires a valid international phone number and a positive balance. The user sends it from WhatsApp. |
| FR-PUR-04 Purchase orders | Store-scoped purchase orders support partial and full receipt posting through the existing goods receipt flow. Receiving beyond an ordered line or across stores is rejected. |
| FR-PUR-05 Supplier ledger | The owner can review purchases, supplier returns, recorded payments and outstanding balances. Supplier payments are append-only. |
| FR-PRM-01/03 Promotions | Scheduled percentage and fixed discounts by category, brand, collection, season or article. Online checkout applies the largest eligible discount per line. A manual bill discount replaces automatic promotions for that bill. A manual line discount replaces the promotion on that line. The owner can stop a promotion. |
| FR-RPT-06–09 Reports | Collection and season sell-through, 60–89, 90–179 and 180+ day stock aging, staff by tender, and outstanding customer balances with the oldest unpaid sale. |
| FR-WEB-02/03 Website stock settings | Local per-variant stock buffer and owner preview. The website sync flag defaults off. Live application of the buffer is deferred with website integration. |
| FR-WEB-01/03, FR-PRM-04, FR-FBR-07 | Client website stock sync, shared website promotion use and FBR submission are deferred with client APIs. |
| FR-SAL-12 Bayana / layaway | Cash deposit reserves sellable pieces at the recorded regular price. Collect the balance to create the final sale, or refund the deposit and release reserved stock. Deposits and final receipts reconcile through the cash shift without counting the deposit twice. |
| FR-PRM-02 Buy-X-get-Y | Scheduled buy-X-get-Y on the same eligible piece SKU. It competes with other eligible line discounts without stacking. |

All migrations replayed in an isolated PostgreSQL schema. The checks covered phone normalization, profile edits, store isolation, older receipts, available voucher balance, and the WhatsApp draft URL.

Udhaar verification passed in an isolated PostgreSQL schema. Checks covered concurrent sales sharing a credit limit, duplicate-safe checkout and payment retries, overpayment rejection, cash and card collection, shift reporting, return offsets, and the append-only ledger. The udhaar migration was applied to the local POS database.

WhatsApp reminder verification covered the default and saved templates, Urdu and URL encoding, the updated balance after payment, fully paid accounts, store isolation, and redirect permissions. The template migration was applied to the local POS database.

An isolated PostgreSQL run verified partial and full PO receiving, over-receipt and cross-store rejection, supplier returns and duplicate-safe payments, overlapping promotion selection at sale and retry, stock aging and sell-through, staff tender and customer credit reporting, and the local stock buffer preview.

## Client testing

The client test launcher uses the local PostgreSQL schema `pos_client_test`. It seeds fictional products, purchases, customers, sales, udhaar, promotions and bayana. Start it from the project folder with `npm run client:test` after `npm run build`. Open [test sign-in](http://localhost:3100/sign-in), sign in with the existing POS Owner credentials, and approve the browser. Restarting the launcher refreshes the sample login from the existing Owner account and preserves test activity. Real business data belongs in the normal POS schema.

PostgreSQL integration checks verified reserved stock, duplicate-safe deposits and collection, cancellation and cash reconciliation, refunding a completed reservation, and buy-2-get-1 checkout and retry. The local application migration applied successfully. The client test schema contains four products, two customers, two sample receipts, one open reservation and one promotion. The sample owner and product SKUs were absent from the normal POS schema.

The production build passed. A local authenticated smoke test on port 3100 verified the isolated checkout, customer, procurement, bayana and promotions screens and their sample records.
