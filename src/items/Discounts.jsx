import { MoneyInput } from '../core/MoneyInput'
// Back Office → Discounts.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { money, r2, uid } from '../core/format'
import { Toolbar, Modal, askConfirm, Field, SwitchRow, rowButton } from '../core/ui'
import { sameName, NAME_MAX, nameCase } from '../core/valid'
import { isVariableDisc } from '../sales/ticket'

export function Discounts({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  const s = db.settings
  // value left empty = the cashier types it at the POS each time the discount is given
  const blank = edit && (edit.value === '' || edit.value === null || edit.value === undefined)
  const discWhy = !edit
    ? ''
    : !edit.name.trim()
      ? 'Type a name'
      : db.discounts.some((x) => x.id !== edit.id && sameName(x.name, edit.name))
        ? 'There is already a discount with this name — staff could pick the wrong one'
        : blank
          ? ''
          : !(Number(edit.value) > 0)
            ? 'Enter a value above 0'
            : edit.type === 'percent' && Number(edit.value) > 100
              ? 'A percentage discount can be at most 100%'
              : ''
  const shown = (d) =>
    isVariableDisc(d) ? (
      <span className="muted">Typed at POS{d.type === 'percent' ? ' (%)' : ` (${s.currency})`}</span>
    ) : d.type === 'percent' ? (
      d.value + '%'
    ) : (
      money(d.value, s)
    )
  return (
    <>
      <Toolbar>
        <button className="btn primary" onClick={() => setEdit({ id: null, name: '', type: 'percent', value: '' })}>
          <Plus size={16} />
          ADD DISCOUNT
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Value</th>
            </tr>
          </thead>
          <tbody>
            {db.discounts.map((d) => (
              <tr key={d.id} className="click" {...rowButton(() => setEdit(d))}>
                <td>
                  {d.name}
                  {d.restricted && (
                    <span className="badge" style={{ marginLeft: 6 }}>
                      restricted
                    </span>
                  )}
                </td>
                <td className="num">{shown(d)}</td>
              </tr>
            ))}
            {!db.discounts.length && (
              <tr>
                <td colSpan={2} className="muted">
                  No discounts yet. Press ADD DISCOUNT to make one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          guard
          title={edit.id ? 'Edit discount' : 'Create discount'}
          onEnter={() => !discWhy && document.querySelector('.modal-foot .btn.primary')?.click()}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!(await askConfirm(`Delete the discount ${edit.name}?`, { ok: 'Delete' }))) return
                    setDb((d) => {
                      d.discounts = d.discounts.filter((x) => x.id !== edit.id)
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
              {discWhy && <span className="why">{discWhy}</span>}
              <button
                className="btn primary"
                disabled={!!discWhy}
                onClick={() => {
                  const v = { ...edit, name: edit.name.trim(), value: blank ? null : r2(Number(edit.value)) }
                  setDb((d) => {
                    if (v.id)
                      Object.assign(
                        d.discounts.find((x) => x.id === v.id),
                        v,
                      )
                    else d.discounts.push({ ...v, id: uid('d_') })
                    return d
                  })
                  setEdit(null)
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Name">
            <input
              autoFocus
              className="input caps"
              maxLength={NAME_MAX}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: nameCase(db, e.target.value) })}
            />
          </Field>
          <Field label="Type">
            <div className="seg" style={{ alignSelf: 'flex-start' }}>
              <button
                className={edit.type === 'percent' ? 'on' : ''}
                onClick={() => setEdit({ ...edit, type: 'percent' })}
              >
                %
              </button>
              <button
                className={edit.type === 'amount' ? 'on' : ''}
                onClick={() => setEdit({ ...edit, type: 'amount' })}
              >
                {s.currency}
              </button>
            </div>
          </Field>
          <Field
            label="Value"
            hint="Leave empty to let the cashier type the value at the POS each time the discount is given"
          >
            <MoneyInput
              off={edit.type === 'percent'}
              className="input"
              step="0.01"
              min="0.01"
              max={edit.type === 'percent' ? 100 : undefined}
              placeholder="Typed at POS"
              value={edit.value ?? ''}
              onChange={(e) => setEdit({ ...edit, value: e.target.value })}
            />
            {edit.type === 'percent' && Number(edit.value) > 100 && (
              <span className="small" style={{ color: 'var(--danger)' }}>
                A percentage discount can be at most 100%
              </span>
            )}
            {!blank && !(Number(edit.value) > 0) && (
              <span className="small" style={{ color: 'var(--danger)' }}>
                Enter a value above 0
              </span>
            )}
          </Field>
          <SwitchRow
            label="Restricted"
            hint="Only staff whose role allows manager-only discounts can apply it"
            checked={!!edit.restricted}
            onChange={(v) => setEdit({ ...edit, restricted: v })}
          />
        </Modal>
      )}
    </>
  )
}
