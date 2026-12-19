// Price changes: history, price tags to print, and cost alerts.
import { uid, r2 } from '../core/format'

// Price & cost history + "print new tags" queue
export function recordPrice(d, { itemId, field, old, value, by, source, storeId }) {
  if (old === value || (old == null && value == null)) return
  d.priceHistory = d.priceHistory || []
  d.priceHistory.push({
    id: uid('ph_'),
    at: Date.now(),
    itemId,
    field,
    old: old ?? null,
    value: value ?? null,
    by: by || null,
    source: source || '',
    storeId: storeId || null,
  })
  if (field === 'price') queueTag(d, itemId)
}
export function queueTag(d, itemId) {
  d.tagQueue = d.tagQueue || []
  const i = d.tagQueue.findIndex((t) => t.id === itemId)
  if (i >= 0) d.tagQueue[i] = { ...d.tagQueue[i], at: Date.now() }
  else d.tagQueue.push({ id: itemId, at: Date.now() })
}
// After receiving at a new cost: alert when margin falls under target, with a price that keeps the old margin
export function costAlert(d, item, oldCost, newCost) {
  if (!(newCost > oldCost * 1.02) || !item.price) return
  const target = Number(d.settings.targetMargin) || 20
  const oldMargin = oldCost && item.price ? 1 - oldCost / item.price : target / 100
  const margin = Math.max(oldMargin, target / 100)
  const suggested = roundPrice(newCost / (1 - margin), d.settings.priceRounding || '0.10')
  d.priceAlerts = (d.priceAlerts || []).filter((a) => a.id !== item.id)
  d.priceAlerts.push({ id: item.id, at: Date.now(), oldCost, newCost, price: item.price, suggested })
}
export function roundPrice(v, mode = '0.10') {
  if (mode === 'none') return r2(v)
  if (mode === '.90' || mode === '.99' || mode === '.50') {
    const f = Number('0' + mode)
    const n = Math.floor(v)
    const c = n + f
    return r2(c >= v ? c : c + 1)
  }
  const step = Number(mode) || 0.1
  return r2(Math.ceil(v / step - 1e-9) * step)
}
