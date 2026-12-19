// Staff PINs are never stored as plain numbers: each one is scrambled (PBKDF2-SHA256)
// with the employee's id, so the cloud and backups only hold `pinHash`.
// A 4-digit PIN has only 10,000 possibilities, so this stops anyone *reading* PINs —
// it does not make a stolen copy of the data safe. Who can read the data is what protects it.
const ITER = 30000
const enc = new TextEncoder()
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)))
const memo = new Map()

export async function hashPin(pin, empId) {
  const k = empId + '\u0000' + pin
  if (memo.has(k)) return memo.get(k)
  if (!globalThis.crypto?.subtle)
    throw new Error('This browser cannot check PINs safely — open the app from its https:// link')
  const key = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('sinimart-pin:' + empId), iterations: ITER },
    key,
    256,
  )
  const h = 'p1$' + b64(bits)
  if (memo.size > 200) memo.clear()
  memo.set(k, h)
  return h
}

export const hasPin = (e) => !!(e && (e.pinHash || e.pin))

// A plain `pin` (written by an older version of the app) is newer than any pinHash beside it.
export async function pinMatches(e, pin) {
  if (e.pin) return e.pin === pin
  if (e.pinHash) return (await hashPin(pin, e.id)) === e.pinHash
  return false
}

export async function findByPin(employees, pin) {
  const list = (employees || []).filter(hasPin)
  const ok = await Promise.all(list.map((e) => pinMatches(e, pin)))
  return list[ok.indexOf(true)] || null
}

export async function pinInUse(employees, pin, exceptId) {
  return !!(await findByPin(
    (employees || []).filter((e) => e.id !== exceptId),
    pin,
  ))
}

// Employees whose PIN is still readable -> { id: { pin, hash } }
export async function plainPins(employees) {
  const out = {}
  for (const e of employees || []) if (e.pin) out[e.id] = { pin: e.pin, hash: await hashPin(e.pin, e.id) }
  return out
}
// Use inside setDb: swap readable PINs for their scrambled form (only if the PIN didn't change meanwhile)
export function applyPinHashes(d, map) {
  for (const e of d.employees) {
    const m = map[e.id]
    if (m && e.pin === m.pin) {
      e.pinHash = m.hash
      delete e.pin
    }
  }
  return d
}

export const WEAK_PINS = [
  '0000',
  '1111',
  '2222',
  '3333',
  '4444',
  '5555',
  '6666',
  '7777',
  '8888',
  '9999',
  '1234',
  '4321',
  '1212',
  '0123',
  '2580',
  '1122',
]
