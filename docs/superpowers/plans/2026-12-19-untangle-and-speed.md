# Untangle and Speed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The same app, in small readable files, with the measured slow spots fixed, ready to go to the shops as one update.

**Architecture:** Format first so every later diff is small. Then mechanical moves with a script that rewrites imports. Then speed fixes, each proven equal to the plain way by a test. Last, the selling screen is divided along its own seams. One commit per step; every commit passes lint, unit tests, build and the browser tests of its area.

**Tech Stack:** React 19, Vite 8 (rolldown), immer 11, oxlint, Prettier 3, node:test, Playwright with `CHROME_PATH=/usr/bin/google-chrome`.

**Spec:** `docs/superpowers/specs/2026-12-19-untangle-and-speed-design.md`

## Global Constraints

- Branch `untangle-speed-dec19`. Never push to `main`: the owner says when ("Hold until I say send").
- No change to what staff see: no wording, layout, stored data, cloud table or Supabase function changes.
- Not touched: `public/`, `supabase/`, `android/`, `src/index.css`.
- `src/core/pins.js` and `src/core/persist.js` keep their paths and `persist.js` keeps the word `logRange`
  (the roll-back check in `.github/workflows/pages.yml` looks for them).
- Storage names stay: IndexedDB `sinimart-data` / `kv` / `db`, `stamp`, `['log', stamp]`, `outbox`; localStorage `sinimart-*`.
- After every task: `npx oxlint -D no-undef` shows no undefined name, `npm run lint`, `npm test`, `npm run build`,
  and the browser tests named in the task. Milestones (after Tasks 1, 5, 9, 10): the whole browser suite.
- Commits by path, author `Claude <noreply@anthropic.com>`.

## Review Focus

- A till updates with change records on the device written by the version before: every record is read, nothing is
  rewritten whole at start, and the next sale is there after a restart. → Task 9, `changelog.test.mjs`.
- Back Office and the till open on one device, each saving in turn after a start: no sale lost, either save mode.
  → Task 9 runs `changelog.test.mjs` and `tabs.test.mjs` with `SM_LOG_SAVES=0` and `1`.
- A Malay till after formatting: a sentence whose trailing space became its own piece still shows in Malay.
  → Task 1 runs `malay.test.mjs` (unit and browser); Task 8 pins `tr()` against the uncached way.
- A cashier types part of a barcode or a name with symbols and presses Enter: the same single item is picked.
  → Task 7 search test uses names with `(`, `%`, digits, and barcodes.
- A ticket being rung up when the till updates: it is still on screen afterwards. → Task 4 pins the draft's storage
  name `sinimart-draft-<shop>` and its round trip.

---

### Task 0: Tools and baseline

**Files:**
- Create: `scripts/dev/graph.mjs` (import map: loops, unused exports, case clashes, core → feature imports)
- Create: `scripts/dev/move.mjs` (move top-level declarations to another file and fix every import)
- Create: `scripts/dev/bundlediff.mjs` (every place two builds differ, with context)
- Create: `tests/bench/screens.bench.mjs` (busy time when each screen opens), `tests/bench/typing.bench.mjs` (search letters, English and Malay)
- Modify: `package.json` scripts `bench:screens`, `bench:typing`

**Interfaces:**
- Produces: `node scripts/dev/move.mjs <from> <to> <Name>[,<Name>…]`: moves the named top-level declarations (with
  the comments directly above them), adds `export` where another file now needs a name, writes the imports the
  moved code needs into `<to>` (creating or appending), removes imports `<from>` no longer uses, and rewrites
  `import { Name } from '<from>'` in every file under `src/` and `tests/`. Exits non-zero and changes nothing if a
  moved declaration uses a non-exported local that stays behind and is reassigned (`let`).
- Produces: `node scripts/dev/bundlediff.mjs <dirA> <dirB>` prints `N differences` per app and each one.

