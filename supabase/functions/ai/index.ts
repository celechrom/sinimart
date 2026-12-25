// Sini Mart — AI assistant (Claude), runs as a Supabase Edge Function named "ai".
// The Claude key is kept in Supabase (Edge Functions → Secrets → ANTHROPIC_API_KEY),
// never in the app. Paste this whole file into the function editor and deploy.
//
// Jobs (POST JSON { job, ... }):
//   ping     – is the key there?
//   invoice  – read supplier invoice / delivery order photos into item lines
//   expense  – read a bill / expense receipt photo
//   report   – write (and send) a report for a period, for the signed-in owner
//   morning  – scheduled 7:00 report for every business (called by the database schedule)
//   ask      – answer a question about sales / stock / expenses, looking the numbers up itself
//   cleanup  – suggest categories, or find items that look like the same product
//   explain  – short plain-language comments on a table of numbers (e.g. profit & loss)
//   watch    – loss watch: what staff did vs what is usual (also scheduled nightly)
//   reorder / reorderweekly – how much to order of what, per supplier (weekly message is scheduled)
//   promo    – promotion / bundle ideas from slow, overstocked or soon-to-expire stock
//   monthend – month-end commentary for the owner and the accountant
//   statement – read a supplier statement of account (photo)
//   shelf    – read a shelf photo (what is on it, gaps)
//   expiryphoto – read expiry dates from photos of labels
//   help     – answers a cashier's / manager's "how do I..." about the app
//   usage    – this month's AI use and estimated cost

import { AsyncLocalStorage } from 'node:async_hooks'

const SB_URL = Deno.env.get('SUPABASE_URL') ?? 'https://pspmhzseebgskmmxdvkh.supabase.co'
// the public (publishable) key — the same one the app uses
const SB_KEY = Deno.env.get('SB_PUBLIC_KEY') ?? 'sb_publishable_wDts5Dor3ya0Mv0s1aN38A_A9Rfnf_g'
const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const MODEL = Deno.env.get('AI_MODEL') ?? 'claude-sonnet-5-5'
const TZ_MS = 8 * 3600000 // Malaysia, no daylight saving
const DAY = 86400000
// price per million tokens, only used for the spend estimate (set AI_PRICE_IN / AI_PRICE_OUT secrets if they differ)
const PRICE_IN = Number(Deno.env.get('AI_PRICE_IN') ?? '3'), PRICE_OUT = Number(Deno.env.get('AI_PRICE_OUT') ?? '15')
// tokens used by the request being served (so every call is counted without passing it around)
type Use = { i: number; o: number }
const usage = new AsyncLocalStorage<Use>()

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// every call out has a time limit, so one slow service can't hang the whole request
const within = (ms: number) => AbortSignal.timeout(ms)

// ---------------- database (as the signed-in user, or with the schedule token) ----------------
async function rpc(fn: string, args: Record<string, unknown>, auth?: string | null) {
  const h: Record<string, string> = { apikey: SB_KEY, 'Content-Type': 'application/json' }
  if (auth) h.Authorization = auth
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(args), signal: within(30000) })
  const t = await r.text()
  if (!r.ok) throw new Error(`${fn}: ${t.slice(0, 300)}`)
  return t ? JSON.parse(t) : null
}
async function rest(path: string, auth: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: auth }, signal: within(30000) })
  const t = await r.text()
  if (!r.ok) throw new Error(t.slice(0, 300))
  return JSON.parse(t)
}

// write down what this request used (best effort, never breaks the answer)
async function logUsage(org: string, job: string, auth?: string | null, token?: string | null) {
  const u = usage.getStore(); if (!u || u.i + u.o <= 0) return
  const i = Math.round(u.i), o = Math.round(u.o); u.i = 0; u.o = 0
  try { await rpc('ai_log_usage', { p_org: org, p_job: job, p_in: i, p_out: o, p_token: token || null }, auth) } catch { /* */ }
}

// ---------------- Claude ----------------
async function claude(body: Record<string, unknown>) {
  if (!AI_KEY) throw new Error('NO_KEY')
  for (let attempt = 0; ; attempt++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, ...body }),
      signal: within(120000),
    })
    const j = await r.json().catch(() => ({}))
    if (r.ok) { const u = usage.getStore(); if (u) { u.i += Number(j.usage?.input_tokens || 0) + Number(j.usage?.cache_creation_input_tokens || 0) + Number(j.usage?.cache_read_input_tokens || 0) * 0.1; u.o += Number(j.usage?.output_tokens || 0) } return j }
    if ((r.status === 429 || r.status >= 500) && attempt < 2) { await sleep(2000 * (attempt + 1)); continue }
    throw new Error(j?.error?.message || `Claude error ${r.status}`)
  }
}
const textOf = (m: any) => (m.content || []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n').trim()
async function forcedTool(system: string, content: unknown[], tool: Record<string, unknown>) {
  let m
  try {
    m = await claude({ system, messages: [{ role: 'user', content }], tools: [tool], tool_choice: { type: 'tool', name: tool.name } })
  } catch (e) {
    // some models (and models with thinking on) refuse a forced tool choice — ask for the tool in words instead
    if (!/tool_choice/i.test(String((e as Error)?.message))) throw e
    m = await claude({ system: `${system}\n\nAlways answer by calling the tool "${tool.name}" exactly once. Do not write anything else.`, messages: [{ role: 'user', content }], tools: [tool], tool_choice: { type: 'auto' } })
  }
  const use = (m.content || []).find((c: any) => c.type === 'tool_use')
  if (!use) throw new Error('The AI did not return a result')
  return use.input
}
const images = (list: any[]) => (list || []).slice(0, 6).map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mediaType || 'image/jpeg', data: String(im.data || '').replace(/^data:[^,]+,/, '') } }))

