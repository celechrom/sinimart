// Settings → Owner alerts: Telegram and WhatsApp, which alerts are sent, a test message.
import { useState } from 'react'
import { toast, Field, SwitchRow } from '../core/ui'
import { sendWhatsApp, sendTelegram, daySummaryText } from '../core/alerts'
import { fetchT } from '../core/net'
import { Bell, Send } from 'lucide-react'

// Owner alerts (Telegram)
export function AlertsCard({ db, setDb }) {
  const t = db.settings.telegram || {}
  const w = db.settings.whatsapp || {}
  const [f, setF] = useState({ token: t.token || '', chatId: t.chatId || '' })
  const [wf, setWf] = useState({ phone: w.phone || '', apikey: w.apikey || '' })
  const tgOn = !!(t.token && t.chatId),
    waOn = !!(w.phone && w.apikey)
  const saveWa = async () => {
    const phone = wf.phone.replace(/[^+\d]/g, ''),
      apikey = wf.apikey.trim()
    if (!/^\+\d{8,15}$/.test(phone)) return toast('Phone with country code, e.g. +60123456789')
    setDb((d) => {
      d.settings.whatsapp = { phone, apikey }
      return d
    })
    try {
      await sendWhatsApp(phone, apikey, `✅ ${db.settings.storeName}: WhatsApp alerts are working.`)
      toast('Test sent — check WhatsApp in a minute. Nothing? Check the number and key.')
    } catch (e) {
      toast(e.message)
    }
  }
  const [busy, setBusy] = useState(false)
  const set = (patch) =>
    setDb((d) => {
      d.settings.telegram = {
        shift: true,
        lowStock: true,
        refunds: true,
        noSale: true,
        ...(d.settings.telegram || {}),
        ...patch,
      }
      return d
    })
  const findChat = async () => {
    setBusy(true)
    try {
      const r = await fetchT(`https://api.telegram.org/bot${encodeURIComponent(f.token.trim())}/getUpdates`)
      const j = await r.json()
      if (!j.ok) throw new Error(j.description || 'Wrong bot token')
      const chat = [...(j.result || [])]
        .reverse()
        .map((u) => u.message?.chat || u.my_chat_member?.chat || u.channel_post?.chat)
        .find(Boolean)
      if (!chat) throw new Error('No message yet — open your bot in Telegram, press Start or send "hi", then try again')
      setF({ ...f, chatId: String(chat.id) })
      toast('Found: ' + (chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ')))
    } catch (e) {
      toast(e.message || 'Could not reach Telegram')
    } finally {
      setBusy(false)
    }
  }
  const saveTest = async () => {
    set({ token: f.token.trim(), chatId: f.chatId.trim() })
    try {
      await sendTelegram(f.token.trim(), f.chatId.trim(), `✅ ${db.settings.storeName}: owner alerts are working.`)
      toast('Test message sent — check Telegram')
    } catch (e) {
      toast('Telegram: ' + (e.message || e))
    }
  }
  return (
    <div className="card card-pad">
      <h4>
        <Bell size={16} /> Owner alerts — Telegram and WhatsApp
      </h4>
      <div className="muted small" style={{ marginBottom: 8 }}>
        Use one or both. Every alert (and the AI morning report) goes to each one that is set up.
      </div>
      <h5 style={{ margin: '12px 0 4px' }}>Telegram {tgOn && <span className="badge green">on</span>}</h5>
      <ol className="small muted" style={{ lineHeight: 1.7, paddingLeft: 18, marginTop: 0 }}>
        <li>
          In Telegram, open <b>@BotFather</b>, send <b>/newbot</b>, give it a name. Copy the token it gives you.
        </li>
        <li>
          Open your new bot and press <b>Start</b> (or add it to a group with your partners).
        </li>
        <li>
          Paste the token below, press <b>Find my chat</b>, then <b>Save & test</b>.
        </li>
      </ol>
      <div className="grid2">
        <Field label="Bot token">
          <input
            className="input"
            value={f.token}
            onChange={(e) => setF({ ...f, token: e.target.value })}
            placeholder="123456:ABC…"
            autoComplete="off"
          />
        </Field>
        <Field label="Chat ID">
          <div className="row">
            <input
              aria-label="Chat ID"
              className="input grow"
              value={f.chatId}
              onChange={(e) => setF({ ...f, chatId: e.target.value })}
            />
            <button className="btn sm" disabled={!f.token.trim() || busy} onClick={findChat}>
              Find my chat
            </button>
          </div>
        </Field>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!f.token.trim() || !f.chatId.trim()} onClick={saveTest}>
          <Send size={16} />
          Save & test
        </button>
        {tgOn && (
          <button
            className="btn ghost"
            onClick={() =>
              setDb((d) => {
                const x = { ...(d.settings.telegram || {}) }
                delete x.token
                delete x.chatId
                d.settings.telegram = x
                return d
              })
            }
          >
            Turn off Telegram
          </button>
        )}
      </div>

      <h5 style={{ margin: '18px 0 4px' }}>WhatsApp {waOn && <span className="badge green">on</span>}</h5>
      <ol className="small muted" style={{ lineHeight: 1.7, paddingLeft: 18, marginTop: 0 }}>
        <li>
          On your phone, open{' '}
          <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noreferrer">
            callmebot.com → free WhatsApp API
          </a>{' '}
          and save the CallMeBot number shown there in your contacts.
        </li>
        <li>
          In WhatsApp, send it: <b>I allow callmebot to send me messages</b>
        </li>
        <li>
          It replies with your key. Enter your number and the key below, then <b>Save & test</b>.
        </li>
      </ol>
      <div className="grid2">
        <Field label="Your WhatsApp number">
          <input
            className="input"
            type="tel"
            value={wf.phone}
            onChange={(e) => setWf({ ...wf, phone: e.target.value })}
            placeholder="+60123456789"
            autoComplete="off"
          />
        </Field>
        <Field label="CallMeBot key">
          <input
            className="input"
            value={wf.apikey}
            onChange={(e) => setWf({ ...wf, apikey: e.target.value })}
            autoComplete="off"
          />
        </Field>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!wf.phone.trim() || !wf.apikey.trim()} onClick={saveWa}>
          <Send size={16} />
          Save & test
        </button>
        {waOn && (
          <button
            className="btn ghost"
            onClick={() =>
              setDb((d) => {
                delete d.settings.whatsapp
                return d
              })
            }
          >
            Turn off WhatsApp
          </button>
        )}
      </div>
      <div className="muted small">
        CallMeBot is free for personal use and only sends to your own number. If it stops working, Telegram still works.
      </div>

      {(tgOn || waOn) && (
        <>
          <h5 style={{ margin: '18px 0 4px' }}>What to send</h5>
          <SwitchRow
            label="Shift closed"
            hint="Sales, cash expected vs counted, difference"
            checked={t.shift !== false}
            onChange={(v) => set({ shift: v })}
          />
          <SwitchRow
            label="Low stock"
            hint="Once a day per item, when it drops to its alert level"
            checked={t.lowStock !== false}
            onChange={(v) => set({ lowStock: v })}
          />
          <SwitchRow
            label="Refunds & exchanges"
            hint="When money is given back"
            checked={t.refunds !== false}
            onChange={(v) => set({ refunds: v })}
          />
          <SwitchRow
            label="Drawer opened without a sale, training mode"
            checked={t.noSale !== false}
            onChange={(v) => set({ noSale: v })}
          />
          <SwitchRow
            label="Big discounts and approvals"
            hint="A discount above the set %, vouchers, returns without a receipt and other things a manager approved"
            checked={t.approvals !== false}
            onChange={(v) => set({ approvals: v })}
          />
          <SwitchRow
            label="Wrong PINs"
            hint="When a till locks after 5 wrong PINs, and when a till is moved to another shop"
            checked={t.pinFail !== false}
            onChange={(v) => set({ pinFail: v })}
          />
          <SwitchRow
            label="App errors"
            hint="If a till or the Back Office hits a bug: what broke and where (once an hour per error)"
            checked={t.crash !== false}
            onChange={(v) => set({ crash: v })}
          />
          <SwitchRow
            label="Cloud sync stuck"
            hint="A device has had changes waiting for 30 minutes or more (signed out, a server problem or no internet)"
            checked={t.sync !== false}
            onChange={(v) => set({ sync: v })}
          />
          <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={async () => {
                const msg =
                  `🟠 ${db.settings.storeName}\n` +
                  daySummaryText(
                    db,
                    db.stores.map((x) => x.id),
                  )
                try {
                  if (tgOn) await sendTelegram(t.token, t.chatId, msg)
                  if (waOn) await sendWhatsApp(w.phone, w.apikey, msg)
                  toast('Sent')
                } catch (e) {
                  toast(e.message)
                }
              }}
            >
              <Send size={16} />
              Send today's sales now
            </button>
          </div>
        </>
      )}
      <div className="muted small" style={{ marginTop: 8 }}>
        Alerts are sent by the device where it happens, so that device needs internet (they wait and retry when
        offline).
      </div>
    </div>
  )
}
