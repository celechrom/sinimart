# Sini Mart — POS + Back Office (3 shops) · Beta

Two React apps from one codebase. Brand colour #ff7518. Version 0.9.0-beta — a clean web app: no demo data.

| File | For |
|---|---|
| `pos.html` | Counter app: sales, payments, receipts, shifts, clock in/out, scan supplier invoices |
| `backoffice.html` | Owner/managers: reports, items, inventory, purchase orders, transfers, approvals, staff, roles, settings, cloud sync |
| `cds.html` | Customer display (second screen) |
| `index.html` | Launcher |
| `ocr-assets.js` | Offline invoice reader (loaded on demand) — keep in the same folder |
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

## First start (beta)
A new install has **no demo data and no built-in PINs**. The first screen asks the owner for their name, the business name and a 4-digit PIN (easy PINs like 1234 are refused).
Then: Item list → **Paste from Excel** (English or Malay headings, Loyverse exports too), add staff with their own PINs, upload each shop's DuitNow QR (Settings).
A second device: on the first screen tap **Connect to cloud** → sign in → *Download & connect* — shops, staff and items arrive; no new owner needed.
A device that still has the old demo data: Back Office → Settings → **Go live** → *Start fresh*.

Other set-up in Settings: POS options (auto-lock, receipt language, voucher validity), price levels (wholesale), owner alerts on Telegram, DuitNow QR per shop (with the sale amount filled in). Reports older than the days kept on a device come from the cloud — re-run `supabase/setup.sql` after updating.

## Web app — private address (iPhone, iPad, Android, PC)
Every push to `main` publishes the apps to GitHub Pages in a **private folder** named by the repository secret `APP_PATH`:
`https://celechrom.github.io/sinimart/<APP_PATH>/` — the folder name is never in the repo or the logs, the site root shows a blank *Not found* page, every page has `noindex` (search engines skip it) and `no-referrer` (the address isn't passed to other sites), and the deploy bundle is deleted after publishing.

One-time on GitHub: **Settings → Secrets and variables → Actions → New repository secret** `APP_PATH` = a long random name; **Settings → Pages → Source: GitHub Actions**; then Actions → *Web apps* → *Run workflow*.
To move to a new address (e.g. the link leaked): change `APP_PATH`, re-run the workflow, send staff the new link. The private address only hides the app — PINs and the cloud sign-in are the real protection.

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
    npm run build        # dist/: index.html, pos.html, backoffice.html, cds.html, ocr-assets.js — clean, no demo data
    npm run build:demo   # same, but a new install gets practice data (for automated tests only)

## Source map
- PosApp.jsx / BoApp.jsx — the two apps · useSharedDb.js — local store (IndexedDB, immer) + sync
- cloud.js, Cloud.jsx — Supabase sync engine & setup screen · persist.js — local storage
- model.js — shops, per-shop stock/prices, variants, roles & permissions · store.jsx — current shop
- POS.jsx, Payment.jsx — selling · BackOffice.jsx, Manage.jsx, Reports.jsx, reportkit.jsx — back office
- Purchasing.jsx — purchase orders & transfers · Receive.jsx + ocr/ — invoice scanning · TimeClock.jsx · Admin.jsx (roles, shops)
