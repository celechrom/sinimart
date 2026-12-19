# Untangle and speed, 19 Dec 2026: the working record

The ledger kept while the plan (`2026-12-19-untangle-and-speed.md`) was carried out: every decision that departs from
the plan ("Ruling", with what it costs if wrong), what was found and left alone, what was measured, and the outcome
of the independent review ("Final"). Paths under `/home/claude/` and `refactor/` are the session's own scratch files.

Spec: docs/superpowers/specs/2026-12-19-untangle-and-speed-design.md  ·  branch untangle-speed-dec19  ·  base e4e4057 (shops release shops-20261219-053556)
Baseline: lint 0 errors / 165 warnings; npm test 154 pass; browser 91 pass (355 s); CHROME_PATH=/usr/bin/google-chrome


Pre-flight (shared interfaces):
- T0 move.mjs → T4, T5: consumer needs "moves declarations + fixes imports in src/ and tests/" — matches.
- T0 graph.mjs → T2, T4 (--check): matches (check added in T2).
- T2 renames TicketArchive.jsx → PastTickets.jsx; T4/T10 only name browser test files (unchanged) — no conflict.
- T4 creates sales/ItemTile.jsx (TileArt, inkOn); T10 adds ItemTile, ItemRow to it — matches.
- T4 creates money/DocEditor.jsx; T7 modifies it — matches. T5 moves viewItems to items/catalog.js; T7 changes it there — matches.
- T6 byId/groupBy → T7 variantsOf (through groupBy) — matches.

Ruling: execution is inline (no per-task subagents; harness rule), plan not sent to the owner for review — the owner approved the design by tapping "Hold until I say send" and cannot review code — cost if wrong: owner reads the plan later and wants a different order; nothing is released without "send".

Ruling: structure checks (case clashes, loops, file size) run in `npm run lint`, not `npm test` — a release waits for npm test and a file name must never hold back a shop fix — cost if wrong: a clash reaches main and only the Tests run shows it.

