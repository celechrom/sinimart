// AI assistant → Ask AI: questions about sales, stock and expenses, in English or Malay.
import { useState, useRef } from 'react'
import { readJson, writeJson } from '../core/device'
import { aiCall, aiReady } from './ai'
import { AlertTriangle, Copy, Send, Trash2 } from 'lucide-react'
import { toast } from '../core/ui'

// Ask AI
const ASKQ = 'sinimart-ask'

const EXAMPLES = [
  'How much did each shop sell yesterday?',
  'Which items will run out this week?',
  'Compare this month with last month',
  'Who gave the most discounts and refunds this week?',
  'Berapa jualan Milo bulan ini?',
  'What were my biggest expenses last month?',
]

export function AskAi({ cloud }) {
  const [msgs, setMsgs] = useState(() => readJson(ASKQ, []))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef()
  const keep = (list) => {
    setMsgs(list)
    writeJson(ASKQ, list.slice(-30))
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
      const r = await aiCall(cloud, 'ask', { question, history: before.slice(-8) })
      keep([...list, { role: 'assistant', text: r.text }])
    } catch (e) {
      keep([...list, { role: 'assistant', text: e.message, err: true }])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ask" style={{ maxWidth: 820 }}>
      {!aiReady(cloud) && (
        <div className="rv-warn">
          <AlertTriangle size={16} />
          Sign this device in to the cloud first (Settings → Cloud sync).
        </div>
      )}
      <div className="ask-list">
        {!msgs.length && (
          <div className="card card-pad">
            <b>Ask anything about your shops</b>
            <div className="muted small" style={{ margin: '4px 0 10px' }}>
              The AI looks up the real numbers (all shops, full history in the cloud) before answering.
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {EXAMPLES.map((x) => (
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
            {x.role === 'assistant' && !x.err && (
              <button
                className="iconbtn"
                aria-label="Copy"
                onClick={() => {
                  navigator.clipboard?.writeText(x.text)
                  toast('Copied')
                }}
              >
                <Copy size={14} />
              </button>
            )}
          </div>
        ))}
        {busy && (
          <div className="ask-msg assistant">
            <div className="ai-text muted">Looking it up…</div>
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
          placeholder="Ask about sales, stock, staff, expenses…"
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
