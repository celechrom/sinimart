// Small parts the AI screens share: the not-set-up and choose-a-shop notes, errors, picking photos,
// picking the item a piece of text means.
import { toast } from '../core/ui'
import { canPickMany } from '../core/native'
import { AlertTriangle, Camera, X } from 'lucide-react'
import { aiReady, photoForAi } from './ai'
import { useState, useRef, useMemo } from 'react'
import { nameScore } from '../stock/ocr/match'
import { ALL } from '../core/shops'

export const copy = (text) => {
  navigator.clipboard?.writeText(text)
  toast('Copied')
}

export const pad4 = (n) => String(n).padStart(4, '0')

export const ShopNeeded = ({ storeId }) =>
  storeId === ALL ? (
    <div className="rv-warn">
      <AlertTriangle size={16} />
      Choose one shop at the top first.
    </div>
  ) : null

export const NotReady = ({ cloud }) =>
  !aiReady(cloud) ? (
    <div className="rv-warn">
      <AlertTriangle size={16} />
      Sign this device in to the cloud first (Settings → Cloud sync). AI needs internet.
    </div>
  ) : null

export const Err = ({ text }) =>
  text ? (
    <div className="rv-warn red">
      <AlertTriangle size={16} />
      {text}
    </div>
  ) : null

// photos for the AI (camera or gallery)
export function PhotoPick({ onChange, label = 'Take or choose photos', max = 4 }) {
  const [shots, setShots] = useState([])
  const ref = useRef()
  const add = async (files) => {
    const out = []
    for (const f of [...files].slice(0, Math.max(0, max - shots.length))) {
      try {
        out.push(await photoForAi(f))
      } catch {
        toast('Could not read that photo')
      }
    }
    const next = [...shots, ...out]
    setShots(next)
    onChange(next)
  }
  const drop = (i) => {
    const next = shots.filter((_, k) => k !== i)
    setShots(next)
    onChange(next)
  }
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple={canPickMany()}
        style={{ display: 'none' }}
        onChange={(e) => {
          add(e.target.files)
          e.target.value = ''
        }}
      />
      <button className="btn" onClick={() => ref.current.click()} disabled={shots.length >= max}>
        <Camera size={16} />
        {label}
      </button>
      {shots.map((s, i) => (
        <span key={i} style={{ position: 'relative' }}>
          <img src={s.thumb} alt={'Photo ' + (i + 1)} style={{ height: 56, borderRadius: 8, display: 'block' }} />
          <button
            className="iconbtn"
            aria-label="Remove photo"
            style={{
              position: 'absolute',
              top: -8,
              right: -8,
              background: 'var(--surface)',
              borderRadius: 99,
              width: 22,
              height: 22,
              minHeight: 0,
            }}
            onClick={() => drop(i)}
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <span className="muted small">
        {shots.length}/{max}
      </span>
    </div>
  )
}

// the item cards that look most like a piece of text
const cands = (db, text, n = 6) => {
  const q = String(text || '')
  return db.items
    .filter((i) => !i.hasVariants)
    .map((i) => ({ i, s: nameScore(q, i.name) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
}

export function ItemSelect({ db, text, value, onChange }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cands reads db.items only
  const list = useMemo(() => cands(db, text), [db.items, text])
  const extra = value && !list.some((c) => c.i.id === value) ? [{ i: db.items.find((x) => x.id === value) }] : []
  return (
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Item">
      <option value="">— choose item —</option>
      {[...extra, ...list]
        .filter((c) => c.i)
        .map((c) => (
          <option key={c.i.id} value={c.i.id}>
            {c.i.name}
          </option>
        ))}
    </select>
  )
}

export const bestMatch = (db, text, min = 0.55) => {
  const c = cands(db, text, 1)[0]
  return c && c.s >= min ? c.i.id : null
}

export function AiText({ text }) {
  return text ? <div className="ai-text">{text}</div> : null
}