// ---------------- dates (Malaysia time) ----------------
const dayStart = (ms: number) => Math.floor((ms + TZ_MS) / DAY) * DAY - TZ_MS
const ymd = (ms: number) => new Date(ms + TZ_MS).toISOString().slice(0, 10)
const fromYmd = (s: string) => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') - TZ_MS
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// ---------------- sending ----------------
function chunks(text: string, max: number) {
  const out: string[] = []; let cur = ''
  for (const line of text.split('\n')) {
    if ((cur + '\n' + line).length > max && cur) { out.push(cur); cur = line } else cur = cur ? cur + '\n' + line : line
  }
  if (cur) out.push(cur)
  return out
}
async function sendTelegram(tg: any, text: string) {
  for (const part of chunks(text, 3900)) {
    const send = (md: boolean) => fetch(`https://api.telegram.org/bot${tg.token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: tg.chatId, text: part, disable_web_page_preview: true, ...(md ? { parse_mode: 'Markdown' } : {}) }),
      signal: within(20000),
    }).then((r) => r.json())
    const j = await send(true)
    if (!j.ok) { const k = await send(false); if (!k.ok) throw new Error('Telegram: ' + (k.description || 'refused')) }
  }
}
async function sendWhatsApp(wa: any, text: string) {
  const parts = chunks(text, 1200)
  for (let i = 0; i < parts.length; i++) {
    const u = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(wa.phone)}&apikey=${encodeURIComponent(wa.apikey)}&text=${encodeURIComponent(parts[i])}`
    const r = await fetch(u, { signal: within(20000) }); const t = await r.text()
    if (!r.ok || /error|invalid|not\s+valid/i.test(t.slice(0, 400)) && !/queued|sent/i.test(t)) throw new Error('WhatsApp (CallMeBot): ' + t.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160))
    if (i < parts.length - 1) await sleep(4000) // CallMeBot allows a message every few seconds
  }
}
async function sendAll(settings: any, text: string) {
  const sent: string[] = [], failed: string[] = []
  const tg = settings?.telegram, wa = settings?.whatsapp
  if (tg?.token && tg?.chatId) { try { await sendTelegram(tg, text); sent.push('Telegram') } catch (e) { failed.push(String((e as Error).message)) } }
  if (wa?.phone && wa?.apikey) { try { await sendWhatsApp(wa, text); sent.push('WhatsApp') } catch (e) { failed.push(String((e as Error).message)) } }
  return { sent, failed }
}

// ---------------- report ----------------
function namedShops(data: any) {
  const names: Record<string, string> = {}
  for (const s of data.stores || []) names[s.id] = s.name
  const fix = (rows: any[]) => (rows || []).map((r) => (r.shop ? { ...r, shop: names[r.shop] || r.shop } : r))
  const { settings, ...rest } = data
  for (const k of ['staff', 'expenses', 'lowStock', 'reorderSoon', 'slowMovers', 'auditEvents']) rest[k] = fix(rest[k])
  rest.stores = (rest.stores || []).map(({ id: _id, ...s }: any) => s)
  return { settings, numbers: rest }
}
async function writeReport(data: any, label: string, lang: string) {
  const { settings, numbers } = namedShops(data)
  const cur = settings?.currency || 'RM'
  const system = `You write a short report for the owner of ${settings?.storeName || 'Sini Mart'}, a small chain of mini marts in Malaysia. It is read on a phone in WhatsApp and Telegram.
Rules:
- Use ONLY the numbers given. Never invent figures, causes or names. Money in ${cur} with 2 decimals.
- "net" = sales after discounts. "cost" = cost of goods sold, so profit = net − cost. "netSamePeriodLastWeek" and "netAvgPrev4Weeks" are for comparison.
- Plain text. Use *single asterisks* for bold. Short lines. A few emoji as section markers only.
- Sections, skipping any with nothing worth saying:
  1. Headline: total net sales and profit for all shops, and the change vs the same day last week (in %).
  2. One line per shop: net, receipts, change vs last week.
  3. ⚠️ Watch: things that need a look — a staff member with many refunds, voids, drawer openings without a sale ("no_sale"), large discounts; items selling below cost; negative stock; shops with unusually low sales. Name the person/item and the number. Be factual, not accusing.
  4. 🛒 Order soon: items out or running low / under 7 days left, grouped by shop, at most 10 lines.
  5. 🐢 Slow stock: up to 5 items with money tied up and no sales in 28 days.
  6. 💸 Expenses, if any.
- Finish with ONE practical suggestion for today.
- At most about 1800 characters.
- Write in ${lang === 'ms' ? 'Bahasa Melayu (simple, everyday shop language)' : 'simple English'}.`
  const m = await claude({ system, max_tokens: 1500, messages: [{ role: 'user', content: `Report for: ${label}\n\nNumbers (JSON):\n${JSON.stringify(numbers)}` }] })
  return textOf(m)
}

