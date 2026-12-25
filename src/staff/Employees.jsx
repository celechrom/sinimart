// Back Office → Employees.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { uid, money, rightNow } from '../core/format'
import { hasPin, WEAK_PINS, pinInUse, hashPin } from '../core/pins'
import { toast, Toolbar, Modal, askConfirm, Field, rowButton } from '../core/ui'
import { sameName, NAME_MAX } from '../core/valid'
import { storeName } from '../core/shops'

export function Employees({ db, setDb, user }) {
  const [edit, setEdit] = useState(null)
  const [pinErr, setPinErr] = useState('')
  const [saving, setSaving] = useState(false)
  // PINs are stored scrambled: an existing PIN can't be shown, only replaced
  const open = (e) => {
    setPinErr('')
    setEdit(e)
  }
  const pinOk =
    edit &&
    (edit.newPin
      ? /^\d{4}$/.test(edit.newPin) && edit.newPin === edit.newPin2
      : !!edit.id && hasPin(db.employees.find((x) => x.id === edit.id)))
  // why SAVE is grey, said next to it
  const empWhy = !edit
    ? ''
    : !edit.name.trim()
      ? 'Type the name'
      : db.employees.some((x) => x.id !== edit.id && sameName(x.name, edit.name))
        ? 'Another employee has this name — add a surname or initial'
        : !edit.id && !edit.newPin
          ? 'Choose a 4-digit PIN'
          : edit.newPin && !/^\d{4}$/.test(edit.newPin)
            ? 'The PIN must be 4 digits'
            : edit.newPin && edit.newPin !== edit.newPin2
              ? 'Type the same PIN again in "PIN again"'
              : ''
  const save = async () => {
    if (saving) return
    const id = edit.id || uid('e_')
    if (empWhy) return
    const { newPin, newPin2: _p2, ...rest } = edit
    rest.name = rest.name.trim()
    let pinHash = null
    if (newPin) {
      if (WEAK_PINS.includes(newPin)) return setPinErr('Too easy to guess — choose another PIN')
      setSaving(true)
      try {
        if (await pinInUse(db.employees, newPin, edit.id)) {
          setSaving(false)
          return setPinErr('PIN already used')
        }
        pinHash = await hashPin(newPin, id)
      } catch (e) {
        setSaving(false)
        return setPinErr(e.message)
      }
      setSaving(false)
    }
    setDb((d) => {
      const x = edit.id ? d.employees.find((y) => y.id === edit.id) : null
      if (x) {
        Object.assign(x, rest)
        if (pinHash) {
          x.pinHash = pinHash
          delete x.pin
        }
      } else d.employees.push({ ...rest, id, pinHash })
      return d
    })
    setEdit(null)
    toast('Employee saved')
  }
  const roleName = (id) => db.roles.find((r) => r.id === id)?.name || '—'
  const shops = (e) =>
    !e.storeIds?.length ? 'All shops' : e.storeIds.map((id) => storeName(db, id).replace(/^sini mart /i, '')).join(', ')
  const owners = db.employees.filter((e) => e.roleId === 'r_owner').length
  return (
    <>
      <Toolbar>
        <button
          className="btn primary"
          onClick={() => open({ id: null, name: '', newPin: '', roleId: 'r_cashier', storeIds: [], phone: '' })}
        >
          <Plus size={16} />
          ADD EMPLOYEE
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th className="hide-sm">Shops</th>
              <th className="num">Sales (30 days)</th>
            </tr>
          </thead>
          <tbody>
            {db.employees.map((e) => {
              const since = rightNow() - 30 * 86400000
              const v = db.receipts
                .filter((r) => r.employeeId === e.id && r.date >= since)
                .reduce((a, r) => a + r.subtotal - r.discountTotal, 0)
              return (
                <tr
                  key={e.id}
                  className="click"
                  {...rowButton(() => {
                    const { pin: _p, pinHash: _h, ...rest } = e
                    open({ ...rest, newPin: '', storeIds: e.storeIds || [] })
                  })}
                >
                  <td>{e.name}</td>
                  <td>
                    <span className="badge">{roleName(e.roleId)}</span>
                  </td>
                  <td className="hide-sm muted">{shops(e)}</td>
                  <td className="num">{money(v, db.settings)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          guard
          title={edit.id ? 'Edit employee' : 'Add employee'}
          onEnter={() => !empWhy && pinOk && save()}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && edit.id !== user.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (
                      !(await askConfirm(
                        `Delete ${edit.name}? They can no longer log in. Their past sales stay in the reports.`,
                        { ok: 'Delete' },
                      ))
                    )
                      return
                    setDb((d) => {
                      d.employees = d.employees.filter((x) => x.id !== edit.id)
                      return d
                    })
                    setEdit(null)
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
              <div style={{ flex: 1 }} />
              {(empWhy || pinErr) && <span className="why">{pinErr || empWhy}</span>}
              <button className="btn primary" disabled={!!empWhy || !pinOk || saving} onClick={save}>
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
            <Field label={edit.id ? 'New 4-digit PIN' : '4-digit PIN'} error={pinErr}>
              <input
                className="input"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={4}
                placeholder={edit.id ? 'Leave empty to keep' : ''}
                value={edit.newPin}
                onChange={(e) => {
                  setPinErr('')
                  setEdit({ ...edit, newPin: e.target.value.replace(/\D/g, '') })
                }}
              />
            </Field>
            <Field
              label="PIN again"
              error={
                edit.newPin2 && edit.newPin && edit.newPin2.length >= edit.newPin.length && edit.newPin2 !== edit.newPin
                  ? "The two PINs don't match"
                  : ''
              }
            >
              <input
                className="input"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={4}
                disabled={!edit.newPin}
                value={edit.newPin2 || ''}
                onChange={(e) => setEdit({ ...edit, newPin2: e.target.value.replace(/\D/g, '') })}
              />
            </Field>
          </div>
          <Field label="Phone (optional)">
            <input
              className="input"
              type="tel"
              value={edit.phone || ''}
              onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
            />
          </Field>
          <Field label="Role">
            <select
              className="input"
              value={edit.roleId}
              disabled={edit.id === user.id || (edit.roleId === 'r_owner' && owners <= 1)}
              onChange={(e) => setEdit({ ...edit, roleId: e.target.value })}
            >
              {db.roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Works at">
            <label className="check">
              <input
                type="checkbox"
                checked={!edit.storeIds.length}
                onChange={(e) => setEdit({ ...edit, storeIds: e.target.checked ? [] : [db.stores[0].id] })}
              />
              All shops
            </label>
            {edit.storeIds.length > 0 &&
              db.stores.map((x) => (
                <label key={x.id} className="check" style={{ paddingLeft: 24 }}>
                  <input
                    type="checkbox"
                    checked={edit.storeIds.includes(x.id)}
                    onChange={(e) => {
                      const ids = e.target.checked ? [...edit.storeIds, x.id] : edit.storeIds.filter((y) => y !== x.id)
                      setEdit({ ...edit, storeIds: ids.length ? ids : [] })
                    }}
                  />
                  {x.name}
                </label>
              ))}
          </Field>
        </Modal>
      )}
    </>
  )
}
