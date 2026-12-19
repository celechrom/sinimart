// Items → FROM PHOTO: a new item's name, size, barcode and category read from photos.
import { useState, useRef, useMemo } from 'react'
import { photoForAi, aiCall } from './ai'
import { toast, Modal, Field } from '../core/ui'
import { nameScore } from '../stock/ocr/match'
import { findBarcode } from '../items/catalog'
import { Sparkles, Camera, AlertTriangle } from 'lucide-react'
import { money } from '../core/format'

// New item from photo
export function NewItemFromPhoto({ db, cloud, onClose, onUse }) {
  const [shots, setShots] = useState([])
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState(null)
  const camRef = useRef()
  const add = async (files) => {
    const out = []
    for (const f of files) {
      try {
        out.push(await photoForAi(f, 1400))
      } catch {
        toast('Could not read that photo')
      }
    }
    setShots((x) => [...x, ...out].slice(0, 3))
  }
  const read = async () => {
    setBusy(true)
    try {
      const r = await aiCall(cloud, 'newitem', { images: shots, categories: db.categories.map((c) => c.name) })
      setRes(r)
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  const similar = useMemo(() => {
    if (!res?.name) return []
    return db.items
      .filter((i) => !i.hasVariants)
      .map((i) => ({ i, s: nameScore(res.name, i.name) }))
      .filter((x) => x.s >= 0.45)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map((x) => x.i)
  }, [res]) // eslint-disable-line
  const dupe = res?.barcode && findBarcode(db.items, res.barcode)?.item
  const use = () => {
    const cat = db.categories.find((c) => c.name === res.category)
    const prices = similar
      .map((i) => Number(i.price))
      .filter((p) => p > 0)
      .sort((a, b) => a - b)
    onUse({
      name: res.name,
      barcode: dupe ? '' : (res.barcode || '').replace(/\D/g, ''),
      categoryId: cat?.id || db.categories[0]?.id || null,
      price: prices.length ? prices[Math.floor(prices.length / 2)] : '',
      image: null,
      description: [res.size, res.note].filter(Boolean).join(' · '),
    })
  }
  return (
    <Modal
      title="New item from photo"
      onClose={onClose}
      footer={
        <>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {res ? (
            <button className="btn primary" onClick={use}>
              USE THIS — CHECK & SAVE
            </button>
          ) : (
            <button className="btn primary" disabled={!shots.length || busy} onClick={read}>
              <Sparkles size={16} />
              {busy ? 'Reading…' : 'READ WITH AI'}
            </button>
          )}
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 8 }}>
        Take 1–3 photos: the front of the pack, and the barcode.
      </div>
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={(e) => {
          add([...e.target.files])
          e.target.value = ''
        }}
      />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {shots.map((p, i) => (
          <img
            key={i}
            src={p.thumb}
            alt={'Photo ' + (i + 1)}
            style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }}
          />
        ))}
        {shots.length < 3 && (
          <button
            className="btn"
            style={{ width: 96, height: 96, flexDirection: 'column' }}
            onClick={() => camRef.current.click()}
          >
            <Camera size={22} />
            Photo
          </button>
        )}
      </div>
      {res && (
        <div style={{ marginTop: 12 }}>
          <div className="grid2">
            <Field label="Name">
              <input
                className="input"
                value={res.name || ''}
                onChange={(e) => setRes({ ...res, name: e.target.value })}
              />
            </Field>
            <Field label="Barcode">
              <input
                className="input"
                value={res.barcode || ''}
                onChange={(e) => setRes({ ...res, barcode: e.target.value })}
              />
            </Field>
            <Field label="Category">
              <select
                className="input"
                value={res.category || ''}
                onChange={(e) => setRes({ ...res, category: e.target.value })}
              >
                <option value="">—</option>
                {db.categories.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Size">
              <input
                className="input"
                value={res.size || ''}
                onChange={(e) => setRes({ ...res, size: e.target.value })}
              />
            </Field>
          </div>
          {dupe && (
            <div className="rv-warn">
              <AlertTriangle size={16} />
              This barcode is already on <b>{dupe.name}</b>.
            </div>
          )}
          {res.note && <div className="small muted">{res.note}</div>}
          {similar.length > 0 && (
            <>
              <div className="small" style={{ marginTop: 8 }}>
                <b>Similar items you sell</b> (the middle price is suggested)
              </div>
              <table className="tbl">
                <tbody>
                  {similar.map((i) => (
                    <tr key={i.id}>
                      <td>{i.name}</td>
                      <td className="num">{money(i.price, db.settings)}</td>
                      <td className="num muted">cost {money(i.cost, db.settings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
