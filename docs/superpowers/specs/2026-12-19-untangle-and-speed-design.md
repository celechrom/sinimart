# Untangle the code and fix the slow spots (design, approved 19 Dec 2026)

## Intent

The owner asked: "Check the app, can you simplify and untangle all the code. Make it faster without breaking it."
Nothing feels slow to the owner on the real tills today. The point is that changes stay quick and safe to make
(most changes are made by AI sessions, and today's one-file fix was awkward), and that the app stays fast as the
devices fill up with history.

## What was found (commit e4e4057, 19 Dec 2026)

Baseline: lint 0 errors and 165 warnings, 154 unit and database tests pass, 91 browser tests pass, the app builds.

Structure (after the 6 Dec untangle): 122 source files, 0 import loops, 0.4% copied code. What is left:

- One function, the selling screen, is 63,500 characters with 18 pieces of state; its file holds 11 more
  components (101 KB). Seven more components are 18 to 34 KB (item editor, invoice review, item list, shifts,
  the till shell, payment, settings).
- 1,361 lines are longer than 200 characters, 127 longer than 400. An edit has to quote a whole line.
- 5 pairs of files differ only by capital letters (`Documents.jsx` / `documents.js`, `Expenses`, `Vouchers`,
  `TicketArchive`, `Expiry`). On a disk that ignores capitals (a Mac) the build picks the wrong one and fails.
- 165 lint warnings: 81 are a development-only notice (fast refresh), 26 are components created inside a render,
  33 are impure calls in a render, the rest are small.
- 281 look-ups of the form `list.find((x) => x.id === id)`, many inside loops that draw a screen.
- `src/core` imports from feature folders in 8 places (the receipt paper lives in `core/ui.jsx`, the data
  migration in `core/model.js` pulls in shelves, payment kinds and prices).
- Two tests read the source line by line and so depend on the one-line style.

Speed, on a simulated shop tablet (browser slowed 4 times; 5,400 items; "today" = 7 days of sales, "later" = 90):

| What | Today | Later | Cause |
|---|---|---|---|
| Back Office → Activity log opens | 0.65 s frozen | 6.5 s | every receipt and stock move is turned into text before the date filter; item names are searched one by one |
| First save after the app starts (3 s after opening, the device heartbeat) | about 0.2 s frozen | about 1.5 s | the first save after a start is always a whole copy of the shop data |
| Each sale, and each sale arriving from another shop | about 0.15 s of work | the same | all 5,400 items are sorted A–Z again and the shop's price and stock view is rebuilt for every item |
| Till search, first letters | 0.11 s | 0.11 s | every item's name, SKU and barcodes are lower-cased again per letter; ranking re-splits names in the sort |
| Back Office → Price tags, Slow-moving stock, Bulk pricing | 0.13 to 0.28 s | up to 0.3 s | list × list look-ups |
| Malay screens | +10 to 15% on redraws | | 118 patterns are tried on every text that has no translation (item names, prices) |

Not a problem in the shops: `takeReceiptNo` grows with history, but tills connected to the cloud number receipts
with `nextDeviceNo`. It is fixed anyway (it is two lines), for tills without the cloud.

## Goals

- The slow spots above are fixed and measured before and after with the benchmarks in `tests/bench`.
- A typical change lands in one small file. No component over about 15 KB without a reason.
- The code reads at normal line lengths; an edit quotes a few short lines.
- The app builds on a Mac. Lint is at 0 warnings and stays there.
- Every look-up by id on a drawing path is O(1), through one helper.

## Non-goals

- New features, new wording, new layout. No change to stored data, cloud tables or the Supabase function.
- Loading history separately at start-up (it would cut start-up further, but changes how data is stored).
- Cutting the days of history a till keeps.
- TypeScript, a state library, or any new runtime dependency.
- The Android wrapper, `public/sw.js` and `supabase/` are not touched (changing `sw.js` re-installs the service
  worker on every device).

## Anti-goals

- A sale, stock move or setting lost or doubled. Anything in the save path (`persist.js`, `useSharedDb.js`) is
  changed only with a test that fails without the change and with the two save modes both passing.
- English wording changing by accident: each English sentence is the key of its Malay translation.
- Several updates in a row: each update pauses every till until UPDATE NOW is tapped. One update.
- A formatting change that hides a code change. Formatting is its own commit, proven by comparing builds.

## Constraints

- Work on branch `untangle-speed-dec19`. `main` is what the shops run and every push to it is a release.
- The owner decides when it goes to the shops ("Hold until I say send").
- After every step: lint, `npm test`, build, the browser tests that touch the changed area. The whole browser
  suite at each milestone, and both save modes (`SM_LOG_SAVES=0`) at the end. GitHub's Tests workflow on the branch
  before asking the owner.
- Other chats may push to `main` meanwhile (the owner was asked not to). If they do, format their tip with the same
  settings and merge.

## Approaches

1. **Small proven steps on a side branch, one release (chosen).** Format first, then mechanical file splits with a
   script that moves top-level declarations and rewrites imports, then the speed fixes each with a test, then the
   deeper split of the selling screen under the till's browser tests. Each step is one commit that passes
   everything. Trade-off: slower than a rewrite, and the selling screen is only divided, not redesigned.
2. **Rewrite the data flow** (screens subscribe to the parts of the data they use; history in its own store, loaded
   after the first screen). Biggest speed gain at start-up, but it changes storage and every screen at once. It works
   against "without breaking it".
3. **Report only.** The owner has had two reports this month and asked for the work.

## Design

### A. Formatting (first commit)

Prettier 3, `semi: false`, `singleQuote: true`, `printWidth: 120`, `trailingComma: all`, on the `.js`, `.jsx` and
`.mjs` files of `src/`, `tests/`, `scripts/` and on `vite.config.js`. Not the stylesheet (its rule order matters and
it was left as one file on purpose), not `public/`, `supabase/`, `android/`. `npm run format`, and a check in
`npm run lint` so it stays formatted (the Tests run shows it; a release never waits for it).

Proof that nothing else changed: build the three apps before and after with the same stamp. Tried on a scratch
copy: the customer display is byte-identical; the till differs in 31 places and Back Office in a similar number,
every one a space that became its own text piece (`{' '}`), which draws the same and translates the same. The
check script (`refactor/bundlediff.py` in the session, kept in `scripts/` if useful) lists them all.

Known fallout, fixed in the same commit: `tests/unit/noemoji.test.mjs` judges line by line (a message to the
owner's phone is recognised by `notify(` on the same line) and must judge by statement; 7 `eslint-disable-line`
comments end up on the wrong line.

### B. Names and layout

- Rename the logic file of each capital-letter pair so no two paths differ only by case; a unit test keeps it so.
- Move top-level components out of the big files into files named after them (the script does the imports):
  the selling screen's pop-ups, the item editor, purchase orders vs transfers, receiving rules vs screens, the AI
  tools one per file, settings cards, document screens, label rules vs screens.
- `ReceiptPaper` and the print helpers leave `core/ui.jsx` for `sales/`. `core/model.js` is divided by reason to
  change (shops, permissions, stock and shop view of items, migration). `Login` goes with the staff screens.
  After this `core` imports a feature only where data is brought up to date (the migration), and that file says so.
- Lint: components created in a render are hoisted; impure calls in a render are fixed or, where the screen means
  "now", marked with the reason; `react/only-export-components` is switched off (helpers live beside their screen
  on purpose); the rest fixed. Then `oxlint --deny-warnings` in `npm run lint`.

### C. Speed

- **Look-ups:** `core/lookup.js` gives `byId(list)`: a Map kept per list (WeakMap on the list, which never changes
  in place). Used on drawing paths and in reports; never on a draft inside `setDb`.
- **Activity log:** check the date before building any text; item names through `byId`.
- **Items A–Z:** when the new item list has the same ids, names and parents in the same places as the last one
  (a stock change), reuse the last order instead of sorting again.
- **Shop view of items:** one view object per item and shop, kept while the item is unchanged; the selling screen
  recomputes only when the items change.
- **Search:** each item's search text is prepared once per item; results are ranked once per item, not per
  comparison. Same results in the same order.
- **Translation:** remember the answer per text; try only the patterns whose fixed beginning matches.
- **First save after start:** the device remembers exactly what it read (the top level and every list, by
  reference, taken before the data is brought up to date). The first save then writes a change record against
  that, like every later save. A whole copy is still written when a once-only migration ran (detected by comparing
  the non-list parts, where such migrations mark themselves, before and after), when the data did not come whole
  from IndexedDB, and for a very big change. History dropped at start-up becomes part of that record.
  `changeSize` counts removed records too.
- `takeReceiptNo` reads the plain list instead of a draft of every receipt.

Each of these gets a unit test that compares it with the plain, slow way on random data (the pattern of
`tests/unit/speed.test.mjs`), and the save change gets browser tests in `tests/e2e/changelog.test.mjs`
(restart then sell then restart; a migration at start; history dropped at start; both save modes).

### D. The selling screen

After B it is one function of about 63 KB. It is divided along its own seams, one commit each, with the till's
browser tests after every one: the ticket draft (plain functions), the barcode-wedge listener (a hook called from
the same component, so listener order is unchanged), the checks before charging (one async function), the item
tile (a memoised component), the shelf area with its own editing state, the search grid, the ticket panel.
State that two parts share stays in the screen. If a seam turns out to need more than about eight props or
changes the order of effects, it is left where it is and noted.

### E. Release

Not part of this work until the owner says send. Then: `backup-shops-1` and `-2` are moved to the two versions
before it, the branch is merged to `main` as one push, the Web apps and Tests runs are watched, and the owner's Mac
copy is pulled.

## Left to the builder

The exact file names, which medium components are worth splitting, and the order inside each part. Anything that
would change what staff see is out of scope and is reported instead of done.
