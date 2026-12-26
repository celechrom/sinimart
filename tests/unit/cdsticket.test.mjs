import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newestLine, countItems, itemsText, linesToHide, fitEm } from '../../src/sales/cdsTicket.js'

const L = (key, qty) => ({ key, name: key, qty })

test('the big line is the one just added or added to', () => {
  const a = [L('a', 1), L('b', 1)]
  assert.equal(newestLine(null, a), 'b')
  assert.equal(newestLine({ lines: a, newest: 'b' }, [L('a', 2), L('b', 1)]), 'a', 'scanned again')
  assert.equal(newestLine({ lines: [L('a', 2), L('b', 1)], newest: 'a' }, a), 'a', 'one less: stays')
  assert.equal(newestLine({ lines: a, newest: 'b' }, [L('a', 1)]), 'a', 'taken off: the last one left')
  assert.equal(newestLine({ lines: a, newest: 'b' }, []), null)
  assert.equal(newestLine({ lines: [L('r', -1)], newest: 'r' }, [L('r', -2), L('z', -1)]), 'z')
})
test('things are counted; a weighed one is one thing', () => {
  assert.equal(countItems([L('a', 2), L('b', 0.456), L('c', -1)]), 4)
  assert.equal(itemsText(1), '1 item')
  assert.equal(itemsText(4), '4 items')
})
test('the first lines go when the ticket is too long, with room for the note', () => {
  assert.equal(linesToHide([50, 50, 50], 150, 40), 0)
  assert.equal(linesToHide([50, 50, 50, 50], 150, 40), 2)
  assert.equal(linesToHide([50], 20, 40), 1)
})
test('a long amount gets smaller, a short one never bigger than asked', () => {
  assert.equal(fitEm('RM 9.90', 3, 15), 3)
  assert.ok(fitEm('RM 12345.60', 5.6, 28) < 4.3)
})
