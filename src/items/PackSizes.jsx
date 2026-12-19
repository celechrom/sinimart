// The pack-size question of the item import check.
import { sureSizes, packFactors } from './itemImport'

// Pack sizes of one product (Loyverse options like 1 PCS / 1 BUNGKUS / 1 PKT), asked once in the import check.
// The owner chooses the size the stock is counted in — any size — and what each other size holds,
// counted in any other size: e.g. stock in 1 PCS, 1 BUNGKUS = 6 × 1 PCS, 1 PKT = 12 × 1 BUNGKUS.
export function PackSizes({ preview, onChange }) {
  const { groups, answers: draft } = preview
  const setDraft = onChange
  const set = (h, v, patch) => setDraft({ ...draft, [h]: { ...draft[h], [v]: { ...(draft[h]?.[v] || {}), ...patch } } })
  const setBase = (g, base) => {
    const a = { ...draft[g.handle], base }
    const sure = sureSizes(g, base)
    for (const o of g.options)
      if (o.value !== base && !(Number(a[o.value]?.n) > 0) && sure[o.value]) a[o.value] = { n: sure[o.value], of: '' }
    setDraft({ ...draft, [g.handle]: a })
  }
  const done = groups.filter((g) => draft[g.handle]?.on !== false && packFactors(g, draft[g.handle])).length
  const toCheck = groups.filter(
    (g) => draft[g.handle]?.on !== false && /check|guess|teka|semak/i.test(g.note || ''),
  ).length
  return (
    <div className="pay-card packs">
      <div className="row">
        <b className="grow">
          Pack sizes — {groups.length} item{groups.length === 1 ? '' : 's'} sold in more than one size
        </b>
        <span className="small muted">
          {done} ready
          {toCheck ? (
            <>
              {' '}
              · <b style={{ color: 'var(--warn)' }}>{toCheck} to check</b>
            </>
          ) : null}
        </span>
      </div>
      <div className="small muted" style={{ margin: '4px 0 8px' }}>
        Each becomes ONE item: every size is sold from the same stock. Choose the size the stock is counted in, then
        what each other size holds. Items you leave unfinished are imported as separate items, each with its own stock.
      </div>
      {groups.map((g) => {
        const a = draft[g.handle] || {}
        const f = packFactors(g, a)
        const unitOf = (v) => g.options.find((o) => o.value === v)?.label || ''
        return (
          <div key={g.handle} className="pack-group">
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <label className="check grow" style={{ margin: 0 }}>
                <input
                  type="checkbox"
                  checked={a.on !== false}
                  onChange={(e) => setDraft({ ...draft, [g.handle]: { ...a, on: e.target.checked } })}
                />
                <b>{g.name}</b>
              </label>
              {a.on !== false && (
                <span className={'badge ' + (f ? 'green' : 'amber')}>
                  {f ? 'ready' : a.base ? 'fill in' : 'choose the stock unit'}
                </span>
              )}
            </div>
            {g.note && (
              <div className={'small pack-note' + (/check|guess|teka|semak/i.test(g.note) ? ' warn' : '')}>
                {g.note}
              </div>
            )}
            {a.on !== false && (
              <>
                <div className="row small pack-row">
                  <span>Stock counted in</span>
                  <select
                    className="input"
                    aria-label={'Stock unit of ' + g.name}
                    value={a.base || ''}
                    onChange={(e) => setBase(g, e.target.value)}
                  >
                    <option value="">— choose —</option>
                    {g.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                {a.base &&
                  g.options
                    .filter((o) => o.value !== a.base)
                    .map((o) => (
                      <div key={o.value} className="row small pack-row">
                        <span style={{ minWidth: 92 }}>
                          <b>{o.label}</b> <span className="muted">{o.price ? 'RM ' + o.price : ''}</span>
                        </span>
                        <span>=</span>
                        <input
                          className="input"
                          type="number"
                          min="0"
                          step="any"
                          inputMode="decimal"
                          aria-label={`${g.name} ${o.label} holds`}
                          value={a[o.value]?.n ?? ''}
                          onChange={(e) => set(g.handle, o.value, { n: e.target.value })}
                        />
                        <select
                          className="input"
                          aria-label="counted in"
                          value={a[o.value]?.of || ''}
                          onChange={(e) => set(g.handle, o.value, { of: e.target.value })}
                        >
                          <option value="">× {unitOf(a.base)}</option>
                          {g.options
                            .filter((p) => p.value !== o.value && p.value !== a.base)
                            .map((p) => (
                              <option key={p.value} value={p.value}>
                                × {p.label}
                              </option>
                            ))}
                        </select>
                        {f && (a[o.value]?.of || '') !== '' && (
                          <span className="muted">
                            = {f[o.value]} × {unitOf(a.base)}
                          </span>
                        )}
                      </div>
                    ))}
              </>
            )}
          </div>
        )
      })}
    </div>
  )
}
