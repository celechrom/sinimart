// Every call that leaves the device has a time limit, so a dead or very slow connection ends in a
// clear error (and a retry, where there is a queue) instead of waiting for ever.
export class TimedOut extends Error {
  constructor(ms) {
    super(`No answer after ${Math.round(ms / 1000)} seconds — check the internet and try again`)
    this.name = 'TimedOut'
  }
}

export async function fetchT(url, opts = {}, ms = 15000) {
  const stop = new AbortController()
  const outer = opts.signal
  const pass = () => stop.abort(outer.reason)
  if (outer) {
    if (outer.aborted) pass()
    else outer.addEventListener('abort', pass, { once: true })
  }
  const late = new TimedOut(ms)
  // left running after the answer starts, so a download that stalls half-way is cut off too
  const timer = setTimeout(() => stop.abort(late), ms)
  timer?.unref?.()
  try {
    return await fetch(url, { ...opts, signal: stop.signal })
  } catch (e) {
    clearTimeout(timer)
    throw stop.signal.reason === late ? late : e
  }
}

// how long each kind of cloud call may take: the AI reading photos is slow, sign-in is not
export function cloudLimit(url) {
  const u = String(url)
  if (u.includes('/functions/v1/')) return 150000
  if (u.includes('/rest/v1/')) return 60000
  return 30000
}
