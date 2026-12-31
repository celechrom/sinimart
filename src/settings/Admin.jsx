import { NAME_MAX } from '../core/valid'
import { useState } from 'react'
import { Plus, Trash2, Store, ShieldCheck } from 'lucide-react'
import { uid } from '../core/format'
import { Modal, Field, SwitchRow, toast, askConfirm, rowButton } from '../core/ui'
import { POS_PERMS, BO_PERMS } from '../core/perms'
import { holdsStock } from '../stock/levels'
import { availOf } from '../stock/onTickets'

// Roles & access
export function Roles({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  const count = (id) => db.employees.filter((e) => e.roleId === id).length
  // role names are unique, and 'Owner' belongs to the owner role only
  const roleWhy = !edit
    ? ''
    : !edit.name.trim()
      ? 'Type the role name'
      : /^owners?$/i.test(edit.name.trim())
        ? '"Owner" is kept for the owner role'
        : db.roles.some((r) => r.id !== edit.id && r.name.trim().toLowerCase() === edit.name.trim().toLowerCase())
          ? `There is already a role called ${edit.name.trim()}`
          : ''
  const access = (r) => [r.pos && 'POS', r.backOffice && 'Back Office'].filter(Boolean).join(' + ') || 'No access'
  return (
    <>
      <div className="toolbar">
        <button
          className="btn primary"
          onClick={() =>
            setEdit({
              id: null,
              name: '',
              pos: true,
              backOffice: false,
              posPerms: { acceptPayments: true },
              boPerms: {},
            })
          }
        >
          <Plus size={16} />
          ADD ROLE
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Role</th>
              <th>Access</th>
              <th className="num">Employees</th>
            </tr>
          </thead>
          <tbody>
            {db.roles.map((r) => (
              <tr
                key={r.id}
                className={r.fixed ? '' : 'click'}
                {...(r.fixed ? {} : rowButton(() => setEdit(structuredClone(r))))}
              >
                <td>
                  <ShieldCheck size={14} color="var(--brand)" /> {r.name}
                  {r.fixed && (
                    <span className="badge gray" style={{ marginLeft: 6 }}>
                      full access
                    </span>
                  )}
                </td>
                <td>{access(r)}</td>
                <td className="num">{count(r.id)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="muted small">The Owner role always has full access and can't be changed.</div>
      {edit && (
        <Modal
          wide
          guard
          title={edit.id ? 'Edit role' : 'Create role'}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (count(edit.id)) return toast('Move its employees to another role first')
                    if (!(await askConfirm(`Delete role ${edit.name}?`))) return
                    setDb((d) => {
                      d.roles = d.roles.filter((r) => r.id !== edit.id)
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
              {roleWhy && <span className="why">{roleWhy}</span>}
              <button
                className="btn primary"
                disabled={!!roleWhy}
                onClick={() => {
                  const v = { ...edit, name: edit.name.trim() }
                  setDb((d) => {
                    if (v.id)
                      Object.assign(
                        d.roles.find((r) => r.id === v.id),
                        v,
                      )
                    else d.roles.push({ ...v, id: uid('r_') })
                    return d
                  })
                  setEdit(null)
                  toast('Role saved')
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Role name" error={edit.name.trim() ? roleWhy : ''}>
            <input
              maxLength={NAME_MAX}
              autoFocus
              className="input"
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              placeholder="e.g. Supervisor, Stock keeper"
            />
          </Field>
          <div className="grid2" style={{ alignItems: 'start' }}>
            <div>
              <SwitchRow
                label="POS"
                hint="Signs in to the POS with their PIN"
                checked={edit.pos}
                onChange={(v) => setEdit({ ...edit, pos: v })}
              />
              {edit.pos &&
                POS_PERMS.map(([k, l]) => (
                  <label key={k} className="check">
                    <input
                      type="checkbox"
                      checked={!!edit.posPerms?.[k]}
                      onChange={(e) => setEdit({ ...edit, posPerms: { ...edit.posPerms, [k]: e.target.checked } })}
                    />
                    {l}
                  </label>
                ))}
            </div>
            <div>
              <SwitchRow
                label="Back Office"
                hint="Signs in to the Back Office with their PIN"
                checked={edit.backOffice}
                onChange={(v) => setEdit({ ...edit, backOffice: v })}
              />
              {edit.backOffice &&
                BO_PERMS.map(([k, l]) => (
                  <label key={k} className="check">
                    <input
                      type="checkbox"
                      checked={!!edit.boPerms?.[k]}
                      onChange={(e) => setEdit({ ...edit, boPerms: { ...edit.boPerms, [k]: e.target.checked } })}
                    />
                    {l}
                  </label>
                ))}
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}

// Shops
export function Shops({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  return (
    <>
      <div className="toolbar">
        <button
          className="btn primary"
          onClick={() => setEdit({ id: null, name: 'SINI MART ', address: '', phone: '', receiptHeader: '' })}
        >
          <Plus size={16} />
          ADD SHOP
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Shop</th>
              <th className="hide-sm">Address</th>
              <th className="num">Items in stock</th>
              <th className="num">Staff</th>
            </tr>
          </thead>
          <tbody>
            {db.stores.map((s) => (
              <tr key={s.id} className="click" {...rowButton(() => setEdit({ ...s }))}>
                <td>
                  <Store size={14} color="var(--brand)" /> <b style={{ fontWeight: 600 }}>{s.name}</b>
                </td>
                <td className="hide-sm muted">{s.address || '—'}</td>
                <td className="num">
                  {db.items.filter((i) => holdsStock(i) && availOf(db, i, s.id) > 0).length}
                  {(() => {
                    const n = db.items.filter((i) => holdsStock(i) && availOf(db, i, s.id) < 0).length
                    return n ? (
                      <div className="small" style={{ color: 'var(--danger)' }}>
                        {n} below zero
                      </div>
                    ) : null
                  })()}
                </td>
                <td className="num">
                  {db.employees.filter((e) => !e.storeIds?.length || e.storeIds.includes(s.id)).length}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          guard
          title={edit.id ? 'Edit shop' : 'Add shop'}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && db.stores.length > 1 && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (db.receipts.some((r) => r.storeId === edit.id))
                      return toast('This shop has sales history and can’t be deleted — rename it instead')
                    if (!(await askConfirm(`Delete ${edit.name}?`))) return
                    setDb((d) => {
                      d.stores = d.stores.filter((x) => x.id !== edit.id)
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
              <button
                className="btn primary"
                disabled={!edit.name.trim()}
                onClick={() => {
                  const v = { ...edit, name: edit.name.trim() }
                  setDb((d) => {
                    if (v.id)
                      Object.assign(
                        d.stores.find((x) => x.id === v.id),
                        v,
                      )
                    else d.stores.push({ ...v, id: uid('st_') })
                    return d
                  })
                  setEdit(null)
                  toast('Shop saved')
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Shop name">
            <input
              autoFocus
              className="input"
              maxLength={NAME_MAX}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </Field>
          <Field label="Address (printed on receipts)">
            <textarea
              className="input"
              rows={2}
              value={edit.address || ''}
              onChange={(e) => setEdit({ ...edit, address: e.target.value })}
            />
          </Field>
          <Field label="Phone">
            <input
              className="input"
              value={edit.phone || ''}
              onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
            />
          </Field>
        </Modal>
      )}
    </>
  )
}
