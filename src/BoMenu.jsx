// The Back Office menu: a few main choices, each with its pages under small headings, and a box that finds any page.
// On a wide screen the pages stand beside the main choices; on a phone they take their place, with a way back.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, Search } from 'lucide-react'
import { versionText } from './core/channel'
import { finder, searchable, rank } from './core/search'

const pagesOf = (g) => g.heads.flatMap(([, l]) => l)

export function BoMenu({ groups, cur, open, counts, onPick }) {
  const [look, setLook] = useState(null) // the main choice being looked into; null: the one holding the open page
  const [q, setQ] = useState('')
  const back = useRef(null)
  const mains = useRef(null)
  // another page opened, or the menu was opened or closed: start again from where the person is
  const [seen, setSeen] = useState([cur, open])
  if (seen[0] !== cur || seen[1] !== open) {
    setSeen([cur, open])
    setLook(null)
    setQ('')
  }
  const here = groups.find((g) => pagesOf(g).some((x) => x[0] === cur))
  // Home is one page, so the pages beside it are those of the next choice
  const many = groups.filter((g) => pagesOf(g).length > 1)
  const shown = groups.find((g) => g.name === look) || (many.includes(here) ? here : many[0]) || here
  // the keyboard follows into the pages and back, where one takes the place of the other (phone)
  const from = useRef(null)
  useEffect(() => {
    if (look) {
      if (back.current?.offsetParent) back.current.focus({ preventScroll: true })
    } else if (from.current) {
      mains.current?.querySelector(`[data-group="${from.current}"]`)?.focus({ preventScroll: true })
      from.current = null
    }
  }, [look])

  const has = finder(q)
  const hits = !q.trim()
    ? null
    : groups
        .flatMap((g) => g.heads.flatMap(([h, l]) => l.map((p) => ({ p, g, h }))))
        .filter(({ p, g, h }) => has(p[1], p[5], h, g.name, g.words))
        .map((x) => ({ ...x, r: rank(searchable(x.p[1]), q) }))
        .sort((a, b) => a.r - b.r)
  const pick = (k) => {
    setQ('')
    setLook(null)
    onPick(k)
  }
  const count = (n) => n > 0 && <span className="nav-count">{n}</span>
  const page = ([k, label, Icon], where) => (
    <button key={k} data-page={k} aria-current={cur === k ? 'page' : undefined} onClick={() => pick(k)}>
      <Icon size={18} />
      <span className="grow">
        {label}
        {where && <span className="nav-where">{where}</span>}
      </span>
      {count(counts[k])}
    </button>
  )
  return (
    <nav
      className={'bo-nav' + (open ? ' open' : '') + (look ? ' in' : '') + (hits ? ' finding' : '')}
      aria-label="Pages"
    >
      <div className="nav-find">
        <Search size={16} aria-hidden="true" />
        <input
          className="input"
          type="search"
          aria-label="Find a page"
          placeholder="Find a page"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hits?.length) pick(hits[0].p[0])
            else if (e.key === 'Escape' && q) {
              e.stopPropagation()
              setQ('')
            }
          }}
        />
      </div>
      <div className="nav-main" ref={mains}>
        {groups.map((g) => {
          const l = pagesOf(g)
          const one = l.length === 1
          return (
            <button
              key={g.name}
              data-group={g.name}
              data-page={one ? l[0][0] : undefined}
              className={'grp-btn' + (g === here ? ' on' : '')}
              aria-current={one && g === here ? 'page' : undefined}
              aria-expanded={one ? undefined : g === shown}
              onClick={() => {
                if (one) return pick(l[0][0])
                setQ('')
                from.current = g.name
                setLook(g.name)
              }}
            >
              <g.Icon size={20} />
              <span className="nav-name">{g.name}</span>
              {count(l.reduce((n, x) => n + (counts[x[0]] || 0), 0))}
              {!one && <ChevronRight className="nav-more" size={18} />}
            </button>
          )
        })}
      </div>
      <div className="nav-pages">
        {hits ? (
          hits.length ? (
            hits.map(({ p, g }) => page(p, g.name === p[1] ? '' : g.name))
          ) : (
            <p className="muted small nav-none" role="status">
              No page with that name
            </p>
          )
        ) : (
          shown && (
            <>
              <button ref={back} className="nav-back" onClick={() => setLook(null)}>
                <ArrowLeft size={18} />
                {shown.name}
                <span className="sr-only">, back to the main menu</span>
              </button>
              <h2 className="nav-title">{shown.name}</h2>
              {shown.heads.map(([h, l]) => (
                <div key={h} role="group" aria-label={h || shown.name}>
                  {h && <div className="grp">{h}</div>}
                  {l.map((p) => page(p))}
                </div>
              ))}
            </>
          )
        )}
        <div className="muted small nav-build">Build: {versionText()}</div>
      </div>
    </nav>
  )
}
