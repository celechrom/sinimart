// Every screen fits its width (phones like the Sunmi V3 up to PCs): on narrow screens each table row
// becomes a small card, "Label ........ value", so nothing ever scrolls sideways.
// The labels come from the table's own column headings; this keeps them filled in as screens change.
let timer = null

function labelTable(t) {
  const heads = [...(t.tHead?.rows[0]?.cells || [])]
  if (!heads.length) return
  const cols = []
  for (const th of heads) for (let k = 0; k < (th.colSpan || 1); k++) cols.push(th.textContent.trim())
  for (const body of [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])]) {
    for (const tr of body.rows) {
      let c = 0
      for (const td of tr.cells) {
        const l = td.colSpan > 1 ? '' : cols[c] || ''
        if (!td.hasAttribute('data-l') || td.dataset.auto) {
          if (td.getAttribute('data-l') !== l) {
            td.setAttribute('data-l', l)
            td.dataset.auto = '1'
          }
        }
        c += td.colSpan || 1
      }
    }
  }
}

function run() {
  timer = null
  for (const t of document.querySelectorAll('table.tbl:not(.rv-tbl)')) labelTable(t)
}

export function startFit(root = document.body) {
  run()
  new MutationObserver(() => {
    if (!timer) timer = setTimeout(run, 60)
  }).observe(root, { childList: true, subtree: true, characterData: true })
}
