// Item pictures: AI matches photos to the items they show.
import { useState, useRef } from 'react'
import { canPickMany } from '../core/native'
import { findBarcode } from '../items/catalog'
import { bestMatch, NotReady, ItemSelect } from './aiParts'
import { photoForAi, aiCall, aiReady } from './ai'
import { photoToDataUrl, putImage } from '../core/images'
import { toast } from '../core/ui'
import { Camera } from 'lucide-react'

// Item pictures: AI matches photos to items
export function PhotoMatch({ db, setDb, cloud }) {
  const [rows, setRows] = useState(null),
    [busy, setBusy] = useState(false),
    [prog, setProg] = useState(0),
    [replace, setReplace] = useState(false)
  const ref = useRef()
  const matchOf = (r) => {
    const bc = String(r.barcode || '').replace(/\D/g, '')
    if (bc.length >= 6) {
      const it = findBarcode(db.items, bc)?.item
      if (it) return { itemId: it.id, how: 'barcode' }
    }
    const id = bestMatch(db, [r.name, r.size].filter(Boolean).join(' '), 0.6)
    return { itemId: id, how: id ? 'name' : '' }
  }
  const run = async (files) => {
    const list = [...files].slice(0, 40)
    if (!list.length) return
    setBusy(true)
    setProg(0)
    setRows([])
    const out = []
    let done = 0
    const one = async (f) => {
      try {
        const ph = await photoForAi(f, 1000)
        const r = await aiCall(cloud, 'newitem', {
          images: [{ data: ph.data, mediaType: ph.mediaType }],
          categories: [],
        })
        const row = {
          file: f,
          thumb: ph.thumb,
          read: [r.name, r.size].filter(Boolean).join(' '),
          barcode: r.barcode || '',
        }
        out.push({ ...row, ...matchOf(r), use: true })
      } catch (e) {
        out.push({
          file: f,
          thumb: URL.createObjectURL(f),
          read: '',
          barcode: '',
          itemId: null,
          how: '',
          use: false,
          err: e.message,
        })
      }
      setProg(++done)
    }
    const q = [...list]
    await Promise.all(
      [0, 1, 2].map(async () => {
        while (q.length) await one(q.shift())
      }),
    )
    setRows(out)
    setBusy(false)
  }
  const set = (i, patch) => setRows((rs) => rs.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = (x, i) => {
    if (!x.use || !x.itemId) return false
    const it = db.items.find((a) => a.id === x.itemId)
    if (!it || (it.image && !replace)) return false
    if (rows.findIndex((y) => y.use && y.itemId === x.itemId) !== i) return false
    return true
  }
  const todo = rows ? rows.filter(ready) : []
  const apply = async () => {
    const keys = []
    for (const x of todo) {
      try {
        const url = await photoToDataUrl(x.file)
        const key = 'img_' + x.itemId + '_' + Date.now().toString(36)
        await putImage(key, url)
        keys.push([x.itemId, key])
      } catch {
        /* skip */
      }
    }
    setDb((d) => {
      for (const [id, key] of keys) {
        const it = d.items.find((i) => i.id === id)
        if (it) it.image = key
      }
      return d
    })
    toast(`${keys.length} picture${keys.length === 1 ? '' : 's'} added`)
    setRows((rs) => rs.filter((x, i) => !ready(x, i)))
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Item pictures from photos</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Choose many product photos at once (the front of the pack; up to 40). The AI reads each one — name, size,
          barcode — and matches it to your item by barcode first, then by name. You check the matches, then the pictures
          are added to the item list.
        </div>
        <input
          ref={ref}
          type="file"
          accept="image/*"
          multiple={canPickMany()}
          style={{ display: 'none' }}
          onChange={(e) => {
            run(e.target.files)
            e.target.value = ''
          }}
        />
        <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={busy || !aiReady(cloud)} onClick={() => ref.current.click()}>
            <Camera size={16} />
            {busy ? `Reading ${prog}…` : 'Choose product photos'}
          </button>
          <label className="small tick">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace pictures
            items already have
          </label>
        </div>
      </div>
      {rows?.length > 0 && !busy && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Photo</th>
                  <th>Read from photo</th>
                  <th>Item in Sini Mart</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => {
                  const it = db.items.find((a) => a.id === x.itemId)
                  const dup = x.use && x.itemId && rows.findIndex((y) => y.use && y.itemId === x.itemId) !== i
                  return (
                    <tr key={i}>
                      <td>
                        <label className="tick">
                          <input
                            type="checkbox"
                            checked={x.use}
                            onChange={(e) => set(i, { use: e.target.checked })}
                            aria-label="Use this photo"
                          />
                        </label>
                      </td>
                      <td>
                        <img src={x.thumb} alt={'Photo ' + (i + 1)} style={{ height: 56, borderRadius: 6 }} />
                      </td>
                      <td>
                        {x.read || <span className="muted">could not read</span>}
                        {x.barcode ? <div className="small muted">{x.barcode}</div> : ''}
                        {x.err ? (
                          <div className="small" style={{ color: 'var(--danger)' }}>
                            {x.err}
                          </div>
                        ) : (
                          ''
                        )}
                      </td>
                      <td style={{ minWidth: 220 }}>
                        <ItemSelect
                          db={db}
                          text={x.read}
                          value={x.itemId}
                          onChange={(v) => set(i, { itemId: v, how: v ? 'chosen' : '' })}
                        />
                      </td>
                      <td className="small">
                        {!x.itemId ? (
                          <span className="badge amber">choose the item</span>
                        ) : dup ? (
                          <span className="badge amber">another photo already uses this item</span>
                        ) : it?.image && !replace ? (
                          <span className="badge gray">already has a picture</span>
                        ) : (
                          <span className="badge green">
                            {x.how === 'barcode' ? 'barcode match' : x.how === 'name' ? 'name match' : 'ready'}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} disabled={!todo.length} onClick={apply}>
            Add {todo.length} picture{todo.length === 1 ? '' : 's'} to the item list
          </button>
        </div>
      )}
    </div>
  )
}
