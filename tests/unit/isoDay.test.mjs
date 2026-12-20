// The day of a time (YYYY-MM-DD, the device's own calendar): remembered for the day last asked, same answers.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { isoDay } = await import('../../src/core/format.js')
const plain = (d) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}

for (const tz of ['Asia/Kuala_Lumpur', 'America/New_York', 'Australia/Lord_Howe', 'UTC'])
  test('every hour around the clock changes, in ' + tz, () => {
    const was = process.env.TZ
    process.env.TZ = tz
    try {
      let t = Date.UTC(2026, 2, 1)
      for (let k = 0; k < 24 * 400; k++, t += 3600000 - 7)
        for (const x of [t, t + 1, t - 1, t + 1800000]) assert.equal(isoDay(x), plain(x), new Date(x).toISOString())
      for (const x of ['2026-12-20', new Date(2026, 11, 20, 23, 59), 0, -1]) assert.equal(isoDay(x), plain(x))
      // back in time and forward again
      for (const x of [Date.UTC(2026, 5, 1), Date.UTC(2025, 0, 1, 16), Date.UTC(2026, 5, 1, 15, 59)])
        assert.equal(isoDay(x), plain(x))
    } finally {
      process.env.TZ = was
    }
  })
