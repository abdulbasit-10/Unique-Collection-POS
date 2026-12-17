# Phase 1 implementation and acceptance

The user requested Phase 1 first and deferred external API work. This file tracks the existing coverage against the client Requirements Specification. Completion requires verification of every in-scope item before the next phase or owner code review.

| Requirements | Current coverage | Remaining work |
| --- | --- | --- |
| FR-CAT-01–07, FR-CAT-09–12 | Category units, attributes, brands, collections, article image links, variant and per-roll stock, reasoned adjustments, grouped counts with separate owner posting, and low-stock reporting. Stock movements are append-only. | Catalogue acceptance with the store's image URLs. |
| FR-CAT-08 | Convert a measured roll remnant into a separately priced cut-piece SKU with linked movements. | Store acceptance. |
| FR-PUR-01–03 | Dated supplier invoices, variant receiving grid with paste option, transactional stock ledger and supplier returns. | Receiving-grid browser acceptance. |
| FR-LBL-01–05 | Code 128 POS labels, manufacturer barcodes, quantity-based batch print and reprints, per-browser template defaults for paper size, fields and layout, and rasterized Urdu label text. | Scanner/printer acceptance. |
| FR-SAL-01–11, FR-CUS-01 | Scanner search, quantity editing, device-held bills scoped to staff, configured tenders, split payments, bill and per-line discounts with PIN approval, tax calculations, returning-customer lookup and optional phone attribution, separate optional salesperson attribution on online sales, payment references, cash change, immutable sale records, browser print on completion, and per-browser receipt template settings. | Thermal printer/cash drawer acceptance. Fiscal submission is deferred with the external API. |
| FR-RET-01–06 | Receipt-based partial returns, category window checks, manager/owner override by reason, cash/original tender, sellable/damaged stock, voucher issuance/redemption, two-step credit exchanges, manager voids, and manager/owner approval for no-receipt returns with store credit. | Operational acceptance. |
| FR-CSH-01–05 | Shift float, cash in/out, blind denomination close and printable Z-report with tender and refund breakdown, cash movements, discounts and voids. Append-only audit log. | Audit coverage for remaining overrides and hardware acceptance. |
| FR-RPT-01–05, FR-RPT-10 | Date range and sales grouping, sales by salesperson, tender summaries, stock and reorder indicators, owner-only costs and margin, print and CSV. | Report performance acceptance. |
| FR-OFF-01–09 | Cached counter shell, 16-hour prepared stock and price snapshot, barcode/SKU lookup, held bill, cash or referenced non-cash payments, local receipts and browser printing, durable queue with idempotent upload and unique numbers, and manager review of negative balances. Cached receipts support offline returns and a printable acceptance slip. Store credit becomes usable once the server validates and posts the return. Uncached receipts can be saved for online review. | Full-shift outage acceptance, printer/cash drawer checks, and store acceptance of the credit activation workflow. |
| FR-FBR-01–06 | Tax, fiscal fee, PCT, fiscal invoice, QR and POS fields. The local queue records sale invoices and return credit invoices in the same database transaction, with a review state for no-receipt returns. The owner can review outstanding documents. | External sandbox/live submission, remote retries and fiscal receipt output are deferred under the user's API scope. |
| NFR-SEC, NFR-USE | Password sign-in, PIN switching, staff roles, registered-counter sessions, owner account enable/disable and counter revocation, configurable manager permissions, server-enforced idle expiration, and Karachi receipt/report dates. English/Urdu and RTL cover sign-in, navigation, catalogue and POS forms, reports and CSV headers, and the cached offline checkout/returns shell. | Review store-specific wording and any untranslated validation or unexpected server responses during acceptance. Deployment/security checks and physical validation of bilingual receipts remain open. |
| Hardware and go-live | Browser printing for receipts and labels, a Windows loopback ESC/POS print agent for raster receipts, and an automatic drawer pulse after a confirmed online cash sale or a durably saved offline cash sale. The local history prevents duplicate drawer pulses for the same receipt for 24 hours, including after agent restart. | Configure the actual ESC/POS printer queue and validate its drawer, receipt paper, driver and scanner. Shop device QA, parallel trading, staff acceptance and owner code review remain deferred. |