// ---------------- ask (the AI looks numbers up itself) ----------------
const ASK_TOOLS = [
  { name: 'overview', description: 'Totals per shop, top items, low stock, reorder, slow movers, staff refunds/discounts, voids and drawer openings, expenses — for a date range.', input_schema: { type: 'object', properties: { from: { type: 'string', description: 'YYYY-MM-DD (first day)' }, to: { type: 'string', description: 'YYYY-MM-DD (last day, inclusive)' } }, required: ['from', 'to'] } },
  { name: 'sales_by_day', description: 'Daily sales per shop: receipts, gross, returns, discounts, net, total, cost.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, shop: { type: 'string', description: 'shop name; leave out for all shops' } }, required: ['from', 'to'] } },
  { name: 'sales_by_item', description: 'Quantity, net sales and cost per item for a date range, best sellers first.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, shop: { type: 'string' }, contains: { type: 'string', description: 'only items whose name contains this text' }, limit: { type: 'number' } }, required: ['from', 'to'] } },
  { name: 'payments', description: 'Money taken per payment type (Cash, card, DuitNow QR…) per day and shop.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, shop: { type: 'string' } }, required: ['from', 'to'] } },
  { name: 'find_items', description: 'Look up items by name or barcode: price, cost, category, stock in each shop.', input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'expenses', description: 'Expenses recorded in a date range.', input_schema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] } },
]
async function runTool(name: string, a: any, ctx: { org: string; auth: string; shops: any[] }) {
  const shopId = (n?: string) => { if (!n) return null; const s = ctx.shops.find((x) => x.name.toLowerCase().includes(String(n).toLowerCase()) || x.id === n); return s ? s.id : null }
  const shopName = (id: string) => ctx.shops.find((s) => s.id === id)?.name || id
  const range = () => [fromYmd(a.from), fromYmd(a.to) + DAY]
  if (name === 'overview') { const [f, t] = range(); const d = await rpc('ai_report_data', { p_org: ctx.org, p_from: f, p_to: t }, ctx.auth); return namedShops(d).numbers }
  if (name === 'sales_by_day') { const [f, t] = range(); const rows = await rpc('sales_daily', { p_org: ctx.org, p_from: f, p_to: t, p_store: shopId(a.shop), p_tz: 'Asia/Kuala_Lumpur' }, ctx.auth); return rows.map((r: any) => ({ ...r, store_id: undefined, shop: shopName(r.store_id) })) }
  if (name === 'payments') { const [f, t] = range(); const rows = await rpc('sales_payments', { p_org: ctx.org, p_from: f, p_to: t, p_store: shopId(a.shop), p_tz: 'Asia/Kuala_Lumpur' }, ctx.auth); return rows.map((r: any) => ({ ...r, store_id: undefined, shop: shopName(r.store_id) })) }
  if (name === 'sales_by_item') {
    const [f, t] = range()
    let rows = await rpc('sales_items', { p_org: ctx.org, p_from: f, p_to: t, p_store: shopId(a.shop) }, ctx.auth)
    if (a.contains) rows = rows.filter((r: any) => String(r.name || '').toLowerCase().includes(String(a.contains).toLowerCase()))
    return { totalItems: rows.length, rows: rows.slice(0, Math.min(Number(a.limit) || 40, 150)).map((r: any) => ({ name: r.name, qty: r.qty, net: r.net, cost: r.cost })) }
  }
  if (name === 'find_items') {
    const q = String(a.text || '').replace(/[%*(),]/g, ' ').trim()
    if (!q) return []
    const like = encodeURIComponent(`*${q.split(/\s+/).join('*')}*`)
    let rows = await rest(`docs?select=id,data&org_id=eq.${ctx.org}&coll=eq.items&deleted=eq.false&data->>name=ilike.${like}&limit=25`, ctx.auth)
    if (!rows.length && /^\d{6,}$/.test(q)) rows = await rest(`docs?select=id,data&org_id=eq.${ctx.org}&coll=eq.items&deleted=eq.false&data->>barcode=eq.${q}&limit=5`, ctx.auth)
    if (!rows.length) return []
    const ids = rows.map((r: any) => `"${r.id}"`).join(',')
    const stock = await rest(`stock_levels?select=item_id,store_id,qty&org_id=eq.${ctx.org}&item_id=in.(${encodeURIComponent(ids)})`, ctx.auth)
    return rows.map((r: any) => ({ name: r.data.name, price: r.data.price, cost: r.data.cost, barcode: r.data.barcode, sku: r.data.sku, stock: Object.fromEntries(stock.filter((s: any) => s.item_id === r.id).map((s: any) => [shopName(s.store_id), Number(s.qty)])) }))
  }
  if (name === 'expenses') {
    const [f, t] = range()
    const rows = await rest(`docs?select=data&org_id=eq.${ctx.org}&coll=eq.expenses&deleted=eq.false&limit=2000`, ctx.auth)
    return rows.map((r: any) => r.data).filter((x: any) => x.date >= f && x.date < t).map((x: any) => ({ date: ymd(x.date), shop: shopName(x.storeId), category: x.category, vendor: x.vendor, amount: x.amount, note: x.note }))
  }
  return { error: 'unknown tool' }
}
async function ask(body: any, org: string, auth: string) {
  const shops = (await rest(`docs?select=id,data&org_id=eq.${org}&coll=eq.stores&deleted=eq.false`, auth)).map((r: any) => ({ id: r.id, name: r.data.name }))
  const now = Date.now()
  const system = `You are the data assistant for the owner of Sini Mart, mini marts in Malaysia. Shops: ${shops.map((s: any) => s.name).join(', ')}. Money is RM.
Today is ${WEEKDAY[new Date(now + TZ_MS).getUTCDay()]} ${ymd(now)} (Malaysia time).
Look numbers up with the tools before answering; never guess figures. If something isn't in the data, say so.
Answer briefly and directly, like a helpful shop manager, on a phone screen: short lines, small lists, totals first. Answer in the language of the question (English or Malay).`
  const messages: any[] = []
  for (const h of (body.history || []).slice(-8)) messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.text || '') })
  messages.push({ role: 'user', content: String(body.question || '') })
  for (let step = 0; step < 8; step++) {
    const m = await claude({ system, tools: ASK_TOOLS, messages, max_tokens: 2000 })
    if (m.stop_reason !== 'tool_use') return textOf(m)
    messages.push({ role: 'assistant', content: m.content })
    const results = []
    for (const c of m.content.filter((x: any) => x.type === 'tool_use')) {
      let out: unknown
      try { out = await runTool(c.name, c.input || {}, { org, auth, shops }) } catch (e) { out = { error: String((e as Error).message) } }
      results.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out).slice(0, 60000) })
    }
    messages.push({ role: 'user', content: results })
  }
  return 'Sorry, that needed too many look-ups. Try asking a narrower question.'
}