- [ ] Step 1: Write the four scripts. Run `node scripts/dev/graph.mjs`: 0 loops, 5 case clashes, 8 core → feature imports.
- [ ] Step 2: Record the baseline in `docs/superpowers/plans/2026-12-19-baseline.txt`: `npm run bench`, `npm run bench 90`,
  `bench:browser` (7 and 90), `bench:screens` (7 and 90), `bench:typing`.
- [ ] Step 3: Commit.

### Task 1: Formatting only

**Files:**
- Create: `.prettierrc.json` `{ "semi": false, "singleQuote": true, "printWidth": 120, "trailingComma": "all" }`
- Modify: `package.json`: devDependency `prettier`; `"format": "prettier --write \"src/**/*.{js,jsx}\" \"tests/**/*.mjs\" \"scripts/**/*.mjs\" vite.config.js"`; `"lint": "oxlint && prettier --check …same globs…"`
- Modify: every `.js`/`.jsx`/`.mjs` under `src/`, `tests/`, `scripts/`; `vite.config.js`
- Modify: `tests/unit/noemoji.test.mjs` (judge by statement, not by line)

- [ ] Step 1: Build with `SINIMART_STAMP=1766100000 SINIMART_COMMIT=x SINIMART_RELEASE=x` → keep as `/tmp/before`.
- [ ] Step 2: `npm run format`. Build the same way → `/tmp/after`.
- [ ] Step 3: `node scripts/dev/bundlediff.mjs /tmp/before /tmp/after`. Expected: `cds` 0 differences; every difference in
  `pos` and `backoffice` is a space that became its own string in a `children` list. Read each one. Anything else: stop.
- [ ] Step 4: `noemoji.test.mjs`: a mark is allowed inside a call to `notify(`, `sendWhatsApp(`, `sendTelegram(` or a
  `const msg =` statement (found by bracket matching from the call), and nowhere else in a `.jsx` file. It must
  still fail when `<b>✓</b>` is added to a screen (try it, then remove).
- [ ] Step 5: Move each `eslint-disable-line` that formatting separated from its line. Lint back to 165 warnings, 0 errors.
- [ ] Step 6: `npm test` 154 pass. Whole browser suite 91 pass. Commit ("Formatting only: …").

### Task 2: No two files that differ only by capitals

**Files:**
- Rename: `src/money/documents.js` → `src/money/docRules.js`; `src/money/expenses.js` → `src/money/expenseSums.js`;
  `src/money/vouchers.js` → `src/money/voucherLedger.js`; `src/stock/expiry.js` → `src/stock/batches.js`;
  `src/sales/TicketArchive.jsx` → `src/sales/PastTickets.jsx` (component `TicketArchive` → `PastTickets`)
- Modify: `scripts/dev/graph.mjs` (`--check`), `package.json` (`lint` also runs `node scripts/dev/graph.mjs --check`)
- Modify: every importer under `src/` and `tests/`; `README.md` source map

The structure checks live in `npm run lint`, never in `npm test`: a release waits for `npm test`, and a file name
must not be able to hold back a fix the shops need.

- [ ] Step 1: `graph.mjs --check` exits 1 when two paths under `src/`, lower-cased and without their extension, are the same,
  or when there is an import loop. Run: FAIL listing 5 pairs.
- [ ] Step 2: `git mv` and rewrite the imports. Run: PASS.
- [ ] Step 3: Verification of the global constraints; browser tests `documents`, `docsave`, `ticketarchive`, `summary`. Commit.

### Task 3: Lint at zero

**Files:**
- Modify: `.oxlintrc.json` (`"react/only-export-components": "off"`), `package.json` (`oxlint --deny-warnings`)
- Modify: `src/core/format.js` (add `export const now = () => Date.now()`), the 33 places that read the clock while
  drawing (`Date.now()` → `now()`, `new Date()` → `new Date(now())`)
