// Settings: each shop's DuitNow QR, read from the picture the bank gives.
import { decodePhoto } from '../core/images'
import jsQR from 'jsqr'
import { useState } from 'react'
import { describeQr, qrAmountOn, qrDataUrl, withAmount } from '../money/duitnow'
import { toast, SwitchRow, Modal } from '../core/ui'
import { storeName } from '../core/model'
import { QrCode, CheckCircle2, Upload } from 'lucide-react'

// DuitNow QR with the amount filled in
async function decodeQrFile(file) {
  const pic = await decodePhoto(file)
  try {
    const tries = [1, 0.8, 0.6, 0.45, 0.3, 0.2, 1.5] // photos of other banks' fancier QR often decode at another size
    for (const f of tries) {
      const w = Math.max(200, Math.round(Math.min(f > 1 ? 2000 : 1400, pic.width * (f > 1 ? f : 1)) * (f > 1 ? 1 : f))),
        h = Math.round((pic.height * w) / pic.width)
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const cx = cv.getContext('2d')
      cx.fillStyle = '#fff'
      cx.fillRect(0, 0, w, h)
      cx.drawImage(pic.source, 0, 0, w, h)
      const img = cx.getImageData(0, 0, w, h)
      const r = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' })
      if (r?.data) {
        // small picture of the QR area only (kept with the shop, synced to every device)
        const L = r.location,
          xs = [L.topLeftCorner.x, L.topRightCorner.x, L.bottomLeftCorner.x, L.bottomRightCorner.x],
          ys = [L.topLeftCorner.y, L.topRightCorner.y, L.bottomLeftCorner.y, L.bottomRightCorner.y]
        const pad = (Math.max(...xs) - Math.min(...xs)) * 0.12
        const x0 = Math.max(0, Math.min(...xs) - pad),
          y0 = Math.max(0, Math.min(...ys) - pad),
          side = Math.min(
            w - x0,
            h - y0,
            Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + pad * 2,
          )
        const pv = document.createElement('canvas')
        pv.width = pv.height = 360
        const pc = pv.getContext('2d')
        pc.fillStyle = '#fff'
        pc.fillRect(0, 0, 360, 360)
        pc.imageSmoothingEnabled = false
        pc.drawImage(cv, x0, y0, side, side, 0, 0, 360, 360)
        return { text: r.data, preview: pv.toDataURL('image/png') }
      }
    }
    return { text: null, preview: null }
  } finally {
    pic.close()
  }
}

