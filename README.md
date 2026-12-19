# My EVE Orders

A standalone market-order manager for EVE Online. Single-file, no build step, no server-side backend — all your data lives in your own browser (localStorage + IndexedDB). Extracted from the "My Orders" feature of a larger arbitrage tool.

## What it does

- Logs in as multiple EVE characters, across multiple accounts, at once.
- Shows every active market order for each logged-in character, including your price, weighted-average cost, Jita reference, best rival at your station and a competitive target price.
- Click Avg Cost to see the contributing purchases or the imported average used when purchase records are missing.
- Compare current margin and profit with projected values at your target price.
- Exports an Excel workbook with live formulas. Edit the rival price to recalculate a competitive target, change the markup to reprice solo orders, or adjust fees to update projected profits.

## Hard constraint

**ESI (EVE's API) has no endpoint to modify market orders.** This tool computes what your prices *should* be — it never submits anything. You apply price changes manually in the EVE client. The Target and Δ Price columns are click-to-copy to make that fast.

## Running it

This is a static site — no build, no dependencies to install. Serve the folder over `http://` or `https://` (not `file://` — EVE's SSO login can't redirect back to a local file):

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080/`.

## Logging in

Choose **Log in with EVE SSO**, then **Refresh**. Use **Characters** to add or reconnect other pilots. The app already includes the public client ID in `SSO_CLIENT_ID` in [index.html](index.html). On phones, open the menu for Characters, Wallets, Pricing and Purchase history.

A Client ID is a public identifier, not a secret — this app uses PKCE (no client secret involved), so embedding it is safe. Every visitor still authenticates as their own EVE character through EVE's own SSO login screen; nothing about who's logged in is shared between visitors. Each browser keeps its own signed-in characters (tokens included) in its own `localStorage`, isolated from everyone else who uses the page.

### If you fork this or host your own copy

Register your own application at [developers.eveonline.com/applications](https://developers.eveonline.com/applications):

1. Add these four scopes:
   - `esi-markets.read_character_orders.v1`
   - `esi-wallet.read_character_wallet.v1`
   - `esi-universe.read_structures.v1`
   - `esi-markets.structure_markets.v1`
2. Set the callback URL to exactly wherever you're hosting the page — including the trailing slash — since `redirect_uri` is computed from `location.origin + location.pathname` and EVE's SSO rejects any mismatch. Add every URL you'll open it from (e.g. both `http://localhost:8080/` for local dev and your real deployed URL) as separate callbacks on the same application.
3. Replace the `SSO_CLIENT_ID` constant in `index.html` with your application's Client ID.

## Repricing an order

- **Focus** opens on **Needs repricing**. Undercut sells and outbid buys appear in descending order of impact, the absolute change in unit price multiplied by the quantity left. Choose **All orders** to see the rest. The small scale shows your listing as a dot, the rival as a ring and the target as a diamond. Each order has its own scale.
- **Copy target** copies a plain number without commas or a currency suffix. Paste it in the EVE client. A copy confirmation leaves the order in the queue until a refresh shows a change. If clipboard access fails, select the value manually or retry.
- **Details** opens beside the queue on large screens and fills the screen on phones. Select an order to inspect fees, cost, projected profit and the exact station. Use **Apply** to override the markup for that item across all characters. **Reset** restores the global rule.
- **Table** starts with all orders and includes 18 sortable or editable columns. Use **Columns** to choose a compact set or individual fields. The item stays visible while scrolling sideways. **Export all** includes every loaded order regardless of filters.

Item thumbnails use the [EVE Image Server](https://developers.eveonline.com/docs/services/image-server/) with public type IDs. Missing images do not prevent pricing or copying.

### How Copy target works

**Copy target** always goes one [valid EVE price tick](https://www.eveonline.com/news/view/broker-relations) below the lowest rival sell or above the highest rival buy at the same station. For example, if your Arch Angel EMP M sell order is 6,900 ISK and your best rival is at 6,897, the button copies **6,896** even if your Jita target is 1,398.

Only **solo** orders use the Jita target as their copy price. Sells add your markup to the Jita reference and buys subtract it, rounded to the nearest valid tick. With rivals, the Jita target serves as a benchmark. An amber warning flags lower profit or higher purchase cost, and Details shows the difference across the remaining units. Delta, impact, projected profit and the Excel formulas all use the copy price.

If Jita is unavailable, orders with rivals still have a copy price. **Rival unknown** means the station book is incomplete. Refresh to check the competition before copying. The app also withholds the copy price when a solo order has no valid Jita target or the best rival sell is already at the 0.01 ISK minimum.

## The "vs Best %" column

The comparison uses the lowest competing sell or highest competing buy at your station. It excludes every order loaded from your characters, even when a table filter hides one of them. Log in all trading characters and check refresh warnings. Orders from a character whose orders could not be loaded may appear as rivals.

| Display | Meaning |
|---|---|
| Green | You lead. A negative sell gap or positive buy gap shows how far ahead you are. |
| Amber 0.0% | A rival matches your exact price. |
| Red | A rival has undercut your sell order or outbid your buy order. |
| solo | Your orders are the only ones listed on that side of the market at this station. |
| — | The market data is unavailable, incomplete, or missing your own order. |

The app reads all pages before comparing prices or calculating the Jita reference. If a page fails, it discards the incomplete book and warns you. A complete alternative feed can still supply a structure's prices.

Access-restricted citadels require `esi-markets.structure_markets.v1`. The app tries the characters with orders at that structure until one can read its full market.

## Breakeven price, margin and profit

**Breakeven price** is the lowest valid sell price per unit that covers your average purchase cost after the broker fee and sales tax. The app divides average cost by `1 − broker fee rate − sales tax rate` and rounds up to a valid market tick. For example, 100 ISK in cost with a 3% broker fee and 3.6% sales tax requires a sell price of **107.10 ISK**. Separate relisting charges are excluded.

Find it next to **Avg Cost** in Table, in Details on mobile, and in Focus on wide screens. The Excel column recalculates when you edit the cost or either fee. Buy orders and sells with missing or partial cost history have no breakeven figure. Changing fees leaves the one-tick copy target unchanged.

A red **Copy target** with **Loss after fees** means the sell price is below breakeven. Amber **Lower profit** means the price falls short of your Jita target. If the cost is unknown, the app cannot tell whether the sale would lose money. You can still copy the displayed price in every case.

For a sell order, **Proj. Margin %** and **Proj. Profit** show what you would earn at **Target** after broker fees and sales tax. Profit covers the remaining quantity. Both columns are sortable and recalculate in the exported workbook. They stay blank in the app for buys, unavailable targets and unusable cost estimates.

## Filtering the table

Combine item search, character, station and buy/sell filters in the toolbar. On smaller screens, use **Filter** for the extra competition states, sorting and view controls. Character and station choices automatically reset when they disappear from a refresh. Press `/` to search and Escape to close a panel or return from Details.

## Cost-basis model

Average cost is a **weighted average**, not FIFO, pooled across every character you've logged in. This is deliberate: once stock moves between your own characters (contracts, corp hangars), there's no way to trace which specific purchase a given unit of stock came from, so per-lot tracking would be unreliable in exactly the cases it's meant to help with.

The wallet-transaction ledger only has data since you started using this tool (ESI only serves a rolling window of recent transactions, walked backward on each refresh). Items bought before that show cost basis as **n/a** rather than a confidently wrong number — unless a recovered average covers them, in which case they're badged `imported` (see [Purchase History cache](#purchase-history-cache)).

**Corp-funded purchases** (buys paid from a corporation wallet) are excluded from the average by default, since shared corp stock pooled into a personal average would misstate it. If your corp is really just an ISK source — a one-person buying corp whose purchases land in your own hangar — turn on **Count corp-funded buys in average cost** under **Pricing** and they'll pool in like any personal buy (marked with a `corp` badge in the Avg Cost detail view). The data comes from the character-wallet scope you've already granted; no corp roles or extra scopes are needed, and the toggle takes effect immediately without a refresh.

## Purchase History cache

ESI serves only a **rolling window** of wallet transactions — roughly 30–90 days. After that, EVE's own record of a purchase is gone, and so is the history your cost basis and profit figures are built on.

This tool keeps its own copy. Every refresh walks the transaction feed backward and adds anything new to a local cache, so purchases stay priced long after they age out of EVE.

**The cache lives in your browser only.** Clearing site data, switching browsers, or moving to a new machine wipes it — and anything older than EVE's window can never be re-fetched. So back it up:

- **Backup to JSON** — downloads every cached transaction as a `.json` file.
- **Restore from file** — merges a backup back in. Imports are deduplicated by character and transaction ID. Transactions and recovered averages are saved together. Keep the original backup if the browser reports a storage error.

Open **Purchase history** from the navigation to see what's cached: record count, oldest and newest dates, per-character breakdown, and a filterable table. It also warns when a character's history walk is unfinished after an interrupted sync.

### Recovering averages from old spreadsheets

An old `eve-orders-*.xlsx` export holds no purchases — it's a snapshot of open orders — but its **Avg Cost** column is exactly the history that has since aged out. Restoring one recovers those averages as a **baseline**: any item the ledger can no longer price falls back to the recovered figure instead of collapsing to `n/a`, so Margin % and Est. Profit keep working. Rows using a recovered average are badged `imported` in the Avg Cost column, so an approximation is never mistaken for a live weighted average.

A real ledger average always wins — a baseline only ever fills a gap.

### Excel export

**Export all** includes a **Purchase History** sheet alongside My Orders. It carries the character, type, transaction, and location ids alongside the readable names, so the sheet round-trips: restore that same `.xlsx` later and every purchase comes back. Restoring also accepts any older EVE Orders export for its Avg Cost column.

## Tests

```bash
bash tests/run.sh
```

The Node tests run the app's inline script with simulated ESI responses, storage and DOM elements. Workbook tests write and read actual XLSX bytes with the bundled SheetJS library. No live account is needed.

For the offline desktop and mobile workflow tests, use an environment with Playwright and Chromium installed. Set `CHROMIUM_PATH` if using a separate Chromium binary.

```bash
node tests/browser/orders.cjs
```

## Origin

Extracted from the `eve_arbitrage` project's My Orders tab. If you're comparing the two: this tool intentionally drops the market-scanning, gap-detection, and shopping-list features — it's just the order-management piece, standalone. Storage keys were renamed (`myOrders.*` instead of `eveArb.*`) so the two tools never collide if ever loaded from the same origin.
