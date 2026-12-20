# Sini Mart — POS + Back Office (3 shops)

Two React apps from one codebase. Brand colour #ff7518. Version 1.0.0 — a clean web app: no demo data.

| File | For |
|---|---|
| `pos.html` | Counter app: sales, payments, receipts, shifts, clock in/out, scan supplier invoices |
| `backoffice.html` | Owner/managers: reports, items, inventory, purchase orders, transfers, approvals, staff, roles, settings, cloud sync |
| `cds.html` | Customer display (second screen) |
| `index.html` | Launcher |
| `supabase/setup.sql` | One-time cloud database setup |

## Shops
Sini Mart Riana Green, Sini Mart Seri Riana, Sini Mart Hamilton (rename/add in Back Office → Shops).
Each POS device belongs to one shop. Stock is per shop; prices are shared with optional per-shop override.

## Cloud sync (Supabase)
1. Supabase → SQL Editor → paste `supabase/setup.sql` → Run (once).
2. Back Office → Settings → Cloud sync → "Create owner account" (or Sign in) → "Create cloud & upload".
3. On every other device: "Connect this device to Sini Mart cloud" → sign in with the same account → "Download & connect" → pick the shop.

How it works: local-first (works offline), changes queue in an outbox and upload as documents; other devices get them live.
Stock is never synced as a number: the database totals the stock history (`stock_levels` view), so shops selling at the same time can't overwrite each other.
Receipt numbers are per device (e.g. RQ3-00001). Each device keeps the last 90 days of sales locally; everything stays in the cloud.
Security: row-level security — only signed-in accounts that belong to the business can read or write its data.
One cloud, one business: after the first owner has set it up, `setup.sql` refuses any other account that tries to start a business, and the AI only answers for yours. Also turn **off** new sign-ups (Supabase → Authentication → Sign In / Providers → *Allow new users to sign up*) once your account exists.

**When sync is stuck.** If changes on a device have not reached the cloud for 30 minutes, that device sends an owner alert (Settings → Owner alerts → *Cloud sync stuck*, on by default). A device that is fully offline or closed can only report once it is back. A single record the database refuses is set aside on the device and shown as an error; everything else keeps syncing.

## First start
A new install has **no demo data and no built-in PINs**. The first screen asks the owner for their name, the business name and a 4-digit PIN (easy PINs like 1234 are refused).
Then: Item list → **Paste from Excel** (English or Malay headings, Loyverse exports too), add staff with their own PINs, upload each shop's DuitNow QR (Settings).

**Pack sizes in item files.** A product sold in more than one size (PCS / BUNGKUS / PKT…) is one item; every size is sold from the same stock. In a file, the product's rows share one Handle: the row with **Holds** = 1 is the size the stock is counted in, every other row says what it holds — a number of stock units (`72`) or of another size (`12 BUNGKUS`). **Pack note** is shown beside the item in the import check. Item list → Export writes this layout, so a file can go to Excel and back. Loyverse option groups without a Holds column are asked about in the import check.
A second device: on the first screen tap **Connect to cloud** → sign in → *Download & connect* — shops, staff and items arrive; no new owner needed.
A device that still has the old demo data: Back Office → Settings → **Go live** → *Start fresh*.

Other set-up in Settings: POS options (auto-lock, receipt language, voucher validity), price levels (wholesale), owner alerts on Telegram, DuitNow QR per shop (with the sale amount filled in). Reports older than the days kept on a device come from the cloud — re-run `supabase/setup.sql` after updating.

## Web app — one private link (iPhone, iPad, Android, PC)
GitHub Pages serves the app in a **private folder** named by a repository secret: `https://celechrom.github.io/sinimart/<APP_PATH>/`. There is no beta: **every push to `main` goes straight to the shops** (once `npm test` passes), recorded as a tag `shops-YYYYMMDD-HHMMSS`. Old tags are never deleted, so every earlier version can be brought back.

