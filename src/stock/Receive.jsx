import { useRef, useState } from 'react'
import { ScanLine, Camera, FilePlus2, CircleCheck, Images, Sparkles } from 'lucide-react'
import { money, r2, uid, fmtDT } from '../core/format'
import { Modal, toast, askConfirm, rowButton } from '../core/ui'
import { draftFromRows } from './ocr/match'
import { aiCall, aiReady, photoForAi } from '../ai/ai'
import { useStore } from '../core/store'
import { findPO, STATUS } from './receiving'
import { Review } from './ReceiveReview'
import { ALL } from '../core/shops'
import { canPickMany } from '../core/native'

// List screen
export default function ReceiveStock({ db, setDb, user, isManager, cloud }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [tab, setTab] = useState('pending')
  const [scan, setScan] = useState(null) // progress
  const [draft, setDraft] = useState(null)
  const fileRef = useRef()
  const camRef = useRef()
  const list = db.receivings
    .filter((r) => r.status === tab && (storeId === ALL || r.storeId === storeId))
    .sort((a, b) => b.createdAt - a.createdAt)
  const pendingCount = db.receivings.filter(
    (r) => r.status === 'pending' && (storeId === ALL || r.storeId === storeId),
  ).length

  // Invoices are only ever read by AI (Claude) — much better on handwriting, faded thermal paper and odd layouts.
  // There is no on-device reader any more: when AI can't be reached, the staff can try again or type the lines in.
  const readInvoice = async (files) => {
    if (!files.length) return
    for (;;) {
      let why = ''
      if (!aiReady(cloud))
        why =
          "This device isn't connected to Sini Mart cloud, so AI can't read the invoice. The owner connects it from the menu → Connect to cloud."
      else if (navigator.onLine === false) why = 'No internet — AI needs internet to read the invoice.'
      else {
        try {
          await runAi(files)
          return
        } catch (e) {
          why = e.message || String(e)
        }
      }
      const again = await askConfirm(
        <>
          <b>AI couldn't read the invoice</b>
          <p>{why}</p>
          <p>Try again, or close this and use “Enter manually”.</p>
        </>,
        { ok: 'TRY AGAIN', cancel: 'Close' },
      )
      if (!again) return
    }
  }
  const runAi = async (files) => {
    setScan({ page: 1, pages: files.length, step: 0 })
    const tick = setInterval(() => setScan((x) => (x ? { ...x, step: Math.min(x.step + 1, 3) } : x)), 3500)
    try {
      const shots = []
      for (const f of files.slice(0, 6)) shots.push(await photoForAi(f))
      const r = await aiCall(cloud, 'invoice', {
        images: shots.map(({ data, mediaType }) => ({ data, mediaType })),
        suppliers: (db.suppliers || []).map((x) => x.name),
      })
      const rows = (r.rows || []).map((x) => {
        const qty = Number(x.qty) || 0,
          unitPrice = x.unitPrice == null ? null : Number(x.unitPrice),
          amount = x.amount == null ? null : Number(x.amount)
        const mathOk =
          unitPrice != null && amount != null
            ? Math.abs(qty * unitPrice - amount) <= Math.max(0.05, amount * 0.02)
            : null
        const listPrice = x.listPrice == null ? null : Number(x.listPrice),
          discount = x.discount == null ? null : Number(x.discount)
        return {
          desc: x.desc || '',
          alt: x.itemName || '',
          itemName: x.itemName || '',
          listPrice,
          discount,
          code: x.code || '',
          barcode: (x.barcode || '').replace(/\D/g, ''),
          qty,
          unitPrice,
          amount,
          packSize: Number(x.packSize) > 1 ? Number(x.packSize) : 1,
          packHints: Number(x.packSize) > 1 ? [Number(x.packSize)] : [],
          uom: x.uom || '',
          raw: [x.code, x.desc, x.uom].filter(Boolean).join(' '),
          mathOk,
        }
      })
      const d = draftFromRows(
        { supplier: r.supplier || '', invoiceNo: r.invoiceNo || '', date: r.date || '', total: r.total ?? null },
        rows,
        db,
      )
      const terms = Number(r.paymentTermsDays) > 0 ? Number(r.paymentTermsDays) : null
      const ai = {
        terms,
        dueDate: r.dueDate || (terms && r.date ? addDays(r.date, terms) : ''),
        billTo: r.billTo || '',
        deliveryTo: r.deliveryTo || '',
        orderNo: r.orderNo || '',
        salesRep: r.salesRep || '',
        bankAccount: r.bankAccount || '',
        remarks: r.remarks || '',
        supplierAddress: r.supplierAddress || '',
        supplierPhone: r.supplierPhone || '',
        supplierEmail: r.supplierEmail || '',
      }
      setDraft({
        ai,
        poId: findPO(db, d.supplier, storeId, d.rows),
        storeId,
        id: uid('rv_'),
        createdAt: Date.now(),
        createdBy: user.id,
        status: 'new',
        source: 'ai',
        ...d,
        images: shots.map((p) => p.thumb),
        previews: shots.map((p) => p.preview),
        updateCost: true,
        note: '',
      })
      if (!d.rows.length) toast('No item lines found — retake the photo or enter manually')
    } finally {
      clearInterval(tick)
      setScan(null)
    }
  }

  if (draft)
    return (
      <Review
        db={db}
        setDb={setDb}
        user={user}
        isManager={isManager}
        draft={draft}
        key={draft.id}
        onClose={() => setDraft(null)}
      />
    )

  return (
    <>
      <div
        className="card card-pad"
        style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', background: 'var(--brand-50)' }}
      >
        <ScanLine size={40} color="var(--brand-600)" />
        <div style={{ flex: 1, minWidth: 220 }}>
          <b style={{ fontSize: 17 }}>Scan a supplier invoice or delivery order</b>
          <div className="muted small">
            Take a clear, flat photo of each page (up to 6). <Sparkles size={12} /> AI reads it and matches the items,
            then they are reviewed {isManager ? 'and accepted' : 'by a manager'} before stock changes.
            {!aiReady(cloud) && <b> AI reads every invoice — connect this device to Sini Mart cloud first.</b>}
          </div>
        </div>
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = [...e.target.files]
            e.target.value = ''
            readInvoice(f)
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple={canPickMany()}
          hidden
          onChange={(e) => {
            const f = [...e.target.files]
            e.target.value = ''
            readInvoice(f)
          }}
        />
        <button
          className="btn primary"
          onClick={() => camRef.current.click()}
          title="Claude (AI) reads the photo — handwriting and faded paper too"
        >
          <Camera size={18} />
          SCAN INVOICE
        </button>
        <button className="btn" onClick={() => fileRef.current.click()}>
          <Images size={18} />
          FROM GALLERY
        </button>
        <button
          className="btn"
          onClick={() =>
            setDraft({
              storeId,
              poId: null,
              id: uid('rv_'),
              createdAt: Date.now(),
              createdBy: user.id,
              status: 'new',
              source: 'manual',
              supplier: '',
              invoiceNo: '',
              invoiceDate: '',
              invoiceTotal: null,
              rows: [],
              images: [],
              previews: [],
              updateCost: true,
              note: '',
            })
          }
        >
          <FilePlus2 size={18} />
          Enter manually
        </button>
      </div>
      <div className="toolbar">
        <div className="seg">
          {['pending', 'accepted', 'rejected'].map((k) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {STATUS[k][0]}
              {k === 'pending' && pendingCount ? ` (${pendingCount})` : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Supplier</th>
              <th className="hide-sm">Invoice</th>
              <th className="hide-sm">Pay by</th>
              <th className="num">Lines</th>
              <th className="num">Amount</th>
              <th className="hide-sm">By</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const tot = r2(r.rows.filter((x) => x.include).reduce((a, x) => a + (x.amount || 0), 0))
              return (
                <tr
                  key={r.id}
                  className="click"
                  {...rowButton(() => setDraft({ ...structuredClone(r), previews: r.images || [] }))}
                >
                  <td>{fmtDT(r.createdAt)}</td>
                  <td>{r.supplier || '—'}</td>
                  <td className="hide-sm">{r.invoiceNo || '—'}</td>
                  <td className="hide-sm">{r.ai?.dueDate || '—'}</td>
                  <td className="num">{r.rows.filter((x) => x.include).length}</td>
                  <td className="num">{m(tot)}</td>
                  <td className="hide-sm">{db.employees.find((e) => e.id === r.createdBy)?.name}</td>
                  <td>
                    <span className={STATUS[r.status][1]}>{STATUS[r.status][0]}</span>
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={8} className="muted">
                  {tab === 'pending' ? 'Nothing waiting for approval' : 'None yet'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {scan && (
        <Modal title="Claude is reading your invoice" onClose={() => {}}>
          <div className="muted" style={{ marginBottom: 12 }}>
            <Sparkles size={14} /> {scan.pages} photo{scan.pages > 1 ? 's' : ''} sent to AI — it reads the whole
            invoice, not just the table.
          </div>
          {[
            'Reading the invoice header — supplier, number, date, terms',
            'Reading every item line, quantity and price',
            'Working out carton sizes and discounts',
            'Matching the lines to your items',
          ].map((t, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                padding: '5px 0',
                opacity: i > scan.step ? 0.35 : 1,
              }}
            >
              {i < scan.step ? (
                <CircleCheck size={16} style={{ color: 'var(--ok)' }} />
              ) : i === scan.step ? (
                <Sparkles size={16} />
              ) : (
                <span style={{ width: 16 }} />
              )}
              <span>{t}</span>
            </div>
          ))}
          <div className="minibar" style={{ height: 8, marginTop: 12 }}>
            <i style={{ width: (scan.step + 1) * 25 + '%', transition: 'width .6s' }} />
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            Needs internet. Usually 10–25 seconds.
          </div>
        </Modal>
      )}
    </>
  )
}
function addDays(iso, n) {
  const t = new Date(iso + 'T00:00:00')
  if (isNaN(t)) return ''
  t.setDate(t.getDate() + n)
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
}
