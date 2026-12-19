// Inventory → Expiry from photo (AI): expiry dates read from photos and added to the Expiry list.
import { useStore } from '../core/store'
import { useState } from 'react'
import { aiCall, aiReady } from './ai'
import { bestMatch, NotReady, ShopNeeded, PhotoPick, Err, ItemSelect } from './aiParts'
import { toast } from '../core/ui'
import { addBatch } from '../stock/batches'
import { ALL } from '../core/model'
import { Sparkles } from 'lucide-react'

// Expiry dates from photos
export function ExpiryPhoto({ db, setDb, cloud }) {
  const { storeId } = useStore()
  const [shots, setShots] = useState([]),
    [busy, setBusy] = useState(false),
    [rows, setRows] = useState(null),
    [err, setErr] = useState('')
  const run = async () => {
    setBusy(true)
    setErr('')
    setRows(null)
    try {
      const r = await aiCall(cloud, 'expiryphoto', {
        images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })),
      })
      setRows(
        (r.items || []).map((x) => ({
          ...x,
          itemId: bestMatch(db, [x.name, x.size].filter(Boolean).join(' ')),
          qty: x.qty ?? '',
          on: true,
        })),
      )
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const set = (i, patch) => setRows((rs) => rs.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = (x) => x.on && x.itemId && /^\d{4}-\d{2}-\d{2}$/.test(x.expiry) && Number(x.qty) > 0
  const add = () => {
    const pick = rows.filter(ready)
    if (!pick.length) return toast('Choose the item and the quantity first')
    setDb((d) => {
      for (const x of pick)
        addBatch(d, { itemId: x.itemId, storeId, expiry: x.expiry, qty: Number(x.qty), source: 'Photo (AI)' })
      return d
    })
    setRows((rs) => rs.filter((x) => !ready(x)))
    toast(`${pick.length} expiry date${pick.length > 1 ? 's' : ''} added`)
  }
  return (
    <div style={{ maxWidth: 940 }}>
      <NotReady cloud={cloud} />
      <ShopNeeded storeId={storeId} />
      <div className="card card-pad">
        <b>Expiry dates from photos</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Photograph the date on the packs or cartons (several products in one photo is fine). The AI reads the product
          and its expiry date; you confirm the item and how many, and they go onto the Expiry list so you get warned
          before they expire.
        </div>
        <PhotoPick onChange={setShots} label="Photo of the dates" />
        <div style={{ marginTop: 10 }}>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || !shots.length || storeId === ALL}
            onClick={run}
          >
            <Sparkles size={16} />
            {busy ? 'Reading…' : 'Read the dates'}
          </button>
        </div>
      </div>
      <Err text={err} />
      {rows && !rows.length && (
        <div className="card card-pad muted">No dates could be read — try a closer, sharper photo.</div>
      )}
      {rows?.length > 0 && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Read from photo</th>
                  <th>Item</th>
                  <th>Expires</th>
                  <th className="num">How many</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => (
                  <tr key={i}>
                    <td>
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={x.on}
                          onChange={(e) => set(i, { on: e.target.checked })}
                          aria-label="Include"
                        />
                      </label>
                    </td>
                    <td>
                      {x.name}
                      {x.size ? ' ' + x.size : ''}
                      {x.note ? <div className="small muted">{x.note}</div> : ''}
                    </td>
                    <td style={{ minWidth: 200 }}>
                      <ItemSelect
                        db={db}
                        text={[x.name, x.size].filter(Boolean).join(' ')}
                        value={x.itemId}
                        onChange={(v) => set(i, { itemId: v })}
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="date"
                        value={x.expiry}
                        onChange={(e) => set(i, { expiry: e.target.value })}
                        aria-label="Expiry date"
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        style={{ width: 80 }}
                        inputMode="numeric"
                        value={x.qty}
                        onChange={(e) => set(i, { qty: e.target.value })}
                        aria-label="Quantity"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} onClick={add}>
            Add to the expiry list
          </button>
        </div>
      )}
    </div>
  )
}
