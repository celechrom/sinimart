// Smart search, for every search box: the words typed can be in any order, and every one of them must be there.
// Capitals, accents, spaces and signs make no difference: "7up" finds 7-UP, "100plus" finds 100 PLUS, "caffe" CAFFÈ.

const DOT = '٫' // stands for the point inside a number, so that 1.5L and 15L stay different
const LONG_NUMBER = 5 // digits: a shorter number beside other words is a size (MILO 200), not a piece of a barcode

// small letters without accents (plain English text, nearly all of it, skips the slow part)
const fold = (v) => {
  const s = String(v ?? '').toLowerCase()
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7f]*$/.test(s) ? s : s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
}
// the letters and numbers of a text, sign by sign: "coca-cola 1.5l" → coca, cola, 1.5l
const wordsOf = (s) => s.replace(/(\d)\.(?=\d)/g, '$1' + DOT).match(/[\p{L}\p{M}\p{N}٫]+/gu) || []

// a text made ready to be searched; its words are taken apart only when a search needs them
class Text {
  constructor(fields) {
    this.fields = fields.filter((f) => f != null).map(fold)
    this.all = this.fields.join('\n')
    this.apart = null // " coca cola zero": a word begins after each space
    this.together = '' // "cocacolazero", and where each word begins in it
    this.starts = null
  }
  split() {
    const words = this.fields.map(wordsOf)
    this.apart = words.map((l) => ' ' + l.join(' ')).join('\n')
    this.together = words.map((l) => l.join('')).join('\n')
    this.starts = new Set()
    let at = 0
    for (const l of words) {
      for (const w of l) {
        this.starts.add(at)
        at += w.length
      }
      at++ // the line end between two fields
    }
  }
  // does a word of the text begin with this? (across: also when it runs on into the words after it)
  begins(run, across = true) {
    if (!run) return false
    if (this.apart === null) this.split()
    if (this.apart.includes(' ' + run)) return true
    if (!across) return false
    for (let at = this.together.indexOf(run); at >= 0; at = this.together.indexOf(run, at + 1))
      if (this.starts.has(at)) return true
    return false
  }
  has(w) {
    if (this.all.includes(w.typed)) return true
    if (w.digits) return this.all.includes(w.digits)
    return w.loose && this.begins(w.run)
  }
}

const readWord = (typed) => {
  const run = wordsOf(typed).join('')
  return {
    typed,
    run,
    number: /^\d+$/.test(typed),
    loose: run.length > 1 && /\p{L}/u.test(run), // "7up", "coca-cola"; a lone letter or a number is taken as typed
    digits: run !== typed && /^\d{4,}$/.test(run) ? run : '', // 012-345 → 012345
  }
}
// what was typed, read once per search: null when nothing was typed
let last = { q: null, need: null }
function readQuery(q) {
  const t = String(q ?? '')
  if (last.q === t) return last.need
  const all = fold(t).split(/\s+/).filter(Boolean).map(readWord)
  const real = all.filter((w) => w.run) // a sign on its own ("&", "-") counts only when nothing else was typed
  const words = real.length ? real : all
  const need = words.length
    ? { words, phrase: all.map((w) => w.typed).join(' '), run: words.map((w) => w.run).join('') }
    : null
  last = { q: t, need }
  return need
}

// An item is searched by its name and by its codes (SKU, barcodes).
export const searchable = (name, codes = []) => ({ name: new Text([name]), codes: new Text(codes) })
export function found(s, q) {
  const need = readQuery(q)
  if (!need) return true
  const several = need.words.length > 1
  return need.words.every(
    (w) => s.name.has(w) || (!(several && w.number && w.typed.length < LONG_NUMBER) && s.codes.has(w)),
  )
}
// how well a name fits, best = 0: it starts with what was typed, has it in one piece, has words that begin with each
// word typed, or only has them somewhere inside
export function rank(s, q) {
  const need = readQuery(q)
  if (!need || s.name.all.startsWith(need.phrase)) return 0
  const several = need.words.length > 1
  if (several && s.name.begins(need.run)) return 1
  return need.words.every((w) => s.name.begins(w.run, w.loose)) ? 2 : 3
}

// Any other list: finder(q)(…what a row says) → does the row have every word typed?
export function finder(q) {
  const need = readQuery(q)
  if (!need) return () => true
  return (...fields) => {
    const text = new Text(fields)
    return need.words.every((w) => text.has(w))
  }
}
// a phone number without its spaces and dashes, to be searched beside the number as written
export const digitsOf = (phone) => String(phone || '').replace(/\D/g, '')
