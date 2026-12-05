# Phase 1 implementation and acceptance

The user requested Phase 1 first and deferred external API work. This file tracks the existing coverage against the client Requirements Specification. Completion requires verification of every in-scope item before the next phase or owner code review.

| Requirements | Current coverage | Remaining work |
| --- | --- | --- |
| FR-CAT-01–07, FR-CAT-09–12 | Category units, attributes, brands, collections, variant and per-roll stock, reasoned adjustments and low-stock reporting. Stock movements are append-only. | Article images, grouped stock count sessions and separate approval. |
| FR-CAT-08 | Tracked fabric roll balances. | Convert a remnant into a cut-piece SKU. |
| FR-PUR-01–03 | Supplier/invoice receiving with multiple lines, transactional stock ledger and supplier returns. | Dated supplier invoice field and structured variant grid. |
| FR-LBL-01–05 | Code 128 POS labels, manufacturer barcodes, quantity-based batch print and reprints, adjustable paper size and price visibility. | Full persisted label templates, Urdu image rendering and scanner/printer acceptance. |
| FR-SAL-01–11, FR-CUS-01 | Scanner search, quantity editing, device-held bills scoped to staff, configured tenders, split payments, bill discounts with PIN approval, tax calculations, optional receipt phone, payment references, cash change, immutable sale records and receipt lookup. | Per-line discounts, customer lookup and sale attribution, NTN/STRN, receipt templates and print on completion. |
| FR-RET-01–06 | Receipt-based partial returns, category window checks, manager/owner override by reason, cash/original tender and sellable/damaged stock. | Exchanges, voucher issuance/redemption, no-receipt return approval and formal void workflow. |
| FR-CSH-01–05 | Shift float, cash in/out, blind denomination close and basic Z-report. Append-only log for account, stock, return and shift events. | Complete Z-report and audit trail for overrides and voids. |
| FR-RPT-01–05, FR-RPT-10 | Date range and sales grouping, tender summaries, stock and reorder indicators, owner-only costs and margin, print and CSV. | Report performance acceptance and richer stock filtering. |
| FR-OFF-01–09 | Online indicator and device-scoped pending payment retry without storing customer phones or approval PINs. | Installed offline shell, durable catalogue/stock cache, fully offline finalization and printing, device receipt numbering, reconciliation and outage acceptance. |
| FR-FBR-01–06 | Tax, fiscal fee, PCT, fiscal invoice, QR and POS fields. | Remaining local invoice fields and queue groundwork. External sandbox/live submission is deferred under the user's API scope. |
| NFR-SEC, NFR-USE | Password sign-in, PIN switching, staff roles, registered-counter sessions and scoped mutations. Karachi receipt/report dates. | Fuller device/account administration, deployment/security checks, full Urdu/RTL UI and bilingual receipts. |
| Hardware and go-live | Browser-print support for receipts and labels. | Print agent, cash drawer, device QA, parallel trading, staff acceptance and owner code review. |

No Phase 2 or Phase 3 implementation has started.


## Verified against PostgreSQL

The isolated schema checks replayed migrations, posted fabric purchases and supplier returns, reconciled an inventory count, retrieved POS and manufacturer barcode data, saved and retried a sale, posted a partial return, and validated the sales report and ledger immutability. A separate run verified PIN-required discount approval, configured tax, split cash/card tender, cash received and the saved non-cash reference. The checks used temporary schemas with fixture records, then removed only those schemas.
