// AI assistant (Claude) — calls the "ai" Supabase Edge Function. The Claude key
// lives only in Supabase; the app never sees it. Needs internet and cloud sign-in.
import { r2 } from '../core/format'
import { decodePhoto } from '../core/images'

export function aiReady(cloud) {
  if (typeof window !== 'undefined' && window.__SM_TEST_AI) return true
  return !!(cloud?.engine?.client && cloud?.cfg?.orgId)
}

export async function aiCall(cloud, job, body = {}) {
  if (window.__SM_TEST_AI) return window.__SM_TEST_AI(job, body)
  const client = cloud?.engine?.client
  if (!client || !cloud?.cfg?.orgId) throw new Error('Connect this device to the cloud first (Settings → Cloud sync)')
  if (navigator.onLine === false) throw new Error('No internet — AI needs internet')
  const { data, error } = await client.functions.invoke('ai', { body: { job, ...body } })
  if (error) {
    const status = error.context?.status
    if (error.context?.name === 'TimedOut') throw new Error('The AI took too long to answer — try again')
    if (/Failed to send/i.test(error.message || ''))
      throw new Error(
        'Could not reach the AI — check the internet. If the internet is fine, set it up in Supabase (AI assistant → Setup)',
      )
    if (status === 404 || /not found|non-2xx/i.test(error.message || ''))
      throw new Error('AI is not set up in Supabase yet (AI assistant → Setup)')
    throw new Error(error.message || 'AI request failed')
  }
  if (!data?.ok) throw new Error(data?.error || 'AI request failed')
  return data
}

// Photo → small JPEG for the AI (+ preview / thumbnail for the screen)
export async function photoForAi(file, max = 1600) {
  const pic = await decodePhoto(file)
  try {
    const shot = (long, q) => {
      const s = Math.min(1, long / Math.max(pic.width, pic.height))
      const c = document.createElement('canvas')
      c.width = Math.round(pic.width * s)
      c.height = Math.round(pic.height * s)
      c.getContext('2d').drawImage(pic.source, 0, 0, c.width, c.height)
      return c.toDataURL('image/jpeg', q)
    }
    const full = shot(max, 0.82)
    return { data: full.split(',')[1], mediaType: 'image/jpeg', preview: shot(1100, 0.72), thumb: shot(700, 0.55) }
  } finally {
    pic.close()
  }
}

// Malaysia time helpers for reports
export const DAY = 86400000
const TZ = 8 * 3600000
export const myDayStart = (ms = Date.now()) => Math.floor((ms + TZ) / DAY) * DAY - TZ
export const ymd = (ms) => new Date(ms + TZ).toISOString().slice(0, 10)

// Expiry: clearance discounts
export async function suggestClearance(db, cloud, rows) {
  const since = Date.now() - 28 * DAY
  const sold = {}
  for (const r of db.receipts)
    if (r.date >= since && r.type === 'sale')
      for (const l of r.lines) {
        const k = l.itemId + '|' + r.storeId
        sold[k] = (sold[k] || 0) + l.qty * (l.unitQty || 1)
      }
  const payload = rows.map((r) => ({
    key: r.b.id + r.st.id,
    item: r.it.name,
    shop: r.st.name,
    daysToExpiry: r.d,
    unitsLeft: r.b.left,
    soldPerDay: r2((sold[r.it.id + '|' + r.st.id] || 0) / 28),
    price: r.price,
    cost: Number(r.it.cost) || 0,
  }))
  const res = await aiCall(cloud, 'clearance', { rows: payload })
  return Object.fromEntries((res.rows || []).map((x) => [x.key, x]))
}
