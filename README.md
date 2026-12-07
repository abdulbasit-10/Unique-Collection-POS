# Unique Collection POS

Separate Next.js and TypeScript counter application backed by PostgreSQL and Prisma.

## Local setup

1. Set DATABASE_URL in .env for the local POS database.
2. Install dependencies and apply the migrations:

   ```powershell
   npm install
   npm exec -- prisma migrate deploy
   npm run db:generate
   ```

3. Bootstrap the first owner once. Set POS_BOOTSTRAP_USERNAME, POS_BOOTSTRAP_PASSWORD and POS_BOOTSTRAP_STORE in your terminal environment, then run:

   ```powershell
   node --env-file=.env scripts/bootstrap-owner.mjs
   ```

   Use a unique owner password of at least 12 characters. Set POS_BOOTSTRAP_PIN to a six-digit PIN if the owner needs counter switching and discount approvals. Clear POS_BOOTSTRAP_PASSWORD from the terminal environment afterwards. The command will reuse a sole existing location or create the named store. It also configures the Cash tender.
4. Start the counter bound to loopback.

   ```powershell
   npm run dev -- --hostname 127.0.0.1
   ```

   Open http://127.0.0.1:3000 on the checkout browser. Enter the owner credentials and select **Sign in and approve browser**. Staff can then sign in with their own credentials or switch cashier using a configured PIN. The owner can create manager and cashier accounts under Staff. A different browser or cleared cookies requires owner approval again.

## Counter walkthrough

- Inventory creates categories, brands, collections, articles and variants. Post the supplier invoice under Receive stock. Separate each variant row with a newline and separate columns with a vertical bar. Piece rows use SKU, quantity and unit cost. Fabric rows also require a unique roll reference and accept an optional manufacturer barcode.
- Open Cash shift with an opening float. Add items and take payment. The payment form supports bill discounts, configured item taxes, cash change and non-cash references. Set POS_DISCOUNT_LIMIT_PERCENT in .env to a whole percent to change the default 10% approval threshold. Retail catalogue prices are tax-exclusive. A sale, its tender allocations and stock movements are committed together.
- Scan a receipt in Receipts to preview a browser-print reprint. From Inventory, print the labels for a goods receipt or reprint by POS barcode. Use a printer's physical setup to verify barcode sizes and margins.
- Scan a saved receipt in Returns, select quantities and condition, then record an original-tender or cash refund. The counter records the refund. Complete the external card or transfer reversal separately if required.
- Count each cash denomination to close the shift. Expected cash is revealed in the Z-report after closure. Managers and the owner can open reports, print them and export CSV for Excel.

## Scope and acceptance

Phase 1 is in progress. Website synchronization, FBR API submission and other external API integrations are outside the current implementation pass. A separate website stock ledger integration is a Phase 2 decision. See [Phase 1 tracking](PHASE-1.md) for local coverage and gaps.


## Client design preview

Open http://127.0.0.1:3000/preview after starting Next.js. The Phase 1 preview uses independent sample apparel, stock and receipts. It requires no sign-in, database connection or API. Sample actions are held in memory and reset on refresh. The existing counter remains available at the app root.