Actions → **Web apps** → *Run workflow* → choose:
- **Send the newest version to the shops** — the same as a push (use it to re-send).
- **Roll the shops back to the previous version** — undoes the last update; or type a release name to go back to that one. Versions from before scrambled PINs are refused (staff couldn't log in).

Shop devices pick up a new version the next time the app starts, never in the middle of a sale. The login screen shows which version is running.

Privacy: the folder name is only in the secret (masked in logs), the site root shows a blank *Not found* page, every page has `noindex` and `no-referrer`, and the deploy bundle is deleted after publishing. If the link leaks, change that secret and re-run. The private address only hides the app — PINs and the cloud sign-in are the real protection.

One-time on GitHub: **Settings → Secrets and variables → Actions** → add `APP_PATH` (a long random name); **Settings → Pages → Source: GitHub Actions**; then run the workflow.

Staff PINs are stored scrambled (PBKDF2), never as numbers — an existing PIN can't be shown, only replaced. Easy PINs (1234, 1111…) are refused.

Share the link from Back Office → **Devices** (copy, QR code, WhatsApp).
- **iPhone / iPad**: open in Safari → POS or Back Office → Share → **Add to Home Screen** (full screen, works offline). Receipts print with AirPrint; Bluetooth/USB receipt printers and cash drawers need the Android till. Safari and each Home Screen icon keep their own data — turn on cloud sync on each.
- **PC**: Chrome or Edge → menu → *Install app*. The apps keep working offline after the first visit.

## Android app (Sunmi V3 Plus, Sunmi D3 mini, iMin Swan 2 Pro)
`android/` is a small app that opens the POS full screen and adds what a browser can't:
- prints receipts and opens the cash drawer through the built-in printer (Sunmi "InnerPrinter", iMin "BluetoothPrinter", or any paired Bluetooth printer),
- shows the customer display on the second screen automatically every time the app opens (iMin Swan 2 Pro),
- camera for invoice scanning; exports save to Downloads.

GitHub Actions builds it on every change under `android/` → **Releases** → `SiniMart.apk`. Install: open the release page on the device, download the APK, allow *Install unknown apps*.
The app has no built-in address: on first start it asks for the shop link — scan the QR from Back Office → Devices into the box with the till's scanner, paste it, or open the link in the till's browser and tap **Open in Sini Mart app**. App settings (POS or Back Office page, printer, test print): Printer & display → *App settings*.

Updates install over the old app only when signed with the same key. For a permanent key add two Actions repository secrets, `ANDROID_KEYSTORE_B64` (base64 of a .jks file) and `ANDROID_KEYSTORE_PASS`; without them the workflow makes a key on the first build and keeps it in the Actions cache.

## Build
    npm install
    npm run build        # dist/: index.html, pos.html, backoffice.html, cds.html — clean, no demo data
    npm run build:demo   # same, but a new install gets practice data (for automated tests only)

## Tests
    npm test              # money, refunds, QR, import, sync, AI function, database rules (a few seconds)
    npm run test:browser  # every screen on phone and computer, popups, a first day of selling (a few minutes)
    npm run lint          # code checker (no warnings allowed), formatting, and the structure check below
    npm run format        # lays the code out (Prettier); `npm run lint` fails on a file that is not laid out

The browser tests need Chromium once: `npx playwright install chromium`. GitHub runs all of this on every change (Actions → **Tests**), and an update to the shops stops if `npm test` fails. Rolling back never waits for tests. The tests use a stand-in database and a stand-in AI, never the shop's cloud.

## Source map (src/)
- `PosApp.jsx`, `BoApp.jsx`, `CdsApp.jsx` — the till, the Back Office and the customer display · `BackOffice.jsx` — the Back Office menu (one list: page, menu entry, permission)
- `core/` — shop data on the device (`useSharedDb.js`, `persist.js`, `data.js`), cloud sync (`cloud.js`), shops (`shops.js`), roles and permissions (`perms.js`), formats (`format.js`), finding a record by its id or a group by a field without reading the list again (`lookup.js`), the A–Z view of the data the screens draw from (`sorted.js`), device-only settings (`device.js`), which shift a till or Back Office works in (`shifts.js`), the Android app link (`native.js`), owner alerts, translations, shared screen parts (`ui.jsx`)
- `items/` — item list and editor (the editor's parts: `ItemFields.jsx`, `PackAndBundle.jsx`, `VariantFields.jsx`; import's paste box and check screen: `ImportPreview.jsx`), catalogue (scans, search, prices), units, price history, price tags, posters, promotions, bulk pricing
- `sales/` — the till (`POS.jsx`, `Payment.jsx`) and its parts: item tiles and rows (`ItemTile.jsx`), the ticket's lines (`TicketLines.jsx`, the pop-up of one: `TicketLinePopup.jsx`, its discounts: `TicketDiscounts.jsx`), the shelf (`ShelfParts.jsx`), the search grid (`SearchGrid.jsx`), the screens after paying (`PayScreens.jsx`), its pop-ups (`TicketPrompts.jsx`, `LineModal.jsx`, `CustomerModal.jsx`, `OpenTicketsModal.jsx`, `ShelfSettings.jsx`), the scanner's keyboard listener (`useWedgeScanner.js`), the questions before charging (`chargeChecks.js`), the ticket being rung up (`ticketDraft.js`), a saved ticket's record and history (`ticketRecord.js`, `ticketEvents.js`), the shelves (`shelf.js`) · ticket totals and receipts (`ticket.js`), the printed receipt (`ReceiptPaper.jsx`), promotions, refunds, receipts screen, customer display link
- `money/` — every money write (`money.js`), payment kinds, shifts and the cash drawer (`Shifts.jsx`, its parts: `ShiftParts.jsx`), vouchers, expenses and profit & loss, quotations / invoices / bills
- `customers/` — customers, credit (hutang) and prepaid · `stock/` — stock & valuation, receiving (with `ocr/`; the scanned invoice check: `ReceiveReview.jsx`, `ReviewParts.jsx`), purchase orders, transfers, suppliers, expiry, bundles · `staff/` — employees, time clock, manager PIN
- `reports/` — sales summary, reports, monthly, accounting export, void log · `devices/` — printers, scanner, displays · `ai/` — the AI assistant · `settings/` — settings (`SettingsPage.jsx`, `SettingsCards.jsx`), setup, shops and roles, cloud sync screen

## Working on the code
- One screen or one set of rules per file. `npm run lint` also runs `node scripts/dev/graph.mjs --check`: no import loops, no two files whose names differ only by capital letters (a Mac cannot build those), no source file over 75 KB. `node scripts/dev/graph.mjs` prints the whole picture (biggest files and functions, what `core/` takes from the feature folders).
- `node scripts/dev/extract.mjs <file> <Component> --list` shows the big parts of a component's picture and what each would need; `node scripts/dev/extract.mjs <file> <Component> <line> <NewName>` takes the part that starts on that line out into a component of its own in the same file (its props: the names of the component it uses). Then `move.mjs` gives it a file of its own.
- `node scripts/dev/move.mjs <from> <to> <Name>[,<Name>…]` moves top-level code to another file and rewrites every import; `node scripts/dev/rename.mjs <old path> <new path>` renames a file the same way. `node scripts/dev/bundlediff.mjs <distA> <distB>` lists every place two builds differ. `node scripts/dev/screens.mjs <old build> <new build> [en|ms]` opens every screen of both with the same data, clock and taps and compares them letter for letter.
- Speed: `npm run bench` (the rules, on a shop's worth of data), `npm run bench:browser`, `npm run bench:screens`, `npm run bench:typing` (the built app in a browser slowed to a shop tablet; add `90` for 90 days of sales; `BENCH_BUILD=<dist>` measures another build). The typing benchmark shows the first round after signing in by itself: what a tile costs the first time it is drawn does not show later. The practice shop they use (`tests/bench/shopdata.mjs`) has 5,400 items, sales history and promotions; a kind of data it lacks (bundles, items with sizes) is a kind of slowness they cannot show. Numbers before and after the December 2026 clean-up: `docs/superpowers/plans/2026-12-19-baseline.txt`.
- Once the shop data is on screen, a list or a record in it is never changed in place: every change goes through `setDb` (immer), which makes new ones. `lookup.js`, `sorted.js` and `items/catalog.js` keep what they worked out per list or record and rely on it. Bringing saved data up to date at a start is the one place that changes records in place, before anything is shown; the rule for adding a step there is written above `migrate` in `core/data.js`.

## AI assistant (Claude)

Uses the monthly API credit that comes with Claude Max. The Claude key is kept in
Supabase only (never in the app). One-time setup (owner):

1. claude.ai (web) → Settings → Billing → API credits → Link a Claude Console organisation.
2. platform.claude.com → API keys → Create key.
3. Supabase → Edge Functions → Deploy a new function → Via Editor, name `ai`, paste
   `supabase/functions/ai/index.ts`, Deploy. Turn **off** "Verify JWT" for it.
4. Edge Functions → Secrets → `ANTHROPIC_API_KEY` = the key.
5. SQL Editor → run `supabase/setup.sql` again (adds the AI report function and the 7:00 schedule).
6. Back Office → AI assistant → What AI can do → Check connection.

Where things are: AI assistant (Ask AI, Morning report, Item check-up), Receive stock → READ WITH AI,
Items → FROM PHOTO, Items → Posters, Inventory → Expiry → SUGGEST CLEARANCE, Reports → Shifts
(why is the cash off), Reports → Expenses / Profit & loss, Settings → Owner alerts (Telegram + WhatsApp via CallMeBot).