Phase 2 work is tracked in [PHASE-2.md](PHASE-2.md). Phase 1 shop hardware acceptance remains deferred.


## Verified against PostgreSQL

The isolated schema checks replayed migrations, posted fabric purchases and supplier returns, reconciled an inventory count, retrieved POS and manufacturer barcode data, saved and retried a sale, posted a partial return, and validated the sales report and ledger immutability. A separate run verified PIN-required discount approval, configured tax, split cash/card tender, cash received and the saved non-cash reference. The checks used temporary schemas with fixture records, then removed only those schemas.

The stock-count integration check verified invoice dates, measured remnant conversion, per-item discounts and PIN approval, stale count rejection and duplicate posting prevention. A second isolated PostgreSQL check replayed migrations and verified voucher issuance, exchange split payments, safe retry, over-balance rollback, manager voids and closed-shift report totals. Browser acceptance and shop hardware checks remain open.

The offline integration check replayed all eight migrations and verified prepared pricing and tax, card references, cashier scope, ordered uploads, idempotent retries, negative stock retention, reconciliation after correcting the ledger, and manager-only no-receipt returns with a single damaged-stock movement and store credit voucher.

A headless Edge check with a simulated POS server verified cached page reload during an outage, barcode lookup, hold and recall, cash checkout, persistence of the receipt and return draft after reload, and automatic upload after reconnecting. The migration was also applied to the local POS database.

A PostgreSQL integration check verified return cache generation, partial refunds, counter scope, incorrect refund rejection, duplicate protection, over-return rejection, sellable/damaged stock, and reconnecting after shift closure. A headless Edge check with a simulated POS server verified cached lookup, return acceptance, persisting the return through an offline reload, reserving the same quantity against another return, and receiving the voucher after automatic sync.

All nine migrations replayed in an isolated schema. The new migration was also applied to the local POS database. Targeted checks covered existing articles getting an empty image list, the scoped phone lookup index, phone normalization, and print template defaults and validation.

The next isolated PostgreSQL run replayed all eleven migrations and verified idle renewal for the correct counter, rejection of expired and revoked sessions, manager permission policy, separate salesperson attribution and reporting, sales retry idempotency, and local fiscal queue entries for sales, receipt returns and no-receipt returns.

The two latest migrations were applied to local PostgreSQL. The production build passed, and headless Edge verified English/Urdu switching on sign-in, RTL direction, language persistence after reload, and switching back to English.

The simulated print agent accepted an Urdu raster receipt and sent one drawer pulse for a cash sale. The same run verified that a card sale sent no drawer command and the Urdu screen loaded while disconnected. Separate checks covered origin and token rejection, duplicate drawer requests, spool failure, cached drawer claims after a simulated restart, and compilation of the Windows spool bridge without a printer connection. TypeScript checks, production build and dictionary checks for inventory, reports, returns and stock counts passed.

Authenticated production rendering in a temporary PostgreSQL schema verified Urdu text and RTL on inventory, reports, returns, cash shift and fiscal queue screens.

## Local print agent setup

On each Windows counter, configure the installed ESC/POS queue as `POS_PRINT_AGENT_PRINTER`. Set `POS_PRINT_AGENT_ORIGINS` to the exact POS website origin and use the same 64-character random hex `POS_PRINT_AGENT_TOKEN` in the app and that counter's agent configuration. Both use `POS_PRINT_AGENT_PORT`, which defaults to `4178`. Start the local agent with `npm run print:agent`. Prepare the offline counter again after enabling the agent so it can cache the loopback settings. The agent listens on `127.0.0.1`. Without agent settings, receipts and labels use browser printing. An already saved sale is preserved if sending the drawer pulse fails.
