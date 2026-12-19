// The help box: staff ask how to do something on the till or in Back Office.
import { useState, useRef } from 'react'
import { readJson, writeJson } from '../core/device'
import { aiCall, aiReady } from './ai'
import { AlertTriangle, Send, Trash2 } from 'lucide-react'
import { roleOf } from '../core/perms'

// Help box (cashiers and managers)
const HELPQ = 'sinimart-help'

const HELP_EXAMPLES = [
  'How do I do a refund?',
  'Macam mana nak tutup shift?',
  'How do I receive stock from an invoice?',
  '怎么用二维码收款?',
  'The cash is short — what do I do?',
]

export function HelpBox({ db, user, cloud }) {
  const [msgs, setMsgs] = useState(() => readJson(HELPQ, []))
  const [q, setQ] = useState(''),
    [busy, setBusy] = useState(false)
  const end = useRef()
  const keep = (list) => {
    setMsgs(list)
    writeJson(HELPQ, list.slice(-20))
    setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }
  const send = async (text) => {
    const question = (text ?? q).trim()
    if (!question || busy) return
    const before = msgs,
      list = [...msgs, { role: 'user', text: question }]
    keep(list)
    setQ('')
    setBusy(true)
    try {
      const r = await aiCall(cloud, 'help', { question, history: before.slice(-6), role: roleOf(db, user)?.name })
      keep([...list, { role: 'assistant', text: r.text }])
    } catch (e) {
      keep([...list, { role: 'assistant', text: e.message, err: true }])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ask" style={{ maxWidth: 720 }}>
      {!aiReady(cloud) && (
        <div className="rv-warn">
          <AlertTriangle size={16} />
          Help needs internet and this device signed in to the cloud.
        </div>
      )}
      <div className="ask-list">
        {!msgs.length && (
          <div className="card card-pad">
            <b>Ask for help</b>
            <div className="muted small" style={{ margin: '4px 0 10px' }}>
              Ask how to do anything in the till or Back Office, in English, Bahasa Melayu or Chinese. For approvals and
              limits, a manager decides.
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {HELP_EXAMPLES.map((x) => (
                <button key={x} className="chip" onClick={() => send(x)}>
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((x, i) => (
          <div key={i} className={'ask-msg ' + x.role}>
            <div className="ai-text">{x.text}</div>
          </div>
        ))}
        {busy && (
          <div className="ask-msg assistant">
            <div className="ai-text muted">Thinking…</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="ask-bar"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          className="input grow"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="How do I…?"
          aria-label="Question"
        />
        <button className="btn primary" disabled={busy || !q.trim()} aria-label="Send">
          <Send size={18} />
        </button>
        {msgs.length > 0 && (
          <button type="button" className="btn ghost" onClick={() => keep([])} aria-label="Clear chat">
            <Trash2 size={16} />
          </button>
        )}
      </form>
    </div>
  )
}