- Modify: `src/money/Shifts.jsx`, `src/money/Expenses.jsx`, `src/reports/Reports.jsx` (components made inside a render are
  hoisted to the file's top level and get what they used as props)
- Modify: `src/core/i18n-ms.js` (the second `'Paid'` key: keep the one that wins today, i.e. the later one)
- Modify: the files with the remaining warnings (unused names, refs read while drawing, missing dependencies)

- [ ] Step 1: Fix group by group; after each group the browser tests of that screen (`money`, `payinout`, `floatcash`,
  `screens`, `malay`).
- [ ] Step 2: A warning that cannot be fixed without changing behaviour keeps a one-line `oxlint-disable-next-line` with the
  reason. Expected at the end: `npm run lint` passes with `--deny-warnings`.
- [ ] Step 3: Whole unit suite, `screens.test.mjs`, `reachable.test.mjs`. Commit.

### Task 4: Big files into named files (moves only)

**Files (each line is one commit; `move.mjs` does the imports):**
- `src/sales/POS.jsx` → `src/sales/ticketDraft.js` (`emptyTicket`, `loadDraft`, `saveDraft`), `src/sales/TicketPrompts.jsx`
  (`PriceModal`, `WeightModal`, `ScanModal`, `NamePrompt`, `DiscValueModal`, `discValueWhy`, `SaveTicketModal`),
  `src/sales/LineModal.jsx`, `src/sales/CustomerModal.jsx`, `src/sales/OpenTicketsModal.jsx`, `src/sales/ItemTile.jsx`
  (`TileArt`, `inkOn`); `MAX_QTY`, `BIG_QTY` → `src/sales/ticket.js`
- `src/items/Items.jsx` → `src/items/ItemModal.jsx` (`ItemModal`, `comb`, `m2`), `src/items/PackSizes.jsx`
- `src/stock/Purchasing.jsx` → `src/stock/poRules.js` (`PO_STATUS`, `pad`, `incomingOf`, `poSubtotal`, `poExtra`,
  `receiveOnPO`, `poText`), `src/stock/PurchaseOrders.jsx` (`PurchaseOrders`, `POEditor`, `ReceivePO`),
  `src/stock/Transfers.jsx` (`TO_STATUS`, `Transfers`, `TransferEditor`, `ReceiveTransfer`); `Purchasing.jsx` is removed
- `src/stock/Receive.jsx` → `src/stock/receiving.js` (`applyReceiving`, `findDuplicate`, `findPO`),
  `src/stock/ReceiveReview.jsx` (`Review`, `Conf`, `FLAG`), `src/stock/ItemPicker.jsx`
- `src/ai/AiTools.jsx` → `src/ai/aiParts.jsx` (shared small parts), one file per tool: `AiReorder`, `AiPromo`, `MonthEnd`,
  `StatementCheck` (with `compareStatement`), `ShelfCheck`, `ExpiryPhoto`, `HelpBox`, `PhotoMatch`; `AiTools.jsx` is removed
- `src/ai/AiAssistant.jsx` → `AiHome`, `AskAi`, `MorningReport`, `ItemCheckup` (with `soldTogether`, `mergeItems`,
  `DupeGroup`), `ShiftCashAi`, `NewItemFromPhoto`; `suggestClearance` → `src/ai/ai.js`; `AiAssistant.jsx` is removed
- `src/settings/Setup.jsx` → `GoLive.jsx`, `thisDevice.js` (`useDeviceHeartbeat`, `deviceShop`, `wasRemoved`),
  `RemovedScreen.jsx`, `DevicesPage.jsx` (with `AppLinkCard`, `appBase`), `DuitNowCard.jsx`, `PriceLevelsCard.jsx`,
  `AlertsCard.jsx`, `PosOptionsCard.jsx`; `Setup.jsx` is removed
- `src/money/Documents.jsx` → `DocPaper.jsx`, `DocView.jsx`, `DocEditor.jsx`, `BusinessDetails.jsx`
- `src/settings/SettingsPage.jsx` → `settingsRules.js` (`settingsErrors`, `cleanSettings`, `negMode`, their constants),
  `DangerZone.jsx`
- `src/items/Labels.jsx` → `tagLayout.js` (sizes, fields, layout, `fieldVal`, `secText`), `LabelBody.jsx` (`Barcode`,
  `LabelBody`, `rasterLabel`), `TagDesigner.jsx`
- `tests/unit/*.test.mjs` imports follow

**Interfaces:**
- Produces: `src/sales/ticketDraft.js` exports `emptyTicket()`, `loadDraft(storeId)`, `saveDraft(storeId, ticket)`; the
  storage name stays `'sinimart-draft-' + storeId`.

- [ ] Step 1: Add to `tests/unit/ticket…` a test `'a ticket being rung up is kept under sinimart-draft-<shop> and read back'`
  (with a stand-in `localStorage`, as `tests/unit/drawer.test.mjs` does). It passes before and after the move.
- [ ] Step 2: One source file at a time: move, verify the global constraints, run that area's browser tests, commit.
- [ ] Step 3: `graph.mjs --check` also fails for a source file over a size limit, with `i18n-ms.js` (the dictionary) exempt.
  The limit is set after Task 10 to the biggest file left, rounded up to the next 5 KB.
- [ ] Step 4: Whole browser suite. Update the README source map.

### Task 5: `core` stops leaning on features

**Files:**
- `src/core/ui.jsx` → `src/sales/ReceiptPaper.jsx` (`ReceiptPaper`, `printReceipt`)
- `src/core/model.js` → `src/core/shops.js` (`ALL`, `DEFAULT_STORES`, `storeName`, `userStores`, `legalName`, `legalSsm`,
  `LEGAL_NAME`, `LEGAL_SSM`), `src/core/perms.js` (`POS_PERMS`, `BO_PERMS`, `DEFAULT_ROLES`, `roleOf`, `can`,
  `canBackOffice`, `isCashierRole`, `posBackOffice`, `lockMinutes`), `src/stock/levels.js` (`stockOf`, `addStock`,
  `setStock`), `src/items/catalog.js` (`viewItems`), `src/core/data.js` (`migrateMulti`, `upper`, `nameCase`);
  `model.js` is removed
- `src/core/Login.jsx` → `src/staff/Login.jsx`

- [ ] Step 1: Move with `move.mjs`. `graph.mjs`: 0 loops; the only core → feature imports left are in `core/data.js`
  (bringing data up to date), `core/cloud.js` (payments on a saved ticket only add up), `core/alerts.js`, `core/demo.js`.
  Each of those gets one comment line saying why.
- [ ] Step 2: Verify; whole browser suite (milestone). Commit.

### Task 6: Look-ups, Activity log, list × list pages

**Files:**
- Create: `src/core/lookup.js`, `tests/unit/lookup.test.mjs`
- Modify: `src/reports/activityFeed.js`, `src/items/Labels.jsx` (the tag queue), `src/stock/Inventory.jsx`,
  `src/items/BulkPricing.jsx`, and drawing paths that look up inside a loop (found with `grep -n "\.find((\w*) => \w*\.id ==="`)
- Test: `tests/unit/activity.test.mjs`

**Interfaces:**
- Produces: `byId(list): Map<id, record>`: the same Map for the same list object; a fresh Map for an immer draft.
  `groupBy(list, key): Map<value, record[]>` kept the same way, per list and key name.

- [ ] Step 1: Test `'byId finds what find() finds, and keeps one Map per list'` and `'byId never keeps a Map of a draft'`. FAIL, write, PASS.
- [ ] Step 2: Test `'the activity feed equals building every line and filtering afterwards'`: 300 random records over 120
  days across every source, `since` at 5 cut-offs, with and without cost; compare with the current function kept in the
  test as the reference. Then rewrite `activityFeed` to test the date first and use `byId`. PASS.
- [ ] Step 3: Replace look-ups on drawing paths. `bench:screens 90`: Activity under 300 ms, Price tags under 100 ms.
- [ ] Step 4: Verify; browser tests `activity`, `screens`, `summary`. Commit.

### Task 7: Items A–Z, the shop view, search

**Files:**
- Modify: `src/core/sorted.js`, `src/items/catalog.js`, `src/sales/POS.jsx`, `src/sales/PosExtras.jsx`, `src/money/DocEditor.jsx`
- Test: `tests/unit/speed.test.mjs`, `tests/unit/catalog.test.mjs`

**Interfaces:**
- `sortedView(db)` unchanged. Inside: when the new item list has the same `id`, `name` and `parentId` at every place as
  the last list sorted, the last order is applied to the new records.
- `viewItems(db, storeId)` unchanged in what it returns; a view object is kept per item object and shop.
- `searchItems(items, q, limit)` unchanged in results and order.
- Produces: `variantsOf(items): Map<parentId, item[]>` in `catalog.js` (through `groupBy`).

- [ ] Step 1: Test `'items A–Z after any change equals a fresh sort'`: 2,000 random steps (stock change, rename, add, remove,
  variant added) on 300 items with clashing names; each step `sortedView(db).items` deep-equals the plain sort.
- [ ] Step 2: Test `'the shop view of every item equals a fresh one after any change'` (same steps, 3 shops and ALL).
- [ ] Step 3: Test `'search gives the same items in the same order as the plain way'`: 400 items with `(`, `%`, digits,
  shared prefixes, barcodes and SKUs; 200 random queries including upper case, spaces and part barcodes; the reference
  is today's `searchItems` kept in the test.
- [ ] Step 4: Implement the three. In `POS.jsx` the shop items depend on `db.items` and the shop, not on all of `db`;
  variants and shelf tiles use `variantsOf` and `byId`.
- [ ] Step 5: `npm run bench`, `bench:typing`: record. Verify; browser tests `scan`, `scanfocus`, `shelf`, `journey`,
  `discounts`, `sharedstock`, `salessearch`. Commit.

### Task 8: Translation short cuts

**Files:**
- Modify: `src/core/i18n.js`
- Test: `tests/unit/malay.test.mjs`

- [ ] Step 1: Test `'tr() answers the same with its short cuts as without'`: every dictionary key, every pattern with made-up
  values, 500 item-like names and prices, upper-case forms; reference is today's `tr` kept in the test.
- [ ] Step 2: Remember the answer per text (a Map capped at 5,000 entries, cleared when full). Try a pattern only when the
  text starts with the pattern's fixed beginning (read from `re.source`; a pattern with none is always tried).
- [ ] Step 3: Verify; browser test `malay`. `bench:typing`: record. Commit.

### Task 9: The first save after a start

**Files:**
- Modify: `src/core/persist.js`, `src/core/useSharedDb.js`, `src/sales/ticket.js` (`takeReceiptNo`)
- Test: `tests/unit/speed.test.mjs`, `tests/e2e/changelog.test.mjs`

**Interfaces:**
- Produces in `persist.js`: `readStored(): Promise<{ db, n, exact }>`: `db` as `readRaw()` gives it, `n` the number of change
  records on the device, `exact` true only when the data came from IndexedDB and its stamp equals the stored `stamp`.
- `shapeOf(db)`: a new top-level object with every list copied (same records), for `changesBetween(shapeOf(read), now)`.
- `smallParts(db)`: one string of every non-list part with its keys in order (`_stamp` left out).
- `changesBetween(a, b)` leaves out a list with nothing replaced, removed or added. `changeSize` counts removed records.

- [ ] Step 1: Unit test `'what the device holds, plus the first change record, is the data as it is now'`: random shop data;
  take `shapeOf`; then bring it up to date in place the way `migrate` does (defaults added in place, a list filtered, a
  key added, a key removed, settings replaced) and make one immer change; `applyChanges(clone(stored), changesBetween(shape, now))`
  must equal `now` for every list's length and order and for every replaced part. 500 rounds.
- [ ] Step 2: Browser tests in `changelog.test.mjs`:
  `'a restart does not write the whole shop data again'` (after a restart and one sale, the `db` record's stamp is
  unchanged and one more `log` record exists; after a second restart the sale is there);
  `'history dropped at start-up stays dropped after the next restart'` (a receipt dated 200 days ago on a cloud-configured
  device is gone after start, a sale is made, restart: old receipt still gone, sale there);
  `'a once-only migration at start is written whole'` (stored settings without `permsV5`: after start and one change the
  `db` record's stamp has changed and holds `permsV5`).
  Run: the first FAILS today.
- [ ] Step 3: Implement. In `useSharedDb` start: take `shapeOf` and `smallParts` before `migrate`; after `show(d)`, when the
  stamp was kept, `exact` is true and `smallParts(d)` is the same string, set `kept.current = { db: shape, n }`.
- [ ] Step 4: `takeReceiptNo`: read `original(d.receipts)` when `d` is a draft, then the records added in this draft.
  Unit test `'takeReceiptNo skips a number used by a receipt added in the same change'`.
- [ ] Step 5: `changelog`, `tabs`, `tills`, `sharedcopy`, `journey`, `hutang` with `SM_LOG_SAVES=1` and `=0`. `bench:browser 90`:
  START and the busy time of the first sale after a start. Whole browser suite (milestone). Commit.

### Task 10: The selling screen

**Files:**
- Modify: `src/sales/POS.jsx`
- Create: `src/sales/useWedgeScanner.js`, `src/sales/chargeChecks.js`, `src/sales/ItemTile.jsx` (adds `ItemTile`, `ItemRow`),
  `src/sales/ShelfArea.jsx`, `src/sales/SearchGrid.jsx`, `src/sales/TicketPanel.jsx`

**Interfaces:**
- `useWedgeScanner(onCode, off)`: the window `keydown` capture listener exactly as it is (registered again after every
  draw of the screen); `off` true while paying or a pop-up is open.
- `chargeChecks({ db, user, ticket, calc, calcIn, storeId }): Promise<ticket | null>`: the return-without-receipt and
  big-discount questions; null when the cashier backs out.
- `ItemTile`, `ItemRow`: `memo`'d; props `item`, `color`, `price` (text), `promo`, `low`, `sets`, `options`, `onTap`.
- `ShelfArea` owns `editing`, `selSlot`, `shelfMenu`, `shelfId`; `SearchGrid` owns the category chips; `TicketPanel` owns
  the swipe. The ticket, the search text and the open pop-up stay in `POS`.

- [ ] Step 1: One seam per commit, in the order above. After each: `journey`, `scan`, `scanfocus`, `shelf`, `ticket`,
  `ticketarchive`, `hutang`, `partpay`, `discounts`, `popups`, `touchkeys`, `reachable`, `tills`.
- [ ] Step 2: A seam that needs more than about eight props, or changes when an effect runs, stays in `POS` with a note here.
- [ ] Step 3: `bench:typing` and `bench:browser`: record. Whole browser suite, English and `WIDE_FONT=1`.

### Task 11: Prove it and hand over

- [ ] Step 1: Whole browser suite with `SM_LOG_SAVES=0` and default. `npm test`. `npm run lint`. Build.
- [ ] Step 2: All benches again; write before/after into `docs/superpowers/plans/2026-12-19-baseline.txt`.
- [ ] Step 3: `graph.mjs` report: loops, clashes, biggest files, biggest functions.
- [ ] Step 4: Push the branch; run the Tests workflow on it (`gh workflow run test.yml --ref untangle-speed-dec19`); wait for green.
- [ ] Step 5: README source map; project doc `claude/code-check-untangle-2.md`; tell the owner what changed, the numbers,
  what was left, and that it waits for "send".
