// AI assistant → Morning report: the daily message to the owner's phone, the loss watch and the weekly order list.
import { useState } from 'react'
import { myDayStart, ymd, aiCall, aiReady, DAY } from './ai'
import { AiText } from './aiParts'
import { toast, SwitchRow, Field } from '../core/ui'
import { Sunrise, Bell, Sparkles, Send } from 'lucide-react'

// Morning report
export function MorningReport({ db, setDb, cloud, go }) {
  const ai = db.settings.ai || {}
  const tg = db.settings.telegram,
    wa = db.settings.whatsapp
  const channels = [tg?.token && tg?.chatId && 'Telegram', wa?.phone && wa?.apikey && 'WhatsApp'].filter(Boolean)
  const set = (patch) =>
    setDb((d) => {
      d.settings.ai = { ...(d.settings.ai || {}), ...patch }
      return d
    })
  const [out, setOut] = useState(null),
    [busy, setBusy] = useState(false)
  const run = async (which, send) => {
    const today = myDayStart()
    const [from, to, label] =
      which === 'today'
        ? [today, Date.now(), `today so far (${ymd(today)})`]
        : [today - DAY, today, `yesterday (${ymd(today - DAY)})`]
    setBusy(true)
    setOut(null)
    try {
      const r = await aiCall(cloud, 'report', { from, to, label, send, lang: ai.lang || 'en' })
      setOut(r)
      if (send)
        toast(
          r.sent?.length
            ? 'Sent to ' + r.sent.join(' and ')
            : 'Not sent — ' + (r.failed?.[0] || 'set up Telegram or WhatsApp first'),
        )
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="card card-pad">
        <h4>
          <Sunrise size={16} /> Morning report
        </h4>
        <SwitchRow
          label="Send every morning at 7:00"
          hint="Yesterday's sales for each shop, things to look at (refunds, voids, discounts by staff, below-cost prices), what to order, slow stock, expenses"
          checked={!!ai.morning}
          onChange={(v) => set({ morning: v })}
        />
        <Field label="Language">
          <select className="input" value={ai.lang || 'en'} onChange={(e) => set({ lang: e.target.value })}>
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
        </Field>
        <div className="small" style={{ margin: '6px 0 12px' }}>
          <Bell size={14} /> Goes to:{' '}
          {channels.length ? (
            <b>{channels.join(' and ')}</b>
          ) : (
            <span style={{ color: 'var(--danger)' }}>nowhere yet</span>
          )}{' '}
          ·{' '}
          <button
            className="linkbtn"
            onClick={() => {
              try {
                sessionStorage.setItem('sinimart-set-tab', 'alerts')
              } catch {
                /* */
              }
              go('settings')
            }}
          >
            Set up in Settings → Owner alerts
          </button>
        </div>
        <SwitchRow
          label="Loss watch at 7:15"
          hint="Looks for refunds, voids, discounts and cash differences that are unusual for the shop or staff, and messages you only when it finds something"
          checked={!!ai.watch}
          onChange={(v) => set({ watch: v })}
        />
        <SwitchRow
          label="Also message when all is clear"
          hint="Send a short 'nothing unusual' note every morning"
          checked={!!ai.watchAll}
          onChange={(v) => set({ watchAll: v })}
        />
        <SwitchRow
          label="Weekly order list, Monday 7:30"
          hint="What to reorder this week, from sales and stock, sent to you"
          checked={!!ai.reorder}
          onChange={(v) => set({ reorder: v })}
        />
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button className="btn" disabled={busy || !aiReady(cloud)} onClick={() => run('yesterday', false)}>
            <Sparkles size={16} />
            Preview yesterday
          </button>
          <button className="btn" disabled={busy || !aiReady(cloud)} onClick={() => run('today', false)}>
            Today so far
          </button>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || !channels.length}
            onClick={() => run('yesterday', true)}
          >
            <Send size={16} />
            Send yesterday's now
          </button>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 10 }}>
            Writing the report… (about 20 seconds)
          </div>
        )}
      </div>
      {out && (
        <div className="card card-pad">
          <AiText text={out.text} />
          {out.failed?.length > 0 && (
            <div className="small" style={{ color: 'var(--danger)', marginTop: 8 }}>
              {out.failed.join(' · ')}
            </div>
          )}
        </div>
      )}
      <div className="muted small">
        The 7:00 report is sent by Supabase even when every device is off. It needs the one-time setup on the AI
        assistant page.
      </div>
    </div>
  )
}
