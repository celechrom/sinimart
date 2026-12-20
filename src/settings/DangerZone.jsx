// Settings → Danger zone: clear all sales data, after a backup and typing the shop's name.
import { useState } from 'react'
import { downloadFile } from '../core/format'
import { askManagerPin } from '../staff/ManagerPin'
import { logAudit } from '../core/audit'
import { toast, Modal, Field } from '../core/ui'
import { Download, Check } from 'lucide-react'
import { roleOf } from '../core/perms'
import { storedOf } from '../core/sorted'

// wiping sales is the owner's call only, needs a backup first, the owner PIN and the shop name typed out.
// Receipt numbers keep counting up (never start again at 1), and the wipe is written in the audit log.
export function DangerZone({ db, setDb, user }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [backed, setBacked] = useState(false)
  const owner = !!user && roleOf(db, user).fixed
  const openShifts = db.shifts.filter((x) => !x.closedAt).length
  const parked = (db.openTickets || []).length
  const why = !owner
    ? 'Only the owner can do this'
    : openShifts
      ? `Close ${openShifts} open shift${openShifts === 1 ? '' : 's'} first`
      : parked
        ? `${parked} parked ticket${parked === 1 ? ' is' : 's are'} still waiting — finish or delete ${parked === 1 ? 'it' : 'them'} first`
        : ''
  const name = db.settings.storeName || 'Sini Mart'
  const sales = db.receipts.filter((r) => r.type !== 'refund').length
  const backup = () => {
    downloadFile(
      `sinimart-backup-before-clear-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(storedOf(db)),
      'application/json',
    )
    setBacked(true)
  }
  const go = async () => {
    const ok = await askManagerPin({
      db,
      title: 'Owner PIN',
      why: 'Clearing all sales data needs the owner.',
      need: (e) => roleOf(db, e).fixed,
    })
    if (!ok) return
    setDb((d) => {
      const n = d.receipts.length
      d.receipts = []
      d.shifts = []
      d.stockMoves = []
      d.openTickets = []
      d.ticketHistory = []
      d.customers.forEach((c) => {
        c.visits = 0
        c.spent = 0
      })
      logAudit(d, {
        type: 'clear_sales',
        employeeId: ok.id,
        detail: `${n} receipts, all shifts and stock history removed (backup downloaded first)`,
        amount: 0,
      })
      return d
    })
    setOpen(false)
    setTyped('')
    setBacked(false)
    toast('Sales data cleared — receipt numbers carry on from #' + String(db.settings.nextReceiptNo).padStart(5, '0'))
  }
  const ready = backed && typed.trim().toLowerCase() === name.trim().toLowerCase()
  return (
    <div className="card card-pad danger-zone" style={{ marginTop: 14 }}>
      <h4 style={{ color: 'var(--danger)' }}>Danger zone</h4>
      <div className="muted small" style={{ marginBottom: 10 }}>
        Clearing sales removes every receipt, shift and stock history on all shops. Items, stock levels and customers
        stay. This can't be undone except by restoring a backup.
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn danger" disabled={!!why} onClick={() => setOpen(true)}>
          Clear sales data…
        </button>
        {why && <span className="why">{why}</span>}
      </div>
      {open && (
        <Modal
          title="Clear all sales data?"
          onClose={() => setOpen(false)}
          footer={
            <>
              {!ready && (
                <span className="why">{!backed ? 'Download the backup first' : `Type ${name} to confirm`}</span>
              )}
              <button className="btn danger" disabled={!ready} onClick={go}>
                CLEAR SALES DATA
              </button>
            </>
          }
        >
          <div className="rv-warn red">
            {sales} sale{sales === 1 ? '' : 's'}, {db.shifts.length} shift{db.shifts.length === 1 ? '' : 's'} and{' '}
            {db.stockMoves.length} stock movement{db.stockMoves.length === 1 ? '' : 's'} will be deleted on every shop.
          </div>
          <Field label="1. Download a backup first">
            <div className="row">
              <button className="btn" onClick={backup}>
                <Download size={16} />
                {backed ? (
                  <>
                    Backup downloaded <Check size={14} aria-hidden="true" />
                  </>
                ) : (
                  'Download backup'
                )}
              </button>
            </div>
          </Field>
          <Field label={`2. Type the shop name: ${name}`}>
            <input
              className="input"
              aria-label="Shop name to confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={name}
            />
          </Field>
          <div className="muted small">
            3. The owner enters the PIN. Receipt numbers carry on — they never start again at 1.
          </div>
        </Modal>
      )}
    </div>
  )
}
