// AI assistant → Item check-up: the same item twice, items with no category, prices below cost, items bought together.
import { AiText } from './aiParts'
import { r2, money } from '../core/format'
import { useState, useMemo } from 'react'
import { askConfirm, toast } from '../core/ui'
import { roundPrice } from '../items/priceHistory'
import { aiCall, aiReady, DAY } from './ai'
import { Sparkles, TrendingUp, ShoppingBasket } from 'lucide-react'
import { stockOf } from '../stock/levels'
import { mergeItems, leftovers, mergeTarget, finishMerges } from '../items/mergeRules'
import { searchItems } from '../items/catalog'

// Item check-up
const isSellable = (i) => !i.hasVariants

function chunk(list, n) {
  const out = []
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n))
  return out
}

export function soldTogether(db, days = 60) {
  const since = Date.now() - days * DAY
  const one = {},
    two = {}
  let n = 0
  for (const r of db.receipts) {
    if (r.type !== 'sale' || r.date < since) continue
    const ids = [...new Set(r.lines.filter((l) => l.qty > 0 && l.itemId).map((l) => l.itemId))]
    if (ids.length < 1 || ids.length > 25) continue
    n++
    for (const a of ids) one[a] = (one[a] || 0) + 1
    ids.sort()
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] + '|' + ids[j]
        two[k] = (two[k] || 0) + 1
      }
  }
  const name = (id) => db.items.find((i) => i.id === id)?.name
  return Object.entries(two)
    .filter(([, c]) => c >= 3)
    .map(([k, c]) => {
      const [a, b] = k.split('|')
      return { a, b, an: name(a), bn: name(b), count: c, lift: r2((c * n) / (one[a] * one[b])) }
    })
    .filter((x) => x.an && x.bn && x.lift >= 1.5)
    .sort((x, y) => y.count * Math.log(y.lift + 1) - x.count * Math.log(x.lift + 1))
    .slice(0, 30)
}