// ---------------- loss watch ----------------
const SEV: Record<string, string> = { high: '🔴', medium: '🟠', low: '🟡' }
const SEV_ORDER = ['high', 'medium', 'low']
async function watchFlags(data: any, label: string) {
  const out: any = await forcedTool(
    `You are a careful loss-prevention analyst for a small chain of Malaysian mini marts. You get what each staff member did in ONE period ("events", "sales") and what is usual for them per day over the previous 4 weeks ("usualPerDay" and the "...Usually" fields). Flag only what is clearly unusual or risky: many returns without receipt, price overrides, big discounts, items removed after scanning (void_item, void_qty), cleared or deleted tickets, refunds, the drawer opened without a sale (no_sale), sales with no shift open (no_shift_sale), shifts closed with cash off (shift_off), opening float differences (float_differs). Compare with the person's usual and with normal volumes; a handful of normal events is NOT a flag. Never accuse anyone: state the facts and numbers and say what to check (for example "check those receipts"). Use ONLY the numbers given. Money in RM. Severity: high = large money or a strong repeated pattern, medium = worth a look, low = minor. If nothing stands out return no flags.`,
    [{ type: 'text', text: `Period: ${label}\n${JSON.stringify({ events: data.events, usualPerDay: data.usualPerDay, sales: data.sales })}` }],
    { name: 'flags', description: 'things worth a look', input_schema: { type: 'object', properties: {
      flags: { type: 'array', items: { type: 'object', properties: { severity: { type: 'string', enum: SEV_ORDER }, staff: { type: 'string' }, shop: { type: 'string' }, what: { type: 'string' }, check: { type: 'string' } }, required: ['severity', 'what'] } },
      summary: { type: 'string', description: 'one short line' } }, required: ['flags'] } },
  )
  return out
}
function watchText(name: string, label: string, out: any) {
  const fl = (out.flags || []).slice().sort((a: any, b: any) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity))
  if (!fl.length) return `🔎 *${name}* — loss watch, ${label}\nAll quiet: nothing unusual.`
  return `🔎 *${name}* — loss watch, ${label}\n\n` + fl.map((f: any) => `${SEV[f.severity] || '•'} ${f.staff ? f.staff + (f.shop ? ' (' + f.shop + ')' : '') + ': ' : ''}${f.what}${f.check ? '\n   → ' + f.check : ''}`).join('\n') + (out.summary ? `\n\n${out.summary}` : '')
}

// ---------------- reorder ----------------
async function suggestOrders(rows: any[], cover: number) {
  const out: any = await forcedTool(
    `You are the purchasing manager of a small chain of Malaysian mini marts. Each row is one item in one shop (k identifies it). Decide how much to order so that stock lasts about ${cover} days. Rows give: stock now, incoming (already on order), sold7 (last 7 days), sold28 (last 28 days), low (alert level), cost, and packs (carton / pack sizes in pieces) when the item is bought in packs. Use the trend: if sold7 is clearly above or below sold28 / 4, adjust. When the item has a pack, order whole packs (the smallest sensible number, rounded up) and fill packName and packs; otherwise order pieces. "pieces" is always the total in pieces. Skip rows that do not need ordering (stock + incoming already covers it). Do not order more than about ${cover * 2} days of sales unless a pack forces it. Give a short reason for each (max 12 words) with the numbers that matter. Use ONLY the numbers given.`,
    [{ type: 'text', text: JSON.stringify(rows).slice(0, 90000) }],
    { name: 'orders', description: 'what to order', input_schema: { type: 'object', properties: { lines: { type: 'array', items: { type: 'object', properties: {
      k: { type: 'string' }, pieces: { type: 'number' }, packName: { type: 'string' }, packs: { type: 'number' }, reason: { type: 'string' }, urgent: { type: 'boolean' } }, required: ['k', 'pieces'] } } }, required: ['lines'] } },
  )
  return out.lines || []
}
function orderText(name: string, rows: any[], lines: any[]) {
  const by = new Map<string, string[]>()
  for (const l of lines) {
    const r = rows.find((x) => x.k === l.k); if (!r || !(l.pieces > 0)) continue
    const key = `${r.supplier || 'No supplier set'} — ${r.shop}`
    const qty = l.packs && l.packName ? `${l.packs} ${l.packName} (${l.pieces} pcs)` : `${l.pieces} pcs`
    if (!by.has(key)) by.set(key, [])
    by.get(key)!.push(`${l.urgent ? '❗' : '•'} ${r.item} — ${qty}${l.reason ? ' · ' + l.reason : ''}`)
  }
  if (!by.size) return ''
  return `🛒 *${name}* — order list\n\n` + [...by.entries()].map(([k, v]) => `*${k}*\n${v.join('\n')}`).join('\n\n')
}

// ---------------- app guide for the "help" job ----------------
const APP_GUIDE = `You are the built-in helper of the Sini Mart POS and Back Office, used by cashiers and managers in small Malaysian mini marts. Answer "how do I..." questions in the language of the question (English, Bahasa Melayu or Chinese), in short numbered steps, as simply as you can, for someone standing at the till.

What you know about the app:
- Each person signs in with their own PIN. The POS (till) is for selling. Back Office is for managers and the owner: reports, items, stock, staff, settings. What a person can do depends on their role.
- Selling: tap an item or scan its barcode (camera scanning can be turned on in Back Office > Settings; a scan button appears next to search boxes). Tap a line to change quantity. Press Charge, then choose how the customer pays: Cash, Card, DuitNow QR (the amount QR is shown on the customer screen), e-wallet, customer prepaid/credit balance or a gift voucher. A sale can be split between payment types. Cash sales need a shift to be open.
- Shift: a shift is opened with the starting cash in the drawer (it should match what was counted when the last shift closed; a different amount of more than RM 2 needs a manager). To close: count the notes and coins in the drawer (blind count). If the difference is more than RM 2 or 1%, you are asked to count again; then you give a reason and a manager PIN.
- Refunds and returns: open the receipt (Receipts) and choose Refund. Refunds over the limits and returns without a receipt need a manager PIN. Everything is recorded in the audit log, including items removed from a ticket, cleared tickets and the drawer being opened without a sale.
- Cash paid in or out of the drawer, and expenses paid from the drawer, are recorded with a reason; larger amounts need a manager PIN.
- Customers can have loyalty points, a prepaid top-up balance and gift vouchers; top-ups and vouchers are sold at the till and count toward each person's approval limits for the shift.
- Receiving stock: Back Office > Stock > Receive stock. Take a photo of the supplier invoice or delivery order; the AI reads it, you check each line is matched to the right item, then press Accept and add to stock. Stock can also be counted and adjusted under Stock > Stock & valuation.
- Printing and the cash drawer: Settings > Devices. The Android app supports USB and Bluetooth receipt printers and a cash drawer connected to the printer.
- Prices, promotions, posters and price tags are under Items.

Rules for answering:
- Only say what you are sure of from the list above. If the question is about something not covered, say you are not sure and tell the person to ask their manager. Never invent menu names or buttons.
- Never help bypass a PIN, a limit, a shift or an approval: say that a manager has to approve it.
- Keep answers under about 120 words.`

