// Units of measure: pieces, cartons and packs; stock is always counted in the base unit.
import { r2 } from '../core/format'

// ----- units of measure (pieces, cartons, packs) -----
// Stock is always counted in the base unit (PCS). Extra units: { id, name, qty, price, cost, barcode }
export const baseUnit = (item) => item?.unitName || 'PCS'
export function unitsOf(item) {
  return [{ id: 'base', name: baseUnit(item), qty: 1, price: item.price, barcode: item.barcode }, ...(item.units || [])]
}
export function fmtQty(item, qty) {
  const q = Number(qty) || 0
  const big = [...(item?.units || [])].filter((u) => u.qty > 1).sort((a, b) => b.qty - a.qty)[0]
  if (!big || Math.abs(q) < big.qty) return `${r2(q)} ${baseUnit(item)}`
  const sign = q < 0 ? '-' : ''
  const a = Math.abs(q), n = Math.floor(a / big.qty), rest = r2(a - n * big.qty)
  return `${sign}${n} ${big.name}${rest ? ` + ${rest} ${baseUnit(item)}` : ''}`
}