// Items a merge before 21 Dec 2026 left hidden as "NAME (merged)" (they had been sold): the item each went into is
// chosen (found from its old barcode when it can be), then the merge is finished
function EarlierMerges({ db, setDb }) {
  const list = leftovers(db)
  const [into, setInto] = useState({}) // leftover id → id of the item chosen
  const [open, setOpen] = useState(null),
    [q, setQ] = useState('')
  if (!list.length) return null
  const target = (i) => (into[i.id] ? db.items.find((x) => x.id === into[i.id]) : mergeTarget(db, i))
  const ready = list.filter((i) => target(i))
  const shown = db.items.filter((i) => i.available !== false && !i.hasVariants && !/\(merged\)\s*$/i.test(i.name || ''))
  const finish = async () => {
    const n = ready.length
    if (
      !(await askConfirm(
        `Finish ${n} merge${n === 1 ? '' : 's'}? Their sales, stock and history move to the items chosen, and the (merged) items are removed.`,
      ))
    )
      return
    const pairs = ready.map((i) => [i.id, target(i).id])
    setDb((d) => {
      finishMerges(d, pairs)
      return d
    })
    toast(`${n} merge${n === 1 ? '' : 's'} finished`)
  }
  return (
    <div className="card card-pad" style={{ marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>Earlier merges to finish</h3>
      <div className="small muted" style={{ marginBottom: 8 }}>
        These items were merged before but kept hidden, because they had been sold. Choose the item each one went into,
        then finish: its sales, stock and history move there, and it is removed.
      </div>
      <div className="tbl-wrap">
        <table className="tbl">
          <tbody>
            {list.map((i) => (
              <tr key={i.id}>
                <td data-notr>{i.name}</td>
                <td>
                  {open === i.id ? (
                    <div>
                      <input
                        className="input"
                        autoFocus
                        aria-label="Find the item it went into"
                        placeholder="Name, SKU, barcode"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                      />
                      {searchItems(shown, q, 6).map((x) => (
                        <button
                          key={x.id}
                          className="btn small"
                          style={{ display: 'block', marginTop: 4 }}
                          onClick={() => {
                            setInto({ ...into, [i.id]: x.id })
                            setOpen(null)
                            setQ('')
                          }}
                        >
                          <span data-notr>{x.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button className="linkbtn" onClick={() => setOpen(i.id)}>
                      {target(i) ? <span data-notr>{target(i).name}</span> : 'Choose the item it went into'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn primary" style={{ marginTop: 10 }} disabled={!ready.length} onClick={finish}>
        Finish {ready.length} of {list.length}
      </button>
    </div>
  )
}

function DupeGroup({ g, db, setDb, done }) {
  const items = g.ids.map((id) => db.items.find((i) => i.id === id)).filter(Boolean)
  const best = [...items].sort((a, b) => stockOf(b) - stockOf(a) || (b.barcode ? 1 : 0) - (a.barcode ? 1 : 0))[0]
  const [keepId, setKeepId] = useState(best?.id),
    [name, setName] = useState(best?.name || '')
  if (items.length < 2) return null
  const keep = items.find((i) => i.id === keepId) || best
  const merge = async () => {
    const others = items.filter((i) => i.id !== keep.id)
    if (
      !(await askConfirm(
        `Keep "${name || keep.name}" and merge ${others.map((o) => `"${o.name}"`).join(', ')} into it? Stock and barcodes are added to the kept item.`,
      ))
    )
      return
    setDb((d) => {
      mergeItems(
        d,
        keep.id,
        others.map((o) => o.id),
        name.trim() && name.trim() !== keep.name ? name.trim() : '',
      )
      return d
    })
    toast('Merged')
    done()
  }
  return (
    <div className="dupe-group">
      {items.map((it) => (
        <label key={it.id} className="row small" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
          <input
            type="radio"
            name={g.ids.join('|')}
            checked={it.id === keep.id}
            onChange={() => {
              setKeepId(it.id)
              setName(it.name)
            }}
            aria-label={'Keep ' + it.name}
          />
          <b className="grow">{it.name}</b>
          <span>{money(it.price, db.settings)}</span>
          <span className="muted">stock {stockOf(it)}</span>
          <span className="muted hide-sm">{it.barcode}</span>
        </label>
      ))}
      {g.reason && <div className="small muted">{g.reason}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="input grow"
          style={{ minWidth: 180 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name to keep"
        />
        <button className="btn primary" onClick={merge}>
          Merge into the kept item
        </button>
        <button className="btn ghost" onClick={done}>
          Not the same
        </button>
      </div>
    </div>
  )
}

export function ItemCheckup({ db, setDb, cloud, go }) {
  const s = db.settings,
    m = (n) => money(n, s)
  const [tab, setTab] = useState('dupes')
  const [prog, setProg] = useState(null)
  const [dupes, setDupes] = useState(null)
  const [cats, setCats] = useState(null)
  const [pick, setPick] = useState({})
  const [ideas, setIdeas] = useState(null)
  const items = db.items.filter(isSellable)
  const byId = useMemo(() => Object.fromEntries(db.items.map((i) => [i.id, i])), [db.items])
  const catName = (id) => db.categories.find((c) => c.id === id)?.name || '—'
  const noCat = items.filter((i) => !i.categoryId || !db.categories.some((c) => c.id === i.categoryId))
  const below = items.filter((i) => Number(i.price) > 0 && Number(i.cost) > Number(i.price))
  const together = useMemo(() => (tab === 'together' ? soldTogether(db) : []), [tab, db.receipts]) // eslint-disable-line
  const target = Number(s.targetMargin) || 20
  const fairPrice = (i) => roundPrice(Number(i.cost) / (1 - target / 100), s.priceRounding || '0.10')

  const findDupes = async () => {
    const groups = {}
    for (const i of items) (groups[i.categoryId || '-'] ||= []).push(i)
    const jobs = Object.values(groups)
      .flatMap((g) =>
        chunk(
          g.sort((a, b) => a.name.localeCompare(b.name)),
          300,
        ),
      )
      .filter((g) => g.length > 1)
    const found = []
    try {
      for (let k = 0; k < jobs.length; k++) {
        setProg({ done: k, of: jobs.length })
        const r = await aiCall(cloud, 'cleanup', {
          kind: 'dupes',
          items: jobs[k].map((i) => ({ id: i.id, name: i.name, price: i.price })),
        })
        for (const g of r.groups || []) {
          const ids = (g.ids || []).filter((id) => byId[id])
          if (ids.length > 1) found.push({ ids, reason: g.reason })
        }
        setDupes([...found])
      }
      setDupes([...found])
      toast(`${found.length} possible duplicates found`)
    } catch (e) {
      toast(e.message)
    } finally {
      setProg(null)
    }
  }
  const sortCats = async () => {
    const names = db.categories.map((c) => c.name)
    if (!names.length) return toast('Add some categories first (Items → Categories)')
    const out = []
    try {
      const jobs = chunk(noCat, 300)
      for (let k = 0; k < jobs.length; k++) {
        setProg({ done: k, of: jobs.length })
        const r = await aiCall(cloud, 'cleanup', {
          kind: 'categories',
          categories: names,
          items: jobs[k].map((i) => ({ id: i.id, name: i.name })),
        })
        for (const x of r.items || []) {
          const c = db.categories.find((y) => y.name === x.category)
          if (c && byId[x.id]) out.push({ id: x.id, categoryId: c.id })
        }
        setCats([...out])
      }
      setPick(Object.fromEntries(out.map((x) => [x.id, true])))
    } catch (e) {
      toast(e.message)
    } finally {
      setProg(null)
    }
  }
  const applyCats = () => {
    const chosen = (cats || []).filter((x) => pick[x.id])
    setDb((d) => {
      for (const x of chosen) {
        const it = d.items.find((i) => i.id === x.id)
        if (it) it.categoryId = x.categoryId
      }
      return d
    })
    setCats((cats || []).filter((x) => !pick[x.id]))
    setPick({})
    toast(`${chosen.length} item${chosen.length === 1 ? '' : 's'} sorted`)
  }
  const bundleIdeas = async () => {
    setIdeas('…')
    try {
      const r = await aiCall(cloud, 'explain', {
        title:
          'Items often bought together in the same receipt (last 60 days; count = receipts, lift = how much more often than chance). Suggest bundle deals and where to place items on shelves.',
        data: together.slice(0, 20).map((x) => ({ a: x.an, b: x.bn, count: x.count, lift: x.lift })),
        lang: s.ai?.lang,
      })
      setIdeas(r.text)
    } catch (e) {
      setIdeas(null)
      toast(e.message)
    }
  }
  const TABS = [
    ['dupes', 'Same item twice'],
    ['cats', `No category (${noCat.length})`],
    ['below', `Below cost (${below.length})`],
    ['cost', `Cost went up (${(db.priceAlerts || []).length})`],
    ['together', 'Bought together'],
  ]
  return (
    <div style={{ maxWidth: 980 }}>
      <div className="toolbar">
        <div className="seg" style={{ flexWrap: 'wrap' }}>
          {TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {prog && (
        <div className="card card-pad">
          <div className="small">
            Checking… {prog.done} of {prog.of}
          </div>
          <div className="progress">
            <div style={{ width: `${Math.round((prog.done / prog.of) * 100)}%` }} />
          </div>
        </div>
      )}

      {tab === 'dupes' && <EarlierMerges db={db} setDb={setDb} />}
      {tab === 'dupes' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              The AI reads every item name, category by category, and lists ones that look like the same product typed
              twice. You can merge them right here.
            </div>
            <button className="btn primary" disabled={!!prog || !aiReady(cloud)} onClick={findDupes}>
              <Sparkles size={16} />
              Check {items.length} item{items.length === 1 ? '' : 's'}
            </button>
          </div>
          {dupes && !dupes.length && !prog && <div className="empty">No duplicates found</div>}
          {dupes?.map((g) => (
            <DupeGroup
              key={g.ids.join('|')}
              g={g}
              db={db}
              setDb={setDb}
              done={() => setDupes((l) => l.filter((x) => x !== g))}
            />
          ))}
          {dupes?.length > 0 && (
            <div className="small muted" style={{ marginTop: 8 }}>
              Choose the one to keep, then press Merge: the others' barcodes, stock and expiry dates move into it and
              the extra items are removed (or hidden if they already have sales).
            </div>
          )}
        </div>
      )}

      {tab === 'cats' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              {noCat.length} item{noCat.length === 1 ? '' : 's'} have no category. The AI suggests one from your
              existing categories; you choose which to apply.
            </div>
            <button className="btn primary" disabled={!!prog || !noCat.length || !aiReady(cloud)} onClick={sortCats}>
              <Sparkles size={16} />
              Suggest categories
            </button>
          </div>
          {cats?.length > 0 && (
            <>
              <table className="tbl">
                <tbody>
                  {cats.map((x) => (
                    <tr key={x.id}>
                      <td style={{ width: 36 }}>
                        <label className="tick">
                          <input
                            type="checkbox"
                            checked={!!pick[x.id]}
                            onChange={(e) => setPick({ ...pick, [x.id]: e.target.checked })}
                            aria-label="Apply"
                          />
                        </label>
                      </td>
                      <td>{byId[x.id]?.name}</td>
                      <td>
                        <select
                          className="input"
                          value={x.categoryId}
                          onChange={(e) =>
                            setCats(cats.map((y) => (y.id === x.id ? { ...y, categoryId: e.target.value } : y)))
                          }
                        >
                          {db.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="btn primary" onClick={applyCats}>
                Apply {Object.values(pick).filter(Boolean).length} selected
              </button>
            </>
          )}
        </div>
      )}

      {tab === 'below' && (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="hide-sm">Category</th>
                <th className="num">Cost</th>
                <th className="num">Price</th>
                <th className="num">Suggested ({target}% margin)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {below.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td className="hide-sm">{catName(i.categoryId)}</td>
                  <td className="num">{m(i.cost)}</td>
                  <td className="num" style={{ color: 'var(--danger)' }}>
                    {m(i.price)}
                  </td>
                  <td className="num">{m(fairPrice(i))}</td>
                  <td className="right">
                    <button
                      className="btn sm"
                      onClick={() => {
                        setDb((d) => {
                          const it = d.items.find((x) => x.id === i.id)
                          it.price = fairPrice(i)
                          d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== i.id)
                          d.tagQueue.push({ id: i.id, at: Date.now() })
                          return d
                        })
                        toast('Price updated — new shelf tag queued')
                      }}
                    >
                      Use
                    </button>
                  </td>
                </tr>
              ))}
              {!below.length && (
                <tr>
                  <td colSpan={6} className="empty">
                    No item sells below its cost
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="small muted" style={{ padding: 10 }}>
            Often the cost is wrong (e.g. a carton cost on a single item) rather than the price — open the item to
            check.
          </div>
        </div>
      )}

      {tab === 'cost' && (
        <div className="card card-pad">
          <TrendingUp size={18} /> <b>{(db.priceAlerts || []).length} items</b> got a higher cost on a recent supplier
          invoice. New selling prices that keep your margin are ready in{' '}
          <button className="linkbtn" onClick={() => go('pricing')}>
            Items → Bulk pricing
          </button>
          .
        </div>
      )}

      {tab === 'together' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              <ShoppingBasket size={14} /> Pairs that land in the same receipt more often than chance (last 60 days on
              this device). Ideas for bundle deals and shelf placement.
            </div>
            <button
              className="btn"
              disabled={!together.length || !aiReady(cloud) || ideas === '…'}
              onClick={bundleIdeas}
            >
              <Sparkles size={16} />
              {ideas === '…' ? 'Thinking…' : 'Ideas from AI'}
            </button>
          </div>
          {ideas && ideas !== '…' && (
            <div className="card card-pad">
              <AiText text={ideas} />
            </div>
          )}
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Bought with</th>
                <th className="num">Receipts</th>
                <th className="num">× chance</th>
              </tr>
            </thead>
            <tbody>
              {together.map((x) => (
                <tr key={x.a + x.b}>
                  <td>{x.an}</td>
                  <td>{x.bn}</td>
                  <td className="num">{x.count}</td>
                  <td className="num">{x.lift}</td>
                </tr>
              ))}
              {!together.length && (
                <tr>
                  <td colSpan={4} className="empty">
                    Not enough sales yet on this device
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
