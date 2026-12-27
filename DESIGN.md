# How Sini Mart POS looks and behaves

For anyone (or any AI) changing a screen. Colours and sizes live as variables at the top of `src/index.css`; use those, do not type new ones.

## What it is
A till used all day by shop staff, and a Back Office. It should be quick and plain. The mascot, the festive looks and the big orange panel belong to the customer screen.

## Look
- Grey ground, white cards (dark: black ground, dark grey cards). No shadows, no gradients.
- **Orange is for the one main button of a screen, the picked item and small actions.** Green means paid, saved or on; red means danger or short; amber means low.
- The device's own font. New text is 13 px or bigger. Amounts use figures of one width and always have two decimals and a comma: RM 1,234.50 (`money()` or `amount()` in `src/core/format.js`).
- Icons come from Lucide only. No emoji on screens.
- Works from 320 px wide, in English and Malay, light and dark. Anything tapped is at least 44 px.

## Typing amounts
Every box for money is `MoneyInput`: 5 0 0 0 is RM 50.00, as in a bank app. A decimal point switches that entry to ordinary typing. Quantities, percentages, points, weights and days are ordinary number boxes.

## Movement
- Nothing done hundreds of times a day moves (scanning, plus and minus, the ticket). It changes at once; a tint shows what changed.
- Pop-ups, menus and messages: 0.12 to 0.2 seconds, never more than 0.3.
- No animation library. Whatever moves also has a still version for devices that ask for less movement.

## Safety
- Deleting asks first, or offers UNDO. A half-filled form asks before it closes (`guard` on `Modal`).
- A button says what it does (PAY CASH, Delete ticket), never just OK or Yes.
- A message says what is wrong and what to do next. An empty list says what will appear there.
