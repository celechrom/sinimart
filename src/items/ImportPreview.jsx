// Item import: the paste box, and the check screen shown before an import (what will be added and changed).
import { Modal, Field } from '../core/ui'
import { ALL, storeName } from '../core/shops'
import { previewItemImport, warningGroups, mapHeaders } from './itemImport'
import { PackSizes } from './PackSizes'
import { money, parseTable } from '../core/format'

// (part of Items)
export function ImportPreview({ preview, setPreview, s, later, runImport, storeId, db, packsOf, recheck }) {
  return (
    preview &&
    (() => {
      const res = preview.res
      const hasStock = res.stockRows > 0
      return (
        <Modal
          wide
          title="Check the import"
          onClose={() => setPreview(null)}
          footer={
            <>
              <div className="grow small muted">
                {res.problems.length
                  ? `${res.problems.length} row${res.problems.length > 1 ? 's are' : ' is'} skipped — fix them and import again later.`
                  : 'No problems found.'}
              </div>
              <button
                className="btn primary"
                disabled={!(res.added + res.updated)}
                onClick={() => {
                  const p = preview
                  setPreview(null)
                  later(`Importing ${res.added + res.updated} items…`, () => runImport(p))
                }}
              >
                IMPORT {res.added + res.updated} ITEM{res.added + res.updated === 1 ? '' : 'S'}
              </button>
            </>
          }
        >
          <div className="kpis-row">
            <b>{res.added}</b> new · <b>{res.updated}</b> updated · <b>{res.problems.length}</b> skipped · {res.rows}{' '}
            rows
            {res.merged ? (
              <>
                {' '}
                · <b>{res.merged}</b> with pack sizes
              </>
            ) : (
              ''
            )}
          </div>
          {hasStock && (
            <Field label="Stock in the file goes to">
              {storeId === ALL ? (
                <select
                  className="input"
                  value={preview.target}
                  onChange={(e) =>
                    setPreview({
                      ...preview,
                      target: e.target.value,
                      res: previewItemImport(
                        db,
                        preview.rows,
                        e.target.value,
                        packsOf(preview.groups, preview.answers),
                        { stockMode: preview.stockMode },
                      ),
                    })
                  }
                >
                  {db.stores.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              ) : (
                <b>{storeName(db, preview.target)}</b>
              )}
              <span className="small muted">Columns named "Stock: shop name" go to that shop.</span>
            </Field>
          )}
          {preview.groups.length > 0 && (
            <PackSizes
              db={db}
              preview={preview}
              onChange={(answers) => {
                setPreview((p) => ({ ...p, answers }))
                clearTimeout(recheck.current)
                recheck.current = setTimeout(
                  () =>
                    setPreview((p) =>
                      p
                        ? {
                            ...p,
                            res: previewItemImport(db, p.rows, p.target, packsOf(p.groups, p.answers), {
                              stockMode: p.stockMode,
                            }),
                          }
                        : p,
                    ),
                  700,
                )
              }}
            />
          )}
          {res.changes?.some((c) => c.stock.length) && (
            <Field label="Items you already have — stock in the file">
              <div className="seg" style={{ flexWrap: 'wrap' }}>
                {[
                  ['replace', 'Replace (file is a stock count)'],
                  ['add', 'Add (file is a delivery)'],
                  ['keep', "Don't change their stock"],
                ].map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    className={preview.stockMode === k ? 'on' : ''}
                    onClick={() =>
                      setPreview({
                        ...preview,
                        stockMode: k,
                        res: previewItemImport(
                          db,
                          preview.rows,
                          preview.target,
                          packsOf(preview.groups, preview.answers),
                          { stockMode: k },
                        ),
                      })
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {res.changes?.length > 0 && (
            <div className="pay-card">
              <b>
                {res.changes.length} existing item{res.changes.length === 1 ? '' : 's'} will change
              </b>
              <div className="tbl-wrap" style={{ maxHeight: 280, marginTop: 6 }}>
                <table className="tbl small">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th className="num">Price</th>
                      <th className="num">Stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {res.changes.slice(0, 300).map((c) => (
                      <tr key={c.id}>
                        <td className="clip-cell">
                          {c.name}
                          {c.oldName ? <div className="muted">was {c.oldName}</div> : null}
                        </td>
                        <td className="num">
                          {c.oldPrice !== c.newPrice ? (
                            <>
                              <s className="muted">{c.oldPrice == null ? 'open' : money(c.oldPrice, s)}</s> →{' '}
                              <b>{c.newPrice == null ? 'open' : money(c.newPrice, s)}</b>
                            </>
                          ) : (
                            <span className="muted">same</span>
                          )}
                        </td>
                        <td className="num">
                          {c.stock.length ? (
                            c.stock.map((x) => (
                              <div key={x.shop} style={{ color: x.new < x.old ? 'var(--danger)' : undefined }}>
                                {db.stores.length > 1 ? storeName(db, x.shop) + ': ' : ''}
                                {x.old} → <b>{x.new}</b>
                              </div>
                            ))
                          ) : (
                            <span className="muted">same</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {res.changes.length > 300 && <div className="small muted">…and {res.changes.length - 300} more</div>}
            </div>
          )}
          {res.problems.length > 0 && (
            <div className="pay-card">
              <b>Skipped rows</b>
              <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {res.problems.slice(0, 100).map((p, i) => (
                  <li key={i}>
                    Row {p.row}: {p.msg}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {res.warnings.length > 0 && (
            <div className="pay-card">
              <b>Imported with a change</b>
              <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {warningGroups(res.warnings).map((g) => (
                  <li key={g.kind}>
                    <b>{g.list.length}</b> item{g.list.length > 1 ? 's' : ''} with {g.text} — e.g.{' '}
                    {g.list
                      .slice(0, 3)
                      .map((w) => `${w.name} (${w.detail})`)
                      .join('; ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Modal>
      )
    })()
  )
}

// (part of Items)
export function PasteItems({ paste, setPaste, importRows }) {
  return (
    paste != null && (
      <Modal
        wide
        title="Paste items from Excel or Google Sheets"
        onClose={() => setPaste(null)}
        footer={
          <button
            className="btn primary"
            disabled={!paste.trim()}
            onClick={() => {
              importRows(parseTable(paste))
              setPaste(null)
            }}
          >
            CHECK & IMPORT
          </button>
        }
      >
        <div className="muted small" style={{ marginBottom: 8 }}>
          In Excel, select your item list <b>including the heading row</b> (e.g. Name, Barcode, Price, Cost, Category,
          Stock), copy, and paste here. Existing items are matched by barcode or SKU and updated. You see a check of
          every row before anything is saved.
        </div>
        <textarea
          className="input"
          rows={12}
          style={{ fontFamily: 'monospace', fontSize: 12 }}
          value={paste}
          onChange={(e) => setPaste(e.target.value)}
          placeholder={'Name\tBarcode\tPrice\tCost\tCategory\tStock\nMILO 1KG\t9556001000059\t21.90\t17.20\tDRINKS\t24'}
        />
        {paste.trim() &&
          (() => {
            const t = parseTable(paste)
            const map = mapHeaders(t[0] || [])
            return (
              <div className="small" style={{ marginTop: 8 }}>
                {t.length - 1} rows · columns found:{' '}
                {Object.keys(map).length ? (
                  Object.entries(map)
                    .map(([k]) => k)
                    .join(', ')
                ) : (
                  <span style={{ color: 'var(--danger)' }}>none — the first row must be the headings</span>
                )}
              </div>
            )
          })()}
      </Modal>
    )
  )
}
