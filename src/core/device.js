// Things kept on this device only and never sent to the cloud: which shop the till serves, printers,
// the ticket being rung up, layouts, alerts waiting to be sent. Every name starts with "sinimart-",
// so the beta copy of the app keeps its own (channel.js) and a device removed by the owner is wiped clean.
// A browser in private mode or with full storage refuses quietly: reads give the fallback, writes return false.

export function readText(key, fallback = null) {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
export function writeText(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
    return true
  } catch {
    return false
  }
}
export function readJson(key, fallback = null) {
  try {
    const v = localStorage.getItem(key)
    return v == null ? fallback : (JSON.parse(v) ?? fallback)
  } catch {
    return fallback
  }
}
export function writeJson(key, value) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}
export const forget = (key) => writeText(key, null)
export const savedNames = () => {
  try {
    return Object.keys(localStorage)
  } catch {
    return []
  }
}

// a few settings were saved under other names before; they move over the first time they are read
const OLD = {
  'sinimart-label-kind': 'sm-label-kind',
  'sinimart-label-size': 'sm-label-size',
  'sinimart-show-adder': 'sm.showAdder',
}
for (const [now, before] of Object.entries(OLD)) {
  const v = readText(before)
  if (v != null) {
    if (readText(now) == null) writeText(now, v)
    forget(before)
  }
}