Task 0: complete (commits 8217b99..1627ed8, tests: npm test → exit 0 — # duration_ms 5689.973224 (log: task-0-tests.log))

Task 1: bundlediff after final format: pos 31, backoffice 53, cds 0 — all string splits; e2e 91/91 (log e2e-format.log); lint 165 warnings as before

Task 1: complete (commits 1627ed8..18938a0, tests: npm test → exit 0 — # duration_ms 5908.673439 (log: task-1-tests.log))

Task 2: complete (commits 18938a0..0db88f3, tests: npm test → exit 0 — # duration_ms 5960.910402 (log: task-2-tests.log))

Task 3: Ruling: tests/e2e/reachable.test.mjs 'a pop-up holds the keyboard…' failed 3 of 6 runs alone on the commit BEFORE this task (0db88f3): the test looked at the focus in the same instant the pop-up was removed, the app gives it back one tick later (setTimeout 0 in Modal). Test now waits up to 1 s for the focus — app untouched — cost if wrong: a focus that returns only after >0 ms but <1 s is accepted (it always was, by luck).

Task 3: complete (commits 0db88f3..8a065d2, tests: npm test → exit 0 — # duration_ms 5646.233101 (log: task-3-tests.log))

Task 4: Ruling: README source map is updated once, after Task 5 (model.js is divided there) — avoids writing it twice — cost if wrong: none, it is in the same branch.

Task 4: whole browser suite 91/91 after all moves (e2e-last.log)

Task 4: complete (commits 8a065d2..fc1fb6a, tests: npm test → exit 0 — # duration_ms 6318.911847 (log: task-4-tests.log))

Task 5: whole browser suite 91/91 (milestone)

Task 5: complete (commits fc1fb6a..a161e32, tests: npm test → exit 0 — # duration_ms 5794.362688 (log: task-5-tests.log))

Task 6: Ruling: the bench's price-tag queue had a shape the app never keeps ({id:'tq_k', itemId}); it is now {id: itemId, at} — so "before" for the tags pages is re-measured with the same data on the shops' build (/home/claude/base-demo = e4e4057) instead of read from the baseline file — cost if wrong: none for the app; the baseline file's Labels lines (254/228 ms) are not comparable and the final report uses the re-measured ones.

Task 6: Ruling: look-ups replaced only on drawing paths with a loop over a big list (Labels, BulkPricing, Inventory, PurchaseOrders, Transfers, Promotions, Receipts' customer column). One action too: saving a tax for a category looked every item's parent up inside the change (items × items through immer) — moved to settingsRules.saveTax with tests (taxes.test.mjs) and one Map. Left as they are: look-ups inside setDb changes, rule functions that also run inside a change (docTotals, bundle rules, stockRules), small lists (categories, employees, shops), AI result screens, per-category counts — cost if wrong: a screen I did not measure stays slow; bench:screens lists every page over 50 ms.

Task 6: measured 90 days, slowed 4×, same bench on both builds, 3 runs: Activity 7548/7178/7017 → 61/60/72 ms; Price tags (BO) 237/222/212 → 51/51/58 ms; POS Price tags → 0. Slow-moving, pricing, promoai, inventory, salesbyitem unchanged (noise ±40 ms).

Task 6: found while replacing (not in the first findings): Bulk pricing 'choose a category' froze ~0.8 s and every letter typed in the promotion editor froze ~0.8 s (5,400 items, slowed 4×; an item without a parent made the whole list be read) → both 0 ms over the 50 ms mark now (refactor/editors.bench.mjs).

Task 6: browser tests activity screens summary popups reachable touchkeys print readable suppliers transfers transferextra transferscan 44/44

Task 6: complete (commits a161e32..c22225c, tests: npm test → exit 0 — # duration_ms 6339.628707 (log: task-6-tests.log))

Task 7: Ruling: the tests are in a file of their own (tests/unit/itemLists.test.mjs), not in speed.test.mjs / catalog.test.mjs as the plan says — the counter of name comparisons must be in place before core/sorted.js is loaded — cost if wrong: none.

Task 7: Ruling: matchOrder (core/sorted.js) is gone; the ranking is bestFirst in items/catalog.js (three groups kept in list order = what the stable sort gave), used by searchItems and the tile picker — cost if wrong: a search order differs; pinned by 'search gives the same items in the same order as the plain way' (200 queries × 3 limits) and 16 deliberate mistakes all caught.

Task 7: Ruling: a shop's view of an item is frozen (Object.freeze, top level). A screen that wrote to it would now throw instead of quietly showing a wrong number on other screens. Whole browser suite 91/91 with it (36 files fail on any page error) and no write found by reading POS, PosExtras, DocEditor, DocView, SalePages — cost if wrong: an untested path that writes to a view item throws a TypeError at the till.

Task 7: Ruling: one keep-per-list mechanism (lookup.ofList) now also serves the A–Z lists (core/sorted.js) and the stock history by item (stock/salesSpeed.js), which each had their own WeakMap — not in the plan's file list — cost if wrong: covered by salesSpeed.test.mjs, itemLists.test.mjs and the whole unit suite (178 pass).

Task 7: noticed, not touched: sortedView means to show the price levels A–Z (sortList(db.settings, …)) but sortList gives anything that is not a list back as it is, so price levels are shown in the order they were entered. Putting that right changes what staff see → for the report.

Task 7: measured (computer speed, same bench on both source trees, 7 / 90 days): items A–Z after a sale 6.7 / 8.0 ms → 0.1 / 0.2; shop view after a sale 0.7 → 0.2 / 0.3; search "a" 12.2 / 13.8 → 2.1 / 2.5, "mi" 3.8 / 4.3 → 2.6 / 1.8, "milo" 2.5 / 3.3 → 1.5 / 1.4. Till, slowed 4×: type "m" 112 → 96 ms to the next picture (long task 81 → 66): the rest is drawing 100 tiles (Task 10).

Task 7: whole browser suite 91/91 (run because of the frozen views; log e2e-last.log)

Task 7: complete (commits c22225c..e106bff, tests: npm test → exit 0 — # duration_ms 7875.416095 (log: task-7-tests.log))

Task 8: measured: working one text out, computer speed: an item name 3.7 → 0.8 µs, a price 2.3 → 0.45 µs (5 rounds over 2,000 texts). In the browser typing test (slowed 4×, steps of 8 ms) Malay screens show no difference outside the noise: type "m" 112/120 vs 112/104 ms. The profile says why: on a Malay till the translator's own time per letter is ~5 ms of ~130; the big items are the browser drawing 100 tiles and money() (toLocaleString: 15 µs a call) → Task 8b.

Task 8: noticed, not touched: (1) the rule that should translate WORDS IN CAPITALS from their normal form never fires (/[a-z]/ where /[A-Z]/ was meant), so capital-letter texts stay English unless listed themselves; fixing it changes what Malay staff see → for the report. (2) minor: MS[key] also finds what every object has ('toString', 'constructor'): such a text would be shown wrongly on a Malay screen; no item is called that.

Task 8: browser tests malay salessearch readable journey 13/13

Ruling: new Task 8b (not in the plan): money(), fmtDate() and fmtTime() make a new formatter at every call (toLocaleString: 15 / 42 / 44 µs each on this computer; a kept Intl formatter 0.4 / 1.3 / 1.5 µs). They are called for every price and time on every list. The formatter is made once; tests hold the text to toLocaleString for thousands of values, and the date ones follow a change of time zone — cost if wrong: a price or time written differently somewhere; that is what the tests pin.

Task 8: complete (commits e106bff..737588e, tests: npm test → exit 0 — # duration_ms 9577.626513 (log: task-8-tests.log))

Task 8b: measured 90 days, slowed 4×, 2 runs each: audit 144/137 → 68/60 ms; items 134/103 → 86/80; pricing 217/210 → 168/174; inventory 89/72 → 73/68; salesbyitem, monthly, promoai, slow unchanged (their time is adding up 36,000 receipts / 122,000 stock moves). Browser tests journey money summary documents docsave print salecomplete activity screens cdssleep partpay hutang payinout floatcash 30/30.

Task 8b: complete (commits 737588e..1fe237f, tests: npm test → exit 0 — # pass 186 # fail 0 # duration_ms 10083.578409 )

Task 9: Ruling: takeReceiptNo is left as it is (plan Step 4 dropped). Only a till without the cloud runs it and the shops' tills all have the cloud (they take nextDeviceNo). A quick version would read the receipts from before the change plus the ones added at the end; the exact way (through the change) cannot be kept cheaply with immer's public tools, and receipt numbers are not a place for "true for every caller today". One test added for what it must keep doing ('takeReceiptNo skips a number used by a receipt added in the same change') — cost if wrong: a till that is ever run without the cloud for months keeps its 0.04 s (computer) per sale for the number.

Task 9: FOUND, not changed (in the shops' version too, e4e4057): the once-only steps that mark themselves in the settings (permsV2–V5, qrAmountV1, shiftRuleV2, lockDefault5, receiptLangV2) never run on a shop that already exists. migrate() first lays an empty shop's settings under the saved ones, and seedDb() returns settings on which every step has already run, so the mark is there before the step looks for it (node check: a shop without permsV5/qrAmountV1 comes out with the marks set, cashier transfers undefined, duitnowAmount false). The unit tests call migrateMulti directly, which works. So on the three shops: cashiers and managers did not get 'transfers' on the POS, managers did not get documents, and the QR amount switch was not turned on, unless set by hand. Putting it right changes what staff may do and see → for the report, with a choice.

Task 9: Ruling: the browser test for 'a part that is not a list changes at start' uses a missing company name and customers without a credit limit (both are filled in at start) instead of a missing permsV5 mark, because of the finding above — cost if wrong: none; the guard is the same (smallParts), and the test fails without it (run with the guard taken out: 2 of 7 fail).

Task 9: Ruling: smallParts sorts the keys (the settings can come back from the cloud's jsonb in another key order, and migrate re-spreads them in the empty shop's order at every start; without sorting, such a device would write the whole copy at every start) — cost if wrong: none for correctness.

Task 9: Ruling: the existing test 'sales are written as small change records, and are all there after a restart' asserted that the first save after a start is a whole copy; it now asserts what stays true (every sale is there, every record follows on) and the new test 'a restart does not write the whole shop data again' pins the new behaviour.

Task 9: RED seen: with the start-up line switched off, changelog tests 2, 3 and 4 fail for their reasons ('the whole copy was written again after the restart', 'the whole copy itself was not written again', the last part of 4). 9 deliberate mistakes in persist.js all caught by the unit tests.

Task 9: measured (browser, slowed 4×, same bench on both builds): signing in after a start, screen busy: 7 days 192 → 0 ms; 90 days 1,799 → 0 ms (the whole copy, 1,739 ms, is no longer written). Sale to 'Sale complete' 98 → 82 ms / 256 → 205 ms (what is left at 90 days is takeReceiptNo, which a till with the cloud does not run). Search 'milo' wait 259 → 179 / 294 → 238 ms. Sales by item opens 193 → 133 / 476 → 332 ms; typing in its search box at 90 days unchanged (364 → 373 ms: every letter adds up 36,000 receipts again) → Task 9b.

Task 9: browser tests changelog tabs tills sharedcopy journey hutang signin changeshop 22/22 with SM_LOG_SAVES=1 and 22/22 with =0; whole browser suite 94/94 (milestone).

Task 9: complete (commits 1fe237f..5fd149c, tests: npm test → exit 0 — # duration_ms 9211.691887 (log: task-9-tests.log))

Task 10: seams 1+2 (useWedgeScanner, chargeChecks): till tests journey scan scanfocus shelf ticket ticketarchive hutang partpay discounts popups touchkeys reachable tills 34/34

Task 10: seam 3 (ItemTile, ItemRow memo'd): tile draws on a tap 30 → 0 (one-off counter); grid HTML identical to e4e4057 in 12 of 12 comparisons (refactor/griddiff.mjs); browser tests journey scan scanfocus shelf ticket ticketarchive hutang partpay discounts popups touchkeys reachable tills salessearch malay readable photos sharedstock 47/47

Task 10: seam 4 (TicketLines): the line list with the slide-to-remove gesture, moved letter for letter (checked by script). Ruling: which line is slid open stays with the screen (as before, it survives a visit to the pay screen); the two notes of a finger gesture (where it went down, 'a slide just ended') now belong to the list and are forgotten when the pay screen opens — cost if wrong: none seen; before, a slide that ended without a tap could swallow the next tap on a line even after the pay screen.

Task 10: new browser test 'a ticket line slid to the left shows REMOVE…' (there was none for the gesture): passes on the new build AND on the shops' version (run with base-demo in place of the practice build).

Task 10: noticed, not touched (shops' version too): after sliding a line open and pressing Remove, the next tap on a ticket line does nothing (the 'a slide just ended' note is only cleared by a tap on a line) → for the report, minor.

Task 10: seams 5+6 (ShelfSettings pop-up; shelfFill rule with tests): browser tests shelf popups touchkeys reachable journey scan 22/22

Task 10: seams 7–9 (CategoryChips; UnitPicker/SizePicker; ticketRecord with tests; TicketLog rules → ticketEvents.js): browser tests journey scan scanfocus shelf ticket ticketarchive hutang partpay discounts popups touchkeys reachable tills salessearch malay readable 45/45

Task 10: seam 10 (catalog.readCode with tests; scan() acts on its answer): browser tests journey scan scanfocus shelf ticket ticketarchive hutang partpay discounts popups touchkeys reachable tills salessearch 37/37 (before a restart of the session's worker), scan scanfocus journey ticket again after it

Task 10: Ruling (plan Step 2): ShelfArea, SearchGrid and TicketPanel are NOT made whole components, as the plan's interface list had them. Reading the screen showed why. The shelf: its editing state is reset by opening the search, its three pop-ups share the screen's one pop-up state (which also switches the scanner off and closes the menus), and its tiles need the ticket's handlers — about fifteen props. The ticket panel reads or changes nearly everything the screen holds. The search grid shares its category and text with the item list worked out above it. Taken out instead, each with a narrow edge: useWedgeScanner, chargeChecks, ItemTile/ItemRow (memo), TicketLines, ShelfSettings, shelf.shelfFill, CategoryChips, UnitPicker/SizePicker, ticketRecord, ticketEvents (rules of TicketLog), catalog.readCode. POS.jsx 2,294 → 1,859 lines (101 KB of long lines → 71 KB laid out); it is still the biggest function in the app (ticket rules + the screen's layout) — cost if wrong: the screen stays harder to read than it could be; nothing for staff.

Task 10: graph.mjs MAX_FILE = 75000 bytes (POS.jsx is 71 KB; next biggest ItemModal.jsx 57 KB; the Malay dictionary is exempt).

Task 10: measured (till, 5,400 items, slowed 4×, key or tap to the next picture, 2 runs each, same session): open search 120/112 → 72/72 ms; type "m" 120/120 → 80/88; type "i" 112/112 → 80/80; type "l" 56/72 → 32/32; tap a result 72/80 → 32/32; tap it again 48/48 → 24/32; close search 40/32 → 24/24.

Task 10: whole browser suite 95/95, and 95/95 with WIDE_FONT=1 (milestone).

Task 10: complete (commits 5fd149c..913fd88, tests: npm test → exit 0 — # duration_ms 10844.43729 (log: task-10-tests.log))

Task 11: every-screen comparison (scripts/dev/screens.mjs), shops' version e4e4057 against this branch, same shop data on the device, clock fixed, same taps: English 73 of 74 screens the same letter for letter, Malay 73 of 74, with the 5,400-item shop 73 of 74; the one that differs each time is Back Office → Devices (the app link and its QR hold the address the build was opened from: two local servers in the test). No page errors on either. (A first Malay run showed 23 differences: the walk itself had tapped the language button on one build only; the walk now signs in the same way on both.)

Task 11: one import line per module in 8 files: built apps byte for byte the same (bundlediff 0/0/0).

Task 11: whole browser suite once more on the finished branch (5539b59): 95/95 as built, 95/95 with WIDE_FONT=1, 95/95 with SM_LOG_SAVES=0 (the whole-copy way of saving); lint 0 errors 0 warnings, structure ok (177 files), 196 unit tests, build 3 of 3.

Task 11: measured again, source level (npm run bench, computer speed, both versions with today's bench files): 90 days: items A–Z after a sale 7.2 → 0.2 ms; shop view after a sale 0.9 → 0.2; typing "a" 14.2 → 4.4 (3 more runs: 15.0/11.9/11.8 → 7.1/2.4/2.6); the lines that looked worse in one run are noise (3 more runs each: first letter after a start 23.0/19.0/14.9 → 19.5/16.3/18.7; 1,000 rows after being offline 47.6/34.1/35.6 → 45.2/34.0/35.1; first download 191/146/144 → 184/139/140; sales by item 13.8/9.2/11.5 → 13.7/11.6/15.4). groupBy(list,'itemId') against the old in-line grouping on 122,163 stock moves: 15.4–17.3 against 15.2–17.0 ms: the same.

Task 11: measured again, browser (bench:browser, slowed 4×): 7 days: signing in after a start, screen busy 206 → 0 ms (first save 143 ms, 1 write → 0); sale 110 → 100; sales-by-item search box busy 70 → 0. 90 days: START to PIN 2,948 → 2,154 ms (one run; earlier pairs showed no difference: treat as the same); signing in busy 2,449 → 59 ms (first save 2,361 ms, 2 writes → 0); sale 284 → 233; search "milo" wait 394 → 278 (busy 299 → 165); sales by item opens 447 → 381; its search box 524 → 281.

Task 11: measured again, every screen at 7 days (bench:screens, slowed 4×): total busy over all screens 2,295 → 927 ms; activity 764 → 0; price tags (Back Office) 202 → 0 and (POS) 206 → 0; audit 90 → 0; POS item list 137 → 99; type "m" 128 → 75. Screens that looked worse in the one run (items 62 → 106, monthly 0 → 53, promoai 109 → 118) are noise: 3 more runs each gave items 131/114/131 → 94/99/112, monthly 0/52/60 → 0/51/64, promoai 99/105/109 → 131/116/113, slow 81/103/84 → 78/95/85, salesbyitem 85/79/97 → 96/97/80.

Task 11: measured again, every screen at 90 days (bench:screens, slowed 4×, 3 walks each): total busy over all screens 13,641/10,643/8,908 → 1,953/1,208/1,846 ms; activity 10,502/8,325/6,491 → 50/0/54; price tags (Back Office) 254/240/244 → 53/0/0, (POS) 251 → 0; audit 111 → 0; pricing 170/247/127 → 82/63/192; POS item list 190 → 107. One page looked WORSE in two of the three walks: slow-moving stock 361/350/360 → 592/236/489. Looked into rather than waved off (refactor/walk.profile.mjs: the same walk, one page examined): alone 257/226/233 → 215/214/231; in the walk with a CPU profile 303/368/329 → 356/288/331; in the walk with a trace of memory tidy-ups 293/312/316 → 286/312/275 (no tidy-up on the page's thread in any); in the walk with nothing attached, five times each, 272/281/296/277/271 → 277/276/283/274/266. The page's own code is the same on both (salesSpeed's grouping was already kept per list before; it now goes through lookup.groupBy: same cost, measured). Read as chance on this 2-core machine: 14 like-for-like runs each show no difference; the two high walks did not repeat. Cost if wrong: that page sometimes takes ~0.2 s longer to open at 90 days on a tablet.

Task 11: measured again, typing on the till (bench:typing, 5,400 items, slowed 4×; key or tap to the next picture): 7 days: open search 104 → 64 ms; type "m" 120 → 96; tap a result 72 → 40; tap it again 48 → 24; Malay: open search 120 → 88, "m" 144 → 112. 90 days: open search 136 → 72; "m" 128 → 64; "i" 120 → 72; tap a result 64 → 32; Malay: open search 120 → 72, "m" 176 → 80. All written into docs/superpowers/plans/2026-12-19-baseline.txt (second half, generated from the logs).

Task 11: Ruling: Slow-moving stock is left as it was (the spec's table lists it with Price tags and Bulk pricing under 'list × list look-ups'; for this page that reading was wrong: its stock history was already grouped per item). Profile (unminified, alone, slowed 4×): grouping the 122,000 stock moves once ~100 ms, reading each item's history three times with a text test per line ~115 ms, rounding ~40 ms, drawing the rest. One pass instead of three would save roughly a quarter of a 0.23 s opening of a report page; not done — cost if wrong: that page keeps taking ~0.25 s to open on a tablet with 90 days of history (0.08 s today).

Task 11: noticed, not touched: r2 (the money rounding used in 408 places) goes through a text form of the number at every call (~0.6 µs); a short cut for amounts that are already whole cents would be exact, but the rounding of money is not a place for a late change. For a later round, with its own tests.

Task 11: structure report (scripts/dev/graph.mjs): 177 source files (122 at the start), 905 imports, 0 import loops, 0 names that differ only by capitals, core → feature imports 7, all in the four files that say why (alerts, cloud, data, demo). Biggest files: sales/POS.jsx 71 KB (101 KB at the start), the Malay dictionary 62 KB, items/ItemModal.jsx 57 KB, stock/ReceiveReview.jsx 38 KB, items/Items.jsx 34 KB. Biggest functions: POS 68 KB, ItemModal 56 KB, Review 36 KB, Items 32 KB, Shifts 25 KB, PosApp 25 KB, SettingsPage 25 KB, Payment 25 KB (laid-out sizes: the start's 63.5 KB for POS was counted on long lines).

Task 11: the three built apps compared text by text (every plain text piece in the built file: till 5,174, Back Office 6,308, customer display 2,243), shops' version against this branch. Ignoring a space at an end of a piece (formatting made such a space its own piece: same on screen, and the Malay translator trims before it looks a text up), what differs is: the till no longer carries the library that reads a QR code from a picture (19 of its internal texts gone; only Back Office → Settings uses it, and it is still there: the till's file is 1.97 → 1.84 MB, zipped 639 → 592 KB); the customer display no longer carries the list of staff permissions (56 texts; it never showed them); 'Up to 120 letters' is now written out at build time (was put together on the device; same text); and five new internal texts of this work ('Invalid Date', 'as seen at', two field names, 'en-MY'). Nothing else: no wording changed.

Task 11: added (not in the plan): unit test "the app's own start-up steps: records still in an old shape come out the same at every start" — the real migrate() in place of the stand-in of the Task 9 test: a device's copy with records as older versions saved them; first start, a change, the change record laid on the device's copy, second start: the data must be what the app had. It passes on today's steps (it pins them); 10 deliberate mistakes in data.js (a tidy with a random value, a counter, a growing list, a name that grows) are all caught; an 11th in shelf.js is not a mistake of that kind (the shelf fit is guarded by its own size check). The rule is written above migrate() in core/data.js. 197 unit tests.

Task 11: the rule the kept look-ups, orders and views stand on (once the shop data is on screen, nothing in it is changed in place) checked two ways. By reading: every .sort/.reverse/.splice in src (87) acts on a list made on the spot or inside a change; every in-place push on db.<list> is in the practice data; every field assignment found on an item is inside setDb. By running: a copy of the branch built with immer's auto-freeze switched ON (every record and list of the shown data frozen, so any in-place write throws) passes the whole browser suite, 95/95 (the built file was checked to carry the switch: Zy(!0) against Zy(!1)).

Task 11: branch pushed to GitHub at 4f059db (main there is still e4e4057); GitHub's Tests workflow on the branch: run 50479905853, success (6 m 39 s).

Final: Ruling: the whole-branch review is done by ONE fresh reviewer after all, not by me alone (the first line of this ledger said no subagents). This work goes on the tills of three shops and changes how data is saved; the session's own rule for work of that weight is a check by someone who did not see it being made, and a self-review has the author's blind spots — cost if wrong: one reviewer's time. Packages: review-A (a161e32..HEAD: speed work and the selling screen), review-B (the lint clean-up commit), spot-check of the scripted moves. The formatting commit is proven by comparing builds, not by reading.

Final review: one fresh reviewer (most capable model), three passes, read-only; verdict "ready with fixes", no Critical. It ported the start and save logic and drove it with the real persist/data/cloud functions of BOTH versions: storage written by e4e4057 reads the same in the branch and the other way round (200 till lives), 3,900 restarts of one app, 400 lives of till + Back Office on one device: no receipt lost or doubled, same final data. It compared the speed-ups with the real e4e4057 modules (A–Z over 1,500 changes, 130,814 search results in order, 69,370 texts through tr(), 20,000 values through the formatters, 1,440 activity feeds), checked every top-level declaration of the scripted moves (984 the same letter for letter, 164 in another file, none gone), all 87 sort/reverse/splice and ~75 push sites, and all 6,578 source texts.

Final: findings re-graded by what a person using the app gets —
 F1 Important: src/index.css was laid out by Prettier in 8a065d2 (my mistake: a wider prettier --write during the lint work), against the plan's "not touched" and unsaid anywhere. No effect on the built apps (the style in all three built files is byte for byte the shops': 52,376 bytes, same hash, my own builds). → fix pass: put back, and tell the formatter to skip it.
 F2 Important: lookup.ofList keeps what it worked out for a list that was put together INSIDE a change from the stand-ins of its records (d.x = d.x.filter(…) then byId(d.x)): after the change the same list object is the real one and the kept Map holds dead stand-ins → the next screen crashes. Not reachable today (the one caller inside a change passes a draft list), one edit away. → fix pass.
 F3 Important (by effect small, by class real): what a start tidies in place is no longer made permanent by a whole copy. For tidying that depends only on the record that changes nothing anyone can see. Two steps depend on something else: names in capitals (the Settings switch) and the first shop's id (records with no shop). Switch on → restart → switch off → restart shows MILO AIS on the shops' version and Milo Ais on the branch. And my note above migrate() tells the next author to mark a once-only step in the settings, which (my own finding) does not work on a shop that already exists. → fix pass: those two steps make a new record (so the first save carries it, as the whole copy did); the note says what is true.
 F4 Important: npm run lint is now strict (any warning, layout, file size) and runs BEFORE the tests in GitHub's Tests workflow: a lint failure would skip every test, while the release only waits for npm test. → fix pass: the tests run even when lint fails.
 F5 Important (re-graded up from the reviewer's "later"): promoPriceFor builds a table of all 5,400 items at every call (sales/promotions.js). The till asks once per item the first time its tile is drawn whenever the shop has any promotion on its list, and the price-tag page asks once per tag: 75–100 ms on this computer for 100 tiles. The practice shop of the benchmarks has no promotion, no sizes and no bundle, so none of my till numbers saw it. In the shops' version too, but it is exactly the kind of look-up this work set out to remove, on the busiest screen. → fix pass, with a promotion in the bench shop and before/after on both builds.
 F6 Important (evidence): no browser run opens storage written by the shops' build with the new build (the changelog tests use one build). → one-off run with both builds on one address: old build sells, new build opens the same device data and sells, old build opens it again.
 Shortfalls against the design, to be told to the owner plainly: components over 15 KB (8 of them), look-ups by id (260 of 281 plain finds left: the ones inside loops on screens were replaced, single ones and those in actions were not), Slow-moving stock, takeReceiptNo, Malay screens still slower than English.

Final: minor (deferred): ItemTile's `slot` prop is never passed (ItemTile.jsx:12, :18).

Final: minor (deferred): a change that takes out more than 5,000 records is written as a whole copy: a device not started for about three days (till) or one day (Back Office with all three shops, once there are 90 days of history) does one whole copy at its first save, as every start did before.

Final: minor (deferred): the date formatters are made again when the time zone's offset changes, not when the zone changes to another with the same offset today (no effect in Malaysia).

Final: minor (deferred): the bench shop still lacks bundles and sizes (a promotion is added in the fix pass).

Final: three things work slightly differently, all found by the reviewer in the lint commit or already in this ledger, all improvements, to be told to the owner: the answer to "Why is the cash off?" stays on screen while data syncs (Shifts.jsx: the part was made inside the screen's render and was thrown away at every redraw); a finished slide on a ticket line no longer swallows a tap after the pay screen; the sort headings of Sales by item keep the keyboard focus when pressed.

Final: one hand-edit among the scripted moves (a161e32): the three copies of the print set-up in core/ui.jsx are one (toPrinter); printReceipt now hands the drawn receipt to it. Read again by me next to the old code: the same paper lands in the same print root, wrapped the same way; the print browser tests pass.

Final: Ruling: once-only start-up steps never run on existing shops (reviewer confirmed on both versions) — left; owner's choice, in the report — cost if wrong: none added by this work.

Final: Ruling: price levels not A–Z; the capitals rule of the translator; MS['toString']; the tap after Remove; promoCache not refreshed by a price or the date; part payments always record rounding 0 (the unused parameter the lint commit removed was ignored before too); two apps on one device editing the same record between saves (last one wins: the existing merge design); core/device.js runs before the beta storage prefix (same order in both versions); the Backup button writes the A–Z view of the data — all in the shops' version too, none touched; listed for the owner in the project note — cost if wrong: none added by this work.

Final: Ruling: speed on a real shop tablet is not measured (every number is a desktop browser slowed 4×) — said so wherever a number is given.

Final: fixed F1 — src/index.css is byte for byte e4e4057's again (git diff e4e4057 -- src/index.css: differed before, empty after); .prettierignore lists it (prettier --write on the file and on a wide glob both leave it alone); builds before and after, same stamp: bundlediff 0/0/0.

Final: fixed F2 — lookup.test 'a list put together inside a change is not kept with the stand-ins of its records' and itemLists.test 'the shop view asked for inside a change, on a list put together there, is not kept': RED (TypeError: Cannot perform 'get' on a proxy that has been revoked) → GREEN; 7 deliberate mistakes in the guard all caught; unit suite 199/199.

Final: Ruling: the guard is "no record of the list is a stand-in", checked when something is first worked out for a list (one extra pass over the list), not the reviewer's first idea (a counter raised around every change). The counter would also cover a list made from scratch inside a change, read, and then written to by place; no code does that, and the counter would make every keeping helper slow inside a change for lists not yet read — cost if wrong: such a list, if someone writes that, gives an out-of-date look-up until the list changes again.

Final: fixed F3 — speed.test 'what a start tidies by a setting or by the list of shops is on the device after the first save': RED ('Milo Ais' where 'MILO AIS' was expected) → GREEN; the two context-dependent steps (capitals; first shop for records without one, incl. stock from before shops) put a new record in the list (renew in migrateMulti). 16 deliberate mistakes caught (two needed one more item in the test each). One-off comparison with the shops' own migrate (the e4e4057 module itself): 3,000 random devices' data in every old shape → the same data in memory, key for key and in the same key order (93,443 records made new, 41,061 left or tidied in place). Unit suite 200/200.

Final: Ruling: one known difference from the shops' steps is left: a category, discount or item with NO name key at all got a name key holding nothing; it no longer does. No screen or import can make such a record, and nothing reads the difference — cost if wrong: none seen.

Final: Ruling: not the reviewer's first idea for F3 (whole copy whenever a start tidied anything). New customers and suppliers are routinely made without the fields a start fills in (creditLimit, contact, email…), so that rule would bring the whole copy back on most mornings; those fills depend on the record alone and cannot show — cost if wrong: a future step that depends on more than the record and is written in place anyway would not be saved until the record changes; the note above migrate and the test say so.

Final: fixed F5 — tests/unit/promotions.test.mjs (new; there was no promotion test): 'the table of items by id is made once for an item list…' RED ('the item list was read 243 times for 71 prices and 50 totals') → GREEN (≤ 3); 'what promotions take off a ticket, and the promotion price of an item, are what the plain way gives' (400 random shops × 6 tickets and every item at 2 shops, ids as numbers and text, one id used twice) and 'inside a change, promotions read the items as they are at that moment' pass before and after; 6 deliberate mistakes caught. Exact old meaning kept: an id is read as text, the later of two records with one id counts. Unit suite 203/203.

Final: measured F5. Source level (computer speed): the promotion price of 100 tiles drawn the first time 88–97 ms → 1.0 ms. The practice shop of the benchmarks now runs 4 promotions (1 ended); the typing benchmark now shows the FIRST round after signing in by itself (the middle of three rounds had hidden it: by the second round each tile's promotion price was remembered). Till, slowed 4×, with promotions, first time after signing in, shops' version → branch: open the search 696/664 → 152/120 ms (7/90 days), first letter "m" 616/600 → 144/104, second letter 608/616 → 96/80; Malay 696/576 → 120/120, 584/512 → 152/120, 640/464 → 136/88. After the first time: open 112/104 → 72/72, "m" 152/112 → 96/80, tap a result 72/64 → 40/32. Every screen at 7 days with promotions: POS open search 727 → 86, type "m" 690 → 119, type "i" 600 → 62; price tags 207 → 0 (Back Office), 236 → 0 (till); total busy over all 67 screens 4,135 → 1,153 ms. Without any promotion on the shop's list the till never asked (promoOf returns early), which is why the earlier numbers did not show it.

Final: F6 done (one-off run, refactor/update.check.mjs; not a repo test: it needs the shops' build beside the new one). One device, one address, two versions in turn, real browser: the shops' build (e4e4057) makes 3 sales → the NEW build opens that device: reads all of them, does NOT write the whole shop data again (the whole copy's stamp is the old build's), sells 2 as change records → restarts, sells 1, still no whole copy → a roll-back (the shops' code built with a later release stamp, as the release workflow builds it) opens what the new build left: every sale there, sells 1 → the new code again (later stamp): sells 1. End: 8 sales, each receipt, receipt number and stock move there exactly once, stock 24 → 16, every change record follows on, no page error. Same with SM_LOG_SAVES=0. (The shops' build opened with its ORIGINAL older stamp after the new build shows "Update needed — selling is paused until it updates": the app's own guard against an older version on newer data, working as meant.)

Final: after the fix pass — lint 0 errors 0 warnings, structure ok, 203 unit tests, build 3 of 3; whole browser suite 95/95 as built, 95/95 with WIDE_FONT=1, 95/95 with SM_LOG_SAVES=0.

Final: looked worse in the one walk with promotions, run again three times each (old → new): Back Office bulk pricing 174/116/147 → 117/99/198 (the same, noisy); till Item list 165/138/183 → 162/143/119 (the same); till Price tags 303/248/231 → 76/59/69; Back Office price tags 225/192/218 → 53/74/57.

Final: every-screen comparison again after the fix pass, now with promotions laid on the shop (two on the practice shop's own items, four more with the big shop): English 73 of 74 the same letter for letter, Malay 73 of 74, big shop 73 of 74; the one that differs is Back Office → Devices each time (the QR of the address the test opened it from); 14 of the compared screens show a promotion (the till's sales screen with a ticket, its searches, a ticket line opened, the customer pop-up…); no page errors on either build.

Final: after the fix pass, on the fixed branch (67eff82): a copy built with every record of the shown data frozen passes the whole browser suite again, 95/95 (switch checked in the built file); branch pushed (main on GitHub still e4e4057); GitHub's Tests workflow on the branch at 67eff82: run 50489149119, success — code checker, unit and database tests, and the browser suite all ran and passed.

Final: constraints checked on the finished branch: nothing differs from the shops' version under public/, supabase/, android/ or in src/index.css; the only workflow change is 5 lines in test.yml (F4); src/core/pins.js and src/core/persist.js are in place and persist.js holds 'logRange'; the one new package is prettier, for development only.

Final review: clean after one fix pass (F1–F6 above); no second pass.
