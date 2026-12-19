// Shelves: the sales screen's front page. Each shelf is a cols × rows grid
// that is stretched to fill the screen; tiles are keyed by square number
// (row * cols + column). A shelf is never bigger than 7 across × 5 down, so
// the squares stay big enough to read on every till.
export const MIN_COLS = 2,
  MAX_COLS = 7,
  MIN_ROWS = 2,
  MAX_ROWS = 5
export const NEW_SHELF = { cols: MAX_COLS, rows: MAX_ROWS }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// shelves made before shelves had a size: 4 across, enough rows for their tiles
export function shelfSize(p) {
  if (p?.cols && p?.rows) return { cols: p.cols, rows: p.rows }
  const used = Object.keys(p?.tiles || {})
    .map(Number)
    .filter((n) => n >= 0)
  const cols = 4
  return { cols, rows: clamp(used.length ? Math.ceil((Math.max(...used) + 1) / cols) : 5, 5, MAX_ROWS) }
}
// change a shelf's size: tiles keep their row and column; tiles that fall off
// move to the first free squares. null = not enough squares for every tile.
export function resizeTiles(tiles = {}, from, to) {
  const out = {},
    homeless = []
  for (const [k, t] of Object.entries(tiles)) {
    const i = Number(k),
      r = Math.floor(i / from.cols),
      c = i % from.cols
    if (r < to.rows && c < to.cols) out[r * to.cols + c] = t
    else homeless.push([i, t])
  }
  homeless.sort((a, b) => a[0] - b[0])
  for (let i = 0; homeless.length && i < to.cols * to.rows; i++) if (!out[i]) out[i] = homeless.shift()[1]
  return homeless.length ? null : out
}
// bring shelves that were made bigger than the limit down to it (a shelf with more tiles than fit is left alone).
// Same result on every device, so tills that do this at the same time agree.
export function fitShelves(db) {
  for (const p of db.salePages || []) {
    const from = shelfSize(p)
    if (from.cols <= MAX_COLS && from.rows <= MAX_ROWS) continue
    const to = { cols: Math.min(MAX_COLS, from.cols), rows: Math.min(MAX_ROWS, from.rows) }
    const tiles = resizeTiles(p.tiles, from, to)
    if (tiles) {
      p.cols = to.cols
      p.rows = to.rows
      p.tiles = tiles
    }
  }
}
export const pagesFor = (db, storeId) =>
  (db.salePages || [])
    .filter((p) => !p.storeId || p.storeId === storeId)
    .sort((a, b) => (a.order || 0) - (b.order || 0))
