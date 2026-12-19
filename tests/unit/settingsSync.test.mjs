// Shared settings are sent as the keys that changed, laid on the cloud's current copy: a till that still holds older
// settings can no longer write them back over a change (target margin, discount approval %) made somewhere else.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { diffDb, settingsPatch, Cloud } = await import('../../src/core/cloud.js')

const counters = {}
const db = (settings) => ({ settings, counters })

test('only the settings that changed are sent, never the receipt counter', () => {
  const a = db({ targetMargin: 20, discountPinPct: 20, nextReceiptNo: 5, paymentTypes: ['Cash', 'Card'] })
  // a sale only moves the receipt counter: nothing to send
  assert.deepEqual(diffDb(a, db({ ...a.settings, nextReceiptNo: 6 })), [])
  // the owner changes two settings
  const ch = diffDb(a, db({ ...a.settings, targetMargin: 30, discountPinPct: 10, nextReceiptNo: 6 }))
  assert.equal(ch.length, 1)
  assert.deepEqual(ch[0], { coll: 'settings', id: 'main', data: { targetMargin: 30, discountPinPct: 10 }, patch: true })
  // lists compare by content
  assert.equal(settingsPatch(a.settings, { ...a.settings, paymentTypes: ['Cash', 'Card'] }), null)
  assert.deepEqual(settingsPatch(a.settings, { ...a.settings, paymentTypes: ['Cash'] }), { paymentTypes: ['Cash'] })
})

test('waiting settings changes add up, and are laid on what the cloud holds when sent', async () => {
  const sent = []
  const cloudNow = { targetMargin: 35, discountPinPct: 15, storeName: 'Sini Mart' } // the owner already changed these elsewhere
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ eq: async () => ({ data: [{ coll: 'settings', id: 'main', data: cloudNow }], error: null }) }),
        }),
      }),
      upsert: async (rows) => {
        sent.push(...rows)
        return { error: null }
      },
    }),
  }
  const me = {
    client,
    cfg: { orgId: 'o1' },
    outbox: new Map(),
    refused: new Map(),
    saveOutbox() {},
    setStatus() {},
    schedule() {},
  }
  Cloud.prototype.enqueue.call(me, [{ coll: 'settings', id: 'main', data: { currency: 'RM' }, patch: true }])
  Cloud.prototype.enqueue.call(me, [{ coll: 'settings', id: 'main', data: { upperNames: false }, patch: true }])
  const waiting = [...me.outbox.values()]
  assert.equal(waiting.length, 1)
  assert.deepEqual(waiting[0].data, { currency: 'RM', upperNames: false })
  await Cloud.prototype.push.call(me, waiting)
  assert.equal(sent.length, 1)
  assert.deepEqual(
    sent[0].data,
    { targetMargin: 35, discountPinPct: 15, storeName: 'Sini Mart', currency: 'RM', upperNames: false },
    "the owner's change is kept; only ours is added",
  )
})

test('a till that missed the live update still gets the shop settings on its next sync, with its own waiting changes on top', async () => {
  const cloudNow = { targetMargin: 25, discountPinPct: 50, storeName: 'Sini Mart' }
  const client = {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: async () => ({ data: [{ coll: 'settings', id: 'main', data: cloudNow, deleted: false }], error: null }),
          }),
        }),
      }),
    }),
  }
  const applied = []
  const old = { targetMargin: 20, discountPinPct: 20, storeName: 'Sini Mart', nextReceiptNo: 7 }
  const me = {
    client,
    cfg: { orgId: 'o1' },
    outbox: new Map(),
    h: { getDb: () => ({ settings: old }), applyRows: (r) => applied.push(...r) },
  }
  await Cloud.prototype.pullSettings.call(me)
  assert.equal(applied.length, 1)
  assert.equal(applied[0].data.targetMargin, 25)
  assert.equal(applied[0].data.discountPinPct, 50)
  // nothing to do when this till already agrees
  applied.length = 0
  me.h.getDb = () => ({ settings: { ...cloudNow, nextReceiptNo: 9 } })
  await Cloud.prototype.pullSettings.call(me)
  assert.equal(applied.length, 0)
  // a change this till has not sent yet stays on top of the cloud copy
  me.h.getDb = () => ({ settings: old })
  me.outbox.set('settings/main', { coll: 'settings', id: 'main', patch: true, data: { discountPinPct: 30 } })
  await Cloud.prototype.pullSettings.call(me)
  assert.equal(applied[0].data.discountPinPct, 30)
  assert.equal(applied[0].data.targetMargin, 25)
})