export function DuitNowCard({ db, setDb }) {
  const s = db.settings
  const [test, setTest] = useState(null) // store id
  const [testPoi, setTestPoi] = useState(s.duitnowPoi === '11' ? '11' : '12')
  const [paste, setPaste] = useState(null) // { storeId, text }
  const save = (storeId, text, preview) => {
    const d0 = describeQr(text)
    if (!d0.ok) {
      toast(d0.why || 'Not a DuitNow QR')
      return false
    }
    setDb((d) => {
      const st = d.stores.find((x) => x.id === storeId)
      st.duitnowPayload = text
      if (preview) st.duitnowQr = preview
      return d
    })
    toast(`DuitNow QR saved for ${storeName(db, storeId)}${d0.name ? ': ' + d0.name : ''}`)
    return true
  }
  const upload = async (storeId, file) => {
    try {
      const r = await decodeQrFile(file)
      if (!r.text) {
        toast('Could not read a QR in that picture — try a sharper, straight photo, or Paste QR text')
        return
      }
      save(storeId, r.text, r.preview)
    } catch {
      toast('Could not read that image')
    }
  }
  const any = db.stores.some((x) => x.duitnowPayload)
  const testShop = test && db.stores.find((x) => x.id === test)
  return (
    <>
      <h4 style={{ marginTop: 22 }}>
        <QrCode size={16} /> DuitNow QR — one per shop
      </h4>
      <div className="muted small" style={{ marginBottom: 8 }}>
        Upload each shop's own DuitNow QR from Public Bank (photo or screenshot). It shows on that shop's customer
        display and payment screen.
      </div>
      {db.stores.map((st) => {
        const info = st.duitnowPayload ? describeQr(st.duitnowPayload) : null
        return (
          <div
            key={st.id}
            className="row"
            style={{
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              padding: '10px 0',
              borderBottom: '1px solid var(--line)',
            }}
          >
            {st.duitnowQr ? (
              <img
                src={st.duitnowQr}
                alt={'DuitNow QR of ' + st.name}
                style={{ width: 84, height: 84, objectFit: 'contain', border: '1px solid var(--line)' }}
              />
            ) : (
              <div
                style={{
                  width: 84,
                  height: 84,
                  border: '1px dashed var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <QrCode color="var(--muted)" />
              </div>
            )}
            <div className="grow">
              <b>{st.name}</b>
              {info ? (
                info.ok ? (
                  <div className="small">
                    <CheckCircle2 size={14} color="var(--ok)" /> {info.name || 'DuitNow QR'}
                    {info.city ? ' · ' + info.city : ''}
                    {info.merchantId ? ' · ID ' + info.merchantId : ''}
                    {info.note && <div className="why">{info.note}</div>}
                  </div>
                ) : (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    {info.why}
                  </div>
                )
              ) : (
                <div className="small muted">
                  {st.duitnowQr
                    ? 'Picture only — upload again to read the QR inside'
                    : s.duitnowQr
                      ? 'Using the business QR'
                      : 'No QR yet'}
                </div>
              )}
              <div className="row" style={{ flexWrap: 'wrap', marginTop: 6, gap: 6 }}>
                <label className="btn sm">
                  <Upload size={14} />
                  {st.duitnowQr ? 'Replace' : 'Upload QR'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const fl = e.target.files[0]
                      e.target.value = ''
                      if (fl) upload(st.id, fl)
                    }}
                  />
                </label>
                <button className="btn sm ghost" onClick={() => setPaste({ storeId: st.id, text: '' })}>
                  Paste QR text
                </button>
                {info?.ok && (
                  <button className="btn sm" onClick={() => setTest(st.id)}>
                    <QrCode size={14} />
                    Test RM 0.10
                  </button>
                )}
                {(st.duitnowQr || st.duitnowPayload) && (
                  <button
                    className="btn sm ghost"
                    onClick={() =>
                      setDb((d) => {
                        const x = d.stores.find((y) => y.id === st.id)
                        delete x.duitnowQr
                        delete x.duitnowPayload
                        return d
                      })
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {s.duitnowQr && (
        <div className="small muted" style={{ marginTop: 6 }}>
          An older business-wide QR is also saved and is used by shops without their own.{' '}
          <button
            className="btn sm ghost"
            onClick={() =>
              setDb((d) => {
                d.settings.duitnowQr = null
                d.settings.duitnowPayload = null
                return d
              })
            }
          >
            Remove it
          </button>
        </div>
      )}
      {any && (
        <SwitchRow
          label="Put the sale amount in the QR"
          hint="Customers scan and the amount is already filled in. Payment still goes to the shop's account; the cashier checks it arrived. Test each shop's QR with a few banking apps first."
          checked={qrAmountOn(s)}
          onChange={(v) =>
            setDb((d) => {
              d.settings.duitnowAmount = v
              d.settings.qrAmountV1 = true
              return d
            })
          }
        />
      )}
      {testShop && (
        <Modal title={`Test ${testShop.name}: scan and pay RM 0.10`} onClose={() => setTest(null)}>
          <div className="seg" style={{ marginBottom: 8, justifyContent: 'center' }}>
            {[
              ['11', 'Version A (as the bank made it)'],
              ['12', 'Version B (amount QR — default)'],
            ].map(([k, l]) => (
              <button key={k} className={testPoi === k ? 'on' : ''} onClick={() => setTestPoi(k)}>
                {l}
              </button>
            ))}
          </div>
          <div style={{ textAlign: 'center' }}>
            <img
              src={qrDataUrl(withAmount(testShop.duitnowPayload, 0.1, testPoi), 300)}
              alt="Test DuitNow QR for RM 0.10"
              style={{ width: 280, height: 280 }}
            />
          </div>
          <div className="small" style={{ textAlign: 'center', margin: '8px 0' }}>
            {(s.duitnowPoi === '11' ? '11' : '12') === testPoi ? (
              'This version is the one customers get now.'
            ) : (
              <button
                className="btn sm primary"
                onClick={() => {
                  setDb((d) => {
                    d.settings.duitnowPoi = testPoi
                    return d
                  })
                  toast('Customers now get this version')
                }}
              >
                Use this version for customers
              </button>
            )}
          </div>
          <ol className="small" style={{ lineHeight: 1.8 }}>
            <li>Scan with your phone's banking app (try Public Bank, Maybank, CIMB, TNG eWallet).</li>
            <li>
              The amount should show <b>RM 0.10</b> already filled in, paid to{' '}
              <b>{describeQr(testShop.duitnowPayload).name}</b>.
            </li>
            <li>Pay, and check the money arrived in this shop's Public Bank account.</li>
            <li>If an app refuses the QR, turn the switch off — the normal QR keeps working.</li>
          </ol>
        </Modal>
      )}
      {paste && (
        <Modal
          title={`Paste the DuitNow QR text — ${storeName(db, paste.storeId)}`}
          onClose={() => setPaste(null)}
          footer={
            <button
              className="btn primary"
              disabled={!paste.text.trim()}
              onClick={() => {
                if (save(paste.storeId, paste.text.trim(), qrDataUrl(paste.text.trim(), 300))) setPaste(null)
              }}
            >
              SAVE
            </button>
          }
        >
          <div className="small muted" style={{ marginBottom: 8 }}>
            If the picture can't be read, scan the QR with any QR reader app, copy the text (it starts with 000201…) and
            paste it here.
          </div>
          <textarea
            aria-label="DuitNow QR text"
            className="input"
            rows={4}
            style={{ fontFamily: 'monospace' }}
            value={paste.text}
            onChange={(e) => setPaste({ ...paste, text: e.target.value })}
          />
        </Modal>
      )}
    </>
  )
}
