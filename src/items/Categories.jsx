// Back Office → Categories.
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { TILE_COLORS, uid } from '../core/format'
import { nameCase } from '../core/model'
import { Toolbar, Modal, askConfirm, Field, ColorPick, SwitchRow, rowButton } from '../core/ui'
import { sameName, NAME_MAX } from '../core/valid'

export function Categories({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  const catWhy = !edit
    ? ''
    : !edit.name.trim()
      ? 'Type a name'
      : db.categories.some((c) => c.id !== edit.id && sameName(c.name, edit.name))
        ? 'There is already a category with this name'
        : ''
  return (
    <>
      <Toolbar>
        <button className="btn primary" onClick={() => setEdit({ id: null, name: '', color: TILE_COLORS[0] })}>
          <Plus size={16} />
          ADD CATEGORY
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Category</th>
              <th className="num">Items</th>
            </tr>
          </thead>
          <tbody>
            {db.categories.map((c) => (
              <tr key={c.id} className="click" {...rowButton(() => setEdit(c))}>
                <td>
                  <div className="row" style={{ gap: 10 }}>
                    <span className="dot" style={{ background: c.color, width: 18, height: 18 }} />
                    {c.name}
                  </div>
                </td>
                <td className="num">{db.items.filter((i) => i.categoryId === c.id).length}</td>
              </tr>
            ))}
            {!db.categories.length && (
              <tr>
                <td colSpan={2} className="muted">
                  No categories yet. Press ADD CATEGORY to make one.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <Modal
          title={edit.id ? 'Edit category' : 'Create category'}
          onEnter={() => !catWhy && document.querySelector('.modal-foot .btn.primary')?.click()}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    const n = db.items.filter((i) => i.categoryId === edit.id).length
                    if (
                      !(await askConfirm(
                        `Delete the category ${edit.name}?${n ? ` Its ${n} item${n === 1 ? '' : 's'} will have no category.` : ''}`,
                        { ok: 'Delete' },
                      ))
                    )
                      return
                    setDb((d) => {
                      d.categories = d.categories.filter((c) => c.id !== edit.id)
                      d.items.forEach((i) => {
                        if (i.categoryId === edit.id) i.categoryId = null
                      })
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
              {catWhy && <span className="why">{catWhy}</span>}
              <button
                className="btn primary"
                disabled={!!catWhy}
                onClick={() => {
                  const v = { ...edit, name: edit.name.trim() }
                  setDb((d) => {
                    if (v.id)
                      Object.assign(
                        d.categories.find((c) => c.id === v.id),
                        v,
                      )
                    else d.categories.push({ ...v, id: uid('c_') })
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
          <Field label="Name" error={edit.name && catWhy}>
            <input
              autoFocus
              className="input caps"
              maxLength={NAME_MAX}
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: nameCase(db, e.target.value) })}
            />
          </Field>
          <Field label="Colour">
            <ColorPick value={edit.color} onChange={(c) => setEdit({ ...edit, color: c })} />
          </Field>
          <SwitchRow
            label="Age check (18+) for every item in this category"
            hint="e.g. CIGARETTES — the cashier confirms the customer is 18 or older"
            checked={!!edit.ageCheck}
            onChange={(v) => setEdit({ ...edit, ageCheck: v })}
          />
        </Modal>
      )}
    </>
  )
}
