// Back Office → Customers.
import { useRef, useState } from 'react'
import { Plus, Upload, Download, Trash2 } from 'lucide-react'
import { logAudit } from '../core/audit'
import { money, phoneOk, emailOk, r2, uid, parseCsv, downloadFile, toCsv, fmtDT, phoneMsg } from '../core/format'
import { useMore } from '../core/more'
import { toast, Toolbar, SearchBox, Modal, askConfirm, Field, rowButton } from '../core/ui'
import { NAME_MAX } from '../core/valid'
import { findCode, levelsOf } from '../items/catalog'
import { askReason, bigMoneyOk } from '../staff/ManagerPin'
import { finder, digitsOf } from '../core/search'

export function Customers({ db, setDb, user }) {
  const custFile = useRef()
  const s = db.settings
  const m = (n) => money(n, s)
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const find = finder(q)
  const list = db.customers.filter((c) => find(c.name, c.phone, digitsOf(c.phone), c.email))
  const [shownCustomers, moreCustomers] = useMore(list, [q, db.customers.length].join('|'))
  // points and limits are checked (no silent zeroes); changes to an existing customer are logged with a reason
  const cErr = (() => {
    if (!edit) return {}
    const pt = Number(edit.points),
      lim = Number(edit.creditLimit ?? 0),
      code = String(edit.code || '').trim()
    const item = code && findCode(db.items, code)
    const other =
      code &&
      db.customers.find(
        (c) =>
          c.id !== edit.id &&
          String(c.code || '')
            .trim()
            .toLowerCase() === code.toLowerCase(),
      )
    return {
      points:
        edit.points === '' || !isFinite(pt)
          ? 'Type the points (0 if none)'
          : pt < 0 || !Number.isInteger(pt)
            ? 'Whole points, 0 or more'
            : pt > 1000000
              ? 'At most 1,000,000 points'
              : '',
      limit:
        edit.creditLimit === '' || !isFinite(lim)
          ? 'Type the limit (0 = no credit)'
          : lim < 0
            ? "Can't be below 0"
            : lim > 100000
              ? 'At most 100,000'
              : '',
      code: item
        ? `This is the barcode of ${item.item.name} — use a different code`
        : other
          ? `${other.name} already has this code`
          : '',
    }
  })()
  const custWhy = !edit
    ? ''
    : !edit.name.trim()
      ? 'Type the name'
      : !phoneOk(edit.phone)
        ? 'Check the phone number'
        : !emailOk(edit.email)
          ? 'Check the email'
          : Object.values(cErr).find(Boolean)
            ? 'Fix the field marked in red'
            : ''
  const saveCustomer = async () => {
    if (custWhy) return
    const v = {
      ...edit,
      name: edit.name.trim(),
      phone: String(edit.phone || '').trim(),
      email: String(edit.email || '').trim(),
      points: Number(edit.points),
      creditLimit: r2(Number(edit.creditLimit ?? 0)),
    }
    const old = v.id && db.customers.find((c) => c.id === v.id)
    const ptsCh = old && (old.points || 0) !== v.points,
      limCh = old && (Number(old.creditLimit) || 0) !== v.creditLimit
    let why = ''
    if (ptsCh || limCh) {
      why = await askReason({
        title: `Change ${v.name}'s ${[ptsCh && 'points', limCh && 'credit limit'].filter(Boolean).join(' and ')}`,
        why:
          [
            ptsCh && `Points ${old.points || 0} → ${v.points}`,
            limCh && `Credit limit ${m(old.creditLimit || 0)} → ${m(v.creditLimit)}`,
          ]
            .filter(Boolean)
            .join(' · ') + '. Why?',
        options: ['Correction', 'Moved from old system', 'Goodwill / complaint', 'Agreed with the owner'],
      })
      if (!why) return
      const worth = ptsCh ? Math.abs(v.points - (old.points || 0)) * (Number(db.settings.pointValue) || 0.01) : 0
      if (
        !(await bigMoneyOk(
          db,
          user,
          Math.max(worth, limCh ? Math.abs(v.creditLimit - (old.creditLimit || 0)) : 0),
          'This change',
        ))
      )
        return
    }
    setDb((d) => {
      if (v.id)
        Object.assign(
          d.customers.find((c) => c.id === v.id),
          v,
        )
      else d.customers.push({ ...v, id: uid('cu_'), visits: 0, spent: 0, createdAt: Date.now() })
      if (ptsCh)
        logAudit(d, {
          type: 'points_edit',
          employeeId: user?.id,
          detail: `${v.name}: ${old.points || 0} → ${v.points} — ${why}`,
          amount: 0,
        })
      if (limCh)
        logAudit(d, {
          type: 'limit_edit',
          employeeId: user?.id,
          detail: `${v.name}: ${m(old.creditLimit || 0)} → ${m(v.creditLimit)} — ${why}`,
          amount: 0,
        })
      return d
    })
    setEdit(null)
    toast(v.id ? 'Customer saved' : 'Customer added')
  }
  return (
    <>
      <Toolbar>
        <button
          className="btn primary"
          onClick={() => setEdit({ id: null, name: '', phone: '', email: '', note: '', points: 0, creditLimit: 0 })}
        >
          <Plus size={16} />
          ADD CUSTOMER
        </button>
        <SearchBox value={q} onChange={setQ} name="Search customers" />
        <div style={{ flex: 1 }} />
        <input
          ref={custFile}
          type="file"
          accept=".csv"
          hidden
          onChange={async (e) => {
            const fl = e.target.files[0]
            e.target.value = ''
            if (!fl) return
            const [h, ...rows] = parseCsv(await fl.text())
            const ix = (n) => h.findIndex((x) => x.trim().toLowerCase() === n)
            const iN = ix('name') >= 0 ? ix('name') : ix('customer name'),
              iP = ix('phone'),
              iE = ix('email'),
              iPt = ix('points') >= 0 ? ix('points') : ix('points balance'),
              iNote = ix('note')
            if (iN < 0) return toast('CSV needs a "Name" column')
            let add = 0,
              upd = 0
            setDb((d) => {
              for (const r of rows) {
                const name = (r[iN] || '').trim()
                if (!name) continue
                const phone = iP >= 0 ? (r[iP] || '').trim() : ''
                const ex = d.customers.find(
                  (c) => (phone && c.phone === phone) || c.name.toLowerCase() === name.toLowerCase(),
                )
                const patch = {
                  name,
                  phone: phone || ex?.phone || '',
                  email: iE >= 0 ? (r[iE] || '').trim() : ex?.email || '',
                  note: iNote >= 0 ? r[iNote] || '' : ex?.note || '',
                }
                if (iPt >= 0 && r[iPt] !== '') patch.points = Math.max(0, Math.floor(Number(r[iPt]) || 0))
                if (ex) {
                  Object.assign(ex, patch)
                  upd++
                } else {
                  d.customers.push({ id: uid('cu_'), points: 0, visits: 0, spent: 0, createdAt: Date.now(), ...patch })
                  add++
                }
              }
              return d
            })
            toast(`Customers: ${add} added, ${upd} updated`)
          }}
        />
        <button className="btn" onClick={() => custFile.current.click()}>
          <Upload size={16} />
          Import
        </button>
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              'customers.csv',
              toCsv([
                ['Name', 'Phone', 'Email', 'Points', 'Visits', 'Total spent', 'Note'],
                ...db.customers.map((c) => [c.name, c.phone, c.email, c.points, c.visits, c.spent, c.note]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Customer</th>
              <th className="hide-sm">Contacts</th>
              <th className="num">Visits</th>
              <th className="num hide-sm">Last visit</th>
              <th className="num">Total spent</th>
              <th className="num">Points</th>
            </tr>
          </thead>
          <tbody>
            {shownCustomers.map((c) => (
              <tr key={c.id} className="click" {...rowButton(() => setEdit(c))}>
                <td>{c.name}</td>
                <td className="hide-sm muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</td>
                <td className="num">{c.visits}</td>
                <td className="num hide-sm">{c.lastVisit ? fmtDT(c.lastVisit) : '—'}</td>
                <td className="num">{m(c.spent)}</td>
                <td className="num">{c.points}</td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  {db.customers.length
                    ? 'No customers match. Clear the search.'
                    : 'No customers yet. Press ADD CUSTOMER to add one.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {moreCustomers}
      </div>
      {edit && (
        <Modal
          guard
          title={edit.id ? edit.name : 'New customer'}
          onEnter={() => document.querySelector('.modal-foot .btn.primary:not(:disabled)')?.click()}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (await askConfirm('Delete customer?')) {
                      setDb((d) => {
                        d.customers = d.customers.filter((c) => c.id !== edit.id)
                        return d
                      })
                      setEdit(null)
                    }
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
              <div style={{ flex: 1 }} />
              {custWhy && <span className="why">{custWhy}</span>}
              <button className="btn primary" disabled={!!custWhy} onClick={saveCustomer}>
                SAVE
              </button>
            </>
          }
        >
          <Field label="Name">
            <input
              autoFocus
              className="input"
              maxLength={NAME_MAX}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </Field>
          <div className="grid2">
            <Field label="Phone">
              <input
                className="input"
                type="tel"
                value={edit.phone || ''}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
              />
              {!phoneOk(edit.phone) && (
                <span className="small" style={{ color: 'var(--danger)' }}>
                  {phoneMsg(edit.phone)}
                </span>
              )}
            </Field>
            <Field label="Email">
              <input
                className="input"
                type="email"
                value={edit.email || ''}
                onChange={(e) => setEdit({ ...edit, email: e.target.value })}
              />
              {!emailOk(edit.email) && (
                <span className="small" style={{ color: 'var(--danger)' }}>
                  Not a valid email, e.g. name@gmail.com
                </span>
              )}
            </Field>
          </div>
          <Field label="Member card / code (optional — scan it at the POS to add the customer)" error={cErr.code}>
            <input
              className="input"
              value={edit.code || ''}
              onChange={(e) => setEdit({ ...edit, code: e.target.value.trim() })}
              placeholder="Scan the card barcode"
            />
          </Field>
          <div className="grid2">
            <Field
              label="Points balance"
              error={cErr.points}
              hint={edit.id ? 'Changing it asks for a reason and is logged' : ''}
            >
              <input
                className="input"
                type="number"
                min="0"
                step="1"
                aria-label="Points balance"
                value={edit.points}
                onChange={(e) => setEdit({ ...edit, points: e.target.value })}
              />
            </Field>
            <Field label={`Credit limit (hutang), ${db.settings.currency}`} error={cErr.limit}>
              <input
                className="input"
                type="number"
                min="0"
                step="1"
                aria-label="Credit limit"
                value={edit.creditLimit ?? 0}
                onChange={(e) => setEdit({ ...edit, creditLimit: e.target.value })}
              />
            </Field>
          </div>
          {levelsOf(db).length > 0 && (
            <Field label="Price level">
              <select
                className="input"
                value={edit.priceLevelId || ''}
                onChange={(e) => setEdit({ ...edit, priceLevelId: e.target.value || null })}
              >
                <option value="">Normal prices</option>
                {levelsOf(db).map((lv) => (
                  <option key={lv.id} value={lv.id}>
                    {lv.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Note">
            <textarea
              className="input"
              rows={2}
              value={edit.note}
              onChange={(e) => setEdit({ ...edit, note: e.target.value })}
            />
          </Field>
          {edit.id && (
            <>
              <h4>Recent purchases</h4>
              {db.receipts
                .filter((r) => r.customerId === edit.id)
                .slice(-8)
                .reverse()
                .map((r) => (
                  <div
                    key={r.id}
                    className="row small"
                    style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}
                  >
                    <span className="grow">
                      #{r.no} · {fmtDT(r.date)}
                    </span>
                    <b>{m(r.type === 'ticket_payment' ? r.paid : r.total)}</b>
                  </div>
                ))}
            </>
          )}
        </Modal>
      )}
    </>
  )
}
