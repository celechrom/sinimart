// The Android app link: slow work answers later (the till keeps running); older apps still answer directly.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.window = globalThis
globalThis.requestAnimationFrame = (f) => setTimeout(f, 0)
const { ask, tell, appHas } = await import('../../src/core/native.js')

test('the new app answers later, and says when something failed', async () => {
  const calls = []
  window.SiniMartNative = {
    call: (id, method, args) => {
      calls.push([method, JSON.parse(args)])
      setTimeout(
        () =>
          window.__smReply(id, method !== 'labelProbe', method === 'bleScan' ? '[{"name":"CT221B"}]' : 'no printer'),
        5,
      )
    },
  }
  let done = false
  const p = ask('bleScan').then((v) => {
    done = true
    return v
  })
  assert.equal(done, false, 'the page carries on while the app works')
  assert.deepEqual(JSON.parse(await p), [{ name: 'CT221B' }])
  await assert.rejects(ask('labelProbe', 'AA:BB'), /no printer/)
  assert.deepEqual(calls[1], ['labelProbe', ['AA:BB']])
})

test('an app from before still works, and quick calls are told at once', async () => {
  let opened = null
  window.SiniMartNative = {
    print: (b) => b === 'QUJD',
    openUrl: (u) => {
      opened = u
    },
    hasSecondScreen: () => true,
  }
  assert.equal(await ask('print', 'QUJD'), 'true')
  await assert.rejects(ask('bleScan'), /Update the Sini Mart Android app/)
  assert.ok(appHas('openUrl'))
  tell('openUrl', 'https://wa.me/')
  assert.equal(opened, 'https://wa.me/')
  assert.equal(tell('hasSecondScreen'), true)
  assert.equal(tell('nothing'), undefined)
  delete window.SiniMartNative
  await assert.rejects(ask('print', ''), /needs the Sini Mart Android app/)
})