// ---------------- main ----------------
async function serve(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  let body: any = {}
  try { body = await req.json() } catch { /* */ }
  const job = body.job
  let logOrg: string | null = null, logAuth: string | null = null
  try {
    if (job === 'ping') return reply({ ok: true, key: !!AI_KEY, model: MODEL })

    // ----- scheduled morning report (database schedule, no user) -----
    if (job === 'morning') {
      const token = req.headers.get('x-cron-token') || ''
      const orgs: string[] = (await rpc('ai_orgs', { p_token: token })) || []
      if (!orgs.length) return reply({ ok: false, error: 'Not allowed' }, 403)
      const to = dayStart(Date.now()), from = to - DAY
      const done = []
      for (const org of orgs) {
        const data = await rpc('ai_report_data', { p_org: org, p_from: from, p_to: to, p_token: token })
        if (data?.settings?.ai?.morning !== true) { done.push({ org, skipped: 'morning report is off' }); continue }
        const text = await writeReport(data, `${WEEKDAY[new Date(from + TZ_MS).getUTCDay()]} ${ymd(from)} (yesterday)`, data.settings.ai.lang || 'en')
        await logUsage(org, 'morning', null, token)
        done.push({ org, ...(await sendAll(data.settings, `🌅 *${data.settings.storeName || 'Sini Mart'}* — ${ymd(from)}\n\n${text}`)) })
      }
      return reply({ ok: true, done })
    }


    // ----- scheduled loss watch (database schedule, 7:15) -----
    if (job === 'watch' && req.headers.get('x-cron-token')) {
      const token = req.headers.get('x-cron-token') || ''
      const orgs: string[] = (await rpc('ai_orgs', { p_token: token })) || []
      if (!orgs.length) return reply({ ok: false, error: 'Not allowed' }, 403)
      const to = dayStart(Date.now()), from = to - DAY
      const done = []
      for (const org of orgs) {
        const data = await rpc('ai_watch_data', { p_org: org, p_from: from, p_to: to, p_token: token })
        if (data?.settings?.ai?.watch !== true) { done.push({ org, skipped: 'loss watch is off' }); continue }
        if (!(data.events || []).length && !(data.sales || []).some((x: any) => x.refunds > 0 || x.discounts > 0)) { done.push({ org, skipped: 'nothing to look at' }); continue }
        const label = ymd(from)
        const out = await watchFlags(data, `${WEEKDAY[new Date(from + TZ_MS).getUTCDay()]} ${label}`)
        await logUsage(org, 'watch', null, token)
        const worth = (out.flags || []).some((f: any) => f.severity !== 'low') || data.settings.ai.watchAll === true
        if (!worth) { done.push({ org, skipped: 'all quiet' }); continue }
        done.push({ org, ...(await sendAll(data.settings, watchText(data.settings.storeName || 'Sini Mart', label, out))) })
      }
      return reply({ ok: true, done })
    }

    // ----- scheduled weekly order list (Monday 7:30) -----
    if (job === 'reorderweekly' && req.headers.get('x-cron-token')) {
      const token = req.headers.get('x-cron-token') || ''
      const orgs: string[] = (await rpc('ai_orgs', { p_token: token })) || []
      if (!orgs.length) return reply({ ok: false, error: 'Not allowed' }, 403)
      const done = []
      for (const org of orgs) {
        const data = await rpc('ai_reorder_data', { p_org: org, p_token: token })
        if (data?.settings?.ai?.reorder !== true) { done.push({ org, skipped: 'weekly order list is off' }); continue }
        const rows = (data.rows || []).map((r: any) => ({ ...r, k: r.itemId + '|' + r.shop }))
        if (!rows.length) { done.push({ org, skipped: 'nothing to order' }); continue }
        const lines = await suggestOrders(rows.map(({ itemId: _itemId, ...r }: any) => r), 14)
        await logUsage(org, 'reorderweekly', null, token)
        const text = orderText(data.settings.storeName || 'Sini Mart', rows, lines)
        done.push(text ? { org, ...(await sendAll(data.settings, text)) } : { org, skipped: 'nothing needs ordering' })
      }
      return reply({ ok: true, done })
    }

    // ----- everything else: the signed-in owner/device of a business -----
    const auth = req.headers.get('authorization') || ''
    if (!/^Bearer\s+ey/i.test(auth)) return reply({ ok: false, error: 'Sign in to the cloud on this device first' })
    const me = await rpc('my_org', {}, auth).catch(() => null)
    const org = Array.isArray(me) ? me[0]?.id : me?.id
    if (!org) return reply({ ok: false, error: 'This sign-in is not part of a business yet' })
    // the AI is paid for by the owner: only the business this cloud belongs to may use it
    const allowed = await rpc('ai_allowed', { p_org: org, p_token: null }, auth).catch(() => null)
    if (allowed !== true) return reply({ ok: false, error: allowed === false ? 'AI is only for the Sini Mart business on this cloud' : 'Run the updated setup script in Supabase (SQL Editor), then try again' })
    logOrg = org; logAuth = auth

    if (job === 'usage') {
      const d = new Date(Date.now() + TZ_MS)
      const from = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - TZ_MS
      const r = await rpc('ai_usage_month', { p_org: org, p_from: from }, auth)
      const cost = ((Number(r.in) || 0) * PRICE_IN + (Number(r.out) || 0) * PRICE_OUT) / 1e6
      return reply({ ok: true, ...r, cost: Math.round(cost * 100) / 100, priceIn: PRICE_IN, priceOut: PRICE_OUT, since: ymd(from) })
    }

    if (job === 'watch') {
      const from = Number(body.from), to = Number(body.to)
      const data = await rpc('ai_watch_data', { p_org: org, p_from: from, p_to: to }, auth)
      const label = String(body.label || ymd(from))
      const out = await watchFlags(data, label)
      const text = watchText(data.settings?.storeName || 'Sini Mart', label, out)
      const sent = body.send ? await sendAll(data.settings, text) : { sent: [], failed: [] }
      return reply({ ok: true, text, flags: out.flags || [], ...sent })
    }

    if (job === 'reorder') {
      const cover = Math.min(45, Math.max(3, Number(body.cover) || 14))
      const rows = (body.rows || []).slice(0, 300)
      if (!rows.length) return reply({ ok: true, lines: [] })
      return reply({ ok: true, lines: await suggestOrders(rows, cover) })
    }

    if (job === 'promo') {
      const out: any = await forcedTool(
        `You are the promotions planner of a small chain of Malaysian mini marts. From the stock list (items that are slow, overstocked or close to expiry, with price, cost, stock, sold in the last 28 days and days to expiry when known) suggest 3 to 7 promotions that move stock without losing money: bundles (e.g. buy 2 / buy N for RM X, or two items that go together), a percent off, or clearance for soon-to-expire items. Never price below cost unless the item would otherwise expire unsold (say so). Use only the items and numbers given; refer to items by their k. Write each idea's customer message twice: short and friendly for WhatsApp, in English and in Bahasa Melayu, no emoji spam (one or two is fine), include the price.`,
        [{ type: 'text', text: JSON.stringify((body.rows || []).slice(0, 120)).slice(0, 60000) }],
        { name: 'promos', description: 'promotion ideas', input_schema: { type: 'object', properties: { ideas: { type: 'array', items: { type: 'object', properties: {
          title: { type: 'string' }, kind: { type: 'string', enum: ['bundle', 'percent_off', 'clearance', 'buy_n_for'] }, keys: { type: 'array', items: { type: 'string' } },
          percent: { type: 'number' }, bundlePrice: { type: 'number' }, qty: { type: 'number' }, why: { type: 'string' }, messageEn: { type: 'string' }, messageMs: { type: 'string' } }, required: ['title', 'kind', 'keys', 'why'] } } }, required: ['ideas'] } },
      )
      return reply({ ok: true, ideas: out.ideas || [] })
    }

    if (job === 'monthend') {
      const from = fromYmd(body.from), to = fromYmd(body.to) + DAY
      const cur = await rpc('ai_report_data', { p_org: org, p_from: from, p_to: to }, auth)
      const prev = await rpc('ai_report_data', { p_org: org, p_from: from - (to - from), p_to: from }, auth)
      const pick = (d: any) => { const n = namedShops(d).numbers; return { stores: (n.stores || []).map((x: any) => ({ name: x.name, receipts: x.receipts, net: x.net, cost: x.cost, discounts: x.discounts, refunds: x.refunds, refundAmount: x.refundAmount, payments: x.payments })), expenses: n.expenses, topItems: n.topItems, staff: n.staff, auditEvents: n.auditEvents, sellingBelowCost: n.sellingBelowCost, slowMovers: n.slowMovers } }
      const m = await claude({ system: `You write the month-end commentary for the owner of a small chain of Malaysian mini marts, who will also pass it to the accountant. Use ONLY the numbers given (this month and the month before). profit = net sales - cost of goods; shared expenses have shop "all". Plain text, short lines, no markdown tables. Sections: 1) Result — total net sales, cost, gross profit and margin, expenses and profit after expenses, change vs last month in %. 2) Per shop — one line each. 3) What changed and why it may have changed (only from the numbers). 4) Things to check before closing the books — unusual refunds, discounts, voids, items selling below cost, missing expenses. 5) Three practical actions for next month. ${body.lang === 'ms' ? 'Write in Bahasa Melayu.' : 'Write in simple English.'}`, max_tokens: 2200, messages: [{ role: 'user', content: `Month ${body.from} to ${body.to}\nThis month: ${JSON.stringify(pick(cur))}\nMonth before: ${JSON.stringify(pick(prev))}` }] })
      return reply({ ok: true, text: textOf(m), numbers: pick(cur), previous: pick(prev) })
    }

    if (job === 'statement') {
      const out: any = await forcedTool(
        'You read a supplier STATEMENT OF ACCOUNT (a list of invoices, credit notes and payments with a balance) from photos for a Malaysian mini mart. Read every line. type: invoice, credit_note, debit_note, payment or other. amount is always a positive number as printed. ref is the invoice / document number exactly as printed. Also read the supplier name, the statement date or period and the closing balance if printed. Leave out anything you cannot read.',
        [...images(body.images)],
        { name: 'statement', description: 'the statement', input_schema: { type: 'object', properties: { supplier: { type: 'string' }, statementDate: { type: 'string' }, period: { type: 'string' }, closingBalance: { type: 'number' },
          lines: { type: 'array', items: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, ref: { type: 'string' }, type: { type: 'string', enum: ['invoice', 'credit_note', 'debit_note', 'payment', 'other'] }, amount: { type: 'number' }, note: { type: 'string' } }, required: ['ref', 'amount'] } } }, required: ['lines'] } },
      )
      return reply({ ok: true, ...out })
    }

    if (job === 'shelf') {
      const out: any = await forcedTool(
        'You look at a photo of a shelf, chiller or display in a Malaysian mini mart and list the products you can see. For each product give the name as printed (brand, product, variant, size), how many facings (front-row units) you can count, and whether its shelf space looks empty or nearly empty (gap). Be honest: if you cannot read a label or count reliably, say so in the note instead of guessing. Also mention empty gaps with no product label as gaps. Do not invent products.',
        [...images(body.images)],
        { name: 'shelf', description: 'what is on the shelf', input_schema: { type: 'object', properties: { products: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, brand: { type: 'string' }, size: { type: 'string' }, facings: { type: 'number' }, gap: { type: 'boolean' }, note: { type: 'string' } }, required: ['name'] } }, emptyGaps: { type: 'number', description: 'empty spaces with no product visible' }, note: { type: 'string' } }, required: ['products'] } },
      )
      return reply({ ok: true, ...out })
    }

    if (job === 'expiryphoto') {
      const out: any = await forcedTool(
        'You read EXPIRY or BEST-BEFORE dates from photos of product labels or cartons in a Malaysian mini mart. For each product give its name as printed (brand, product, size), the date as YYYY-MM-DD (Malaysian packs use DD/MM/YYYY, DD MMM YYYY or MMM YYYY; for month-only dates use the last day of that month) and the number of units if a count is clear (else leave it out). "EXP" / "BB" / "Best before" / "Guna sebelum" are expiry dates; "MFG" / "Prod" are NOT. Only report dates you can read clearly; put anything uncertain in the note.',
        [...images(body.images)],
        { name: 'expiry', description: 'expiry dates', input_schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, size: { type: 'string' }, expiry: { type: 'string', description: 'YYYY-MM-DD' }, qty: { type: 'number' }, note: { type: 'string' } }, required: ['name', 'expiry'] } } }, required: ['items'] } },
      )
      return reply({ ok: true, items: out.items || [] })
    }

    if (job === 'help') {
      const messages: any[] = []
      for (const h of (body.history || []).slice(-6)) messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.text || '') })
      messages.push({ role: 'user', content: `${body.role ? `(The person is a ${String(body.role).slice(0, 30)}.) ` : ''}${String(body.question || '').slice(0, 1500)}` })
      const m = await claude({ system: [{ type: 'text', text: APP_GUIDE, cache_control: { type: 'ephemeral' } }], max_tokens: 700, messages })
      return reply({ ok: true, text: textOf(m) })
    }

    if (job === 'invoice') {
      const out = await forcedTool(
        'You are the purchasing clerk of a Malaysian mini mart. You read photos of supplier invoices, delivery orders (DO) and cash bills like a person would: understand the whole document, not just the table. Read EVERY item line, top to bottom, across all pages. Skip totals, tax, rounding, deposit, delivery-fee and payment lines. NEVER include products listed as not available, out of stock, not supplied or substituted-out (for example a section saying "you have not been charged") — only lines that were actually delivered and charged. If the first letters of a name are cut off by the photo edge, complete the obvious word from context. If the document has no invoice number, use its order / delivery / DO number as invoiceNo. If the total column is cut off, use the printed subtotal as total. Copy descriptions as printed (fix only obvious OCR-like mistakes). Numbers exactly as printed. For each line: unitPrice is the NETT price of ONE invoiced unit (e.g. one carton) AFTER the line discount; listPrice is the price before discount and discount the amount taken off ONE unit, only when the invoice shows them; amount is the line total. If a line says a pack such as "CTN 24x320ML", "4x6x250ml", "12\'S", "1X24", put the number of retail units in one invoiced unit in packSize (4x6x250ml = 24). itemName is how the shop would name the single retail product on a shelf, in capitals, BRAND PRODUCT VARIANT SIZE, without carton wording, supplier codes or filler such as "FD", "New", "Product of …" (e.g. "RED BULL GOLD 250ML"). Header: supplier is the company that issued the invoice (not the buyer). paymentTermsDays is the credit term in days when printed (e.g. "TERM: 30" = 30). deliveryTo is the delivery address block as one line, billTo the buyer name. bankAccount only if printed (bank + number). remarks any printed remark. If unsure of a value, leave it out rather than guess.',
        [...images(body.images), { type: 'text', text: `Known suppliers (use the matching name if it is one of these): ${(body.suppliers || []).slice(0, 200).join('; ') || 'none'}` }],
        { name: 'invoice', description: 'The invoice header and item lines', input_schema: { type: 'object', properties: {
          supplier: { type: 'string' }, supplierAddress: { type: 'string' }, supplierPhone: { type: 'string' }, supplierEmail: { type: 'string' },
          invoiceNo: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' }, dueDate: { type: 'string', description: 'YYYY-MM-DD, only if printed' },
          paymentTermsDays: { type: 'number' }, billTo: { type: 'string' }, deliveryTo: { type: 'string' }, orderNo: { type: 'string' }, salesRep: { type: 'string' },
          bankAccount: { type: 'string' }, remarks: { type: 'string' }, total: { type: 'number' },
          rows: { type: 'array', items: { type: 'object', properties: {
            desc: { type: 'string' }, itemName: { type: 'string', description: 'clean retail product name' }, code: { type: 'string', description: 'supplier item code' }, barcode: { type: 'string' },
            qty: { type: 'number' }, uom: { type: 'string', description: 'CTN, PKT, PCS, BOX…' }, packSize: { type: 'number' },
            listPrice: { type: 'number' }, discount: { type: 'number' }, unitPrice: { type: 'number' }, amount: { type: 'number' } }, required: ['desc', 'qty'] } } }, required: ['rows'] } },
      )
      return reply({ ok: true, ...out })
    }

    if (job === 'expense') {
      const cats: string[] = body.categories || []
      const out = await forcedTool(
        'You read a photo of a bill, receipt or invoice that a Malaysian mini mart PAID (an expense: electricity, water, rent, internet, repairs, cleaning, transport, wages, supplies…). Numbers exactly as printed. If unsure of a value, leave it out.',
        [...images(body.images), { type: 'text', text: `Pick the category from: ${cats.join(', ')}` }],
        { name: 'expense', description: 'The expense', input_schema: { type: 'object', properties: {
          vendor: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' }, total: { type: 'number', description: 'amount paid, incl. tax' }, tax: { type: 'number' },
          invoiceNo: { type: 'string' }, category: { type: 'string', enum: cats.length ? cats : undefined }, note: { type: 'string', description: 'what it was for, a few words' } }, required: ['total'] } },
      )
      return reply({ ok: true, ...out })
    }

    if (job === 'report') {
      const from = Number(body.from) || dayStart(Date.now()), to = Number(body.to) || Date.now()
      const data = await rpc('ai_report_data', { p_org: org, p_from: from, p_to: to }, auth)
      const text = await writeReport(data, body.label || `${ymd(from)} to ${ymd(to - 1)}`, body.lang || data?.settings?.ai?.lang || 'en')
      const res = body.send ? await sendAll(data.settings, `📊 *${data.settings?.storeName || 'Sini Mart'}* — ${body.label || ymd(from)}\n\n${text}`) : { sent: [], failed: [] }
      return reply({ ok: true, text, ...res })
    }

    if (job === 'ask') return reply({ ok: true, text: await ask(body, org, auth) })

    if (job === 'cleanup') {
      const items = (body.items || []).slice(0, 400)
      if (body.kind === 'categories') {
        const out: any = await forcedTool(
          'You sort mini mart products (Malaysia) into the shop\'s existing categories. Use ONLY the category names given. If none fits, use "?".',
          [{ type: 'text', text: `Categories: ${(body.categories || []).join(' | ')}\n\nItems (id: name):\n${items.map((i: any) => `${i.id}: ${i.name}`).join('\n')}` }],
          { name: 'sorted', description: 'category for each item', input_schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, category: { type: 'string' } }, required: ['id', 'category'] } } }, required: ['items'] } },
        )
        return reply({ ok: true, items: out.items || [] })
      }
      const out: any = await forcedTool(
        'You check a mini mart item list for entries that are the SAME product entered twice (same brand, variant/flavour and size, only spelled differently). Different sizes, flavours or pack sizes are NOT the same. Only report clear cases.',
        [{ type: 'text', text: `Items (id | name | price):\n${items.map((i: any) => `${i.id} | ${i.name} | ${i.price ?? ''}`).join('\n')}` }],
        { name: 'duplicates', description: 'groups of item ids that are the same product', input_schema: { type: 'object', properties: { groups: { type: 'array', items: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' } }, required: ['ids'] } } }, required: ['groups'] } },
      )
      return reply({ ok: true, groups: out.groups || [] })
    }

    if (job === 'newitem') {
      const out = await forcedTool(
        'You look at photos of ONE retail product (front of pack, and maybe its barcode) for a Malaysian mini mart and fill in its item card. Name style: BRAND PRODUCT VARIANT SIZE in capitals, e.g. "MILO ACTIV-GO 1KG", "COCA-COLA ORIGINAL 320ML". Read the barcode digits if visible. Only fill what you can see.',
        [...images(body.images), { type: 'text', text: `Pick the category from: ${(body.categories || []).join(' | ') || 'none (leave empty)'}` }],
        { name: 'item', description: 'The item card', input_schema: { type: 'object', properties: {
          name: { type: 'string' }, brand: { type: 'string' }, size: { type: 'string', description: 'e.g. 320ML, 1KG, 10S' }, barcode: { type: 'string' },
          category: { type: 'string' }, packOf: { type: 'number', description: 'units inside, if it is a multipack/carton' }, note: { type: 'string', description: 'anything the shop should check' } }, required: ['name'] } },
      )
      return reply({ ok: true, ...out })
    }

    if (job === 'clearance') {
      const out: any = await forcedTool(
        'You suggest clearance discounts for mini mart items that will expire soon. Aim to sell the stock before expiry while losing as little as possible: small discount if it sells fast enough to clear in time, bigger if not; never below cost unless it would otherwise be thrown away. Percent 0–70. Reason: one short line.',
        [{ type: 'text', text: JSON.stringify(body.rows || []).slice(0, 40000) }],
        { name: 'clearance', description: 'discount per row', input_schema: { type: 'object', properties: { rows: { type: 'array', items: { type: 'object', properties: { key: { type: 'string' }, percent: { type: 'number' }, reason: { type: 'string' } }, required: ['key', 'percent'] } } }, required: ['rows'] } },
      )
      return reply({ ok: true, rows: out.rows || [] })
    }

    if (job === 'headline') {
      const NAMES: Record<string, string> = { en: 'English', ms: 'Bahasa Melayu', zh: 'Simplified Chinese as used in Malaysia', ar: 'Modern Standard Arabic' }
      const langs: string[] = (body.langs || [body.lang || 'en']).filter((l: string) => NAMES[l])
      const props = Object.fromEntries(langs.map((l) => [l, { type: 'string', description: NAMES[l] }]))
      const out: any = await forcedTool(
        `You write headlines for a Malaysian mini mart's printed promotion posters. Very short (max 4 words; max 8 characters in Chinese), punchy, friendly, no emoji, no prices. Give each idea in every one of these languages, meaning the same thing: ${langs.map((l) => NAMES[l]).join(', ')}. Fit the occasion if one is given.`,
        [{ type: 'text', text: `Items: ${(body.items || []).slice(0, 12).join(', ')}\nDiscount: ${body.discount || ''}\nOccasion: ${body.occasion || 'none'}` }],
        { name: 'headlines', description: '5 ideas', input_schema: { type: 'object', properties: { options: { type: 'array', items: { type: 'object', properties: { texts: { type: 'object', properties: props, required: langs } }, required: ['texts'] } } }, required: ['options'] } },
      )
      return reply({ ok: true, options: out.options || [] })
    }

    if (job === 'explain') {
      const m = await claude({ system: `You comment on numbers for the owner of a small chain of mini marts in Malaysia. Use only the numbers given. 3–6 short bullet points: what stands out, what to check, one practical idea. ${body.lang === 'ms' ? 'Write in Bahasa Melayu.' : 'Write in simple English.'}`, max_tokens: 800, messages: [{ role: 'user', content: `${body.title || 'Numbers'}:\n${JSON.stringify(body.data).slice(0, 50000)}` }] })
      return reply({ ok: true, text: textOf(m) })
    }

    return reply({ ok: false, error: 'Unknown job' })
  } catch (e) {
    const msg = String((e as Error).message || e)
    if (msg === 'NO_KEY') return reply({ ok: false, error: 'The Claude key is not set in Supabase yet (Edge Functions → Secrets → ANTHROPIC_API_KEY)' })
    return reply({ ok: false, error: msg.slice(0, 400) })
  } finally {
    if (logOrg) await logUsage(logOrg, String(job), logAuth)
  }
}
Deno.serve((req) => usage.run({ i: 0, o: 0 }, () => serve(req)))
