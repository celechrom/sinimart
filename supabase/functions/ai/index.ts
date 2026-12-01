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

const SB_URL = Deno.env.get('SUPABASE_URL') ?? 'https://pspmhzseebgskmmxdvkh.supabase.co'
// the public (publishable) key — the same one the app uses
const SB_KEY = Deno.env.get('SB_PUBLIC_KEY') ?? 'sb_publishable_wDts5Dor3ya0Mv0s1aN38A_A9Rfnf_g'
const AI_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const MODEL = Deno.env.get('AI_MODEL') ?? 'claude-sonnet-5-5'
const TZ_MS = 8 * 3600000 // Malaysia, no daylight saving
const DAY = 86400000

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ---------------- database (as the signed-in user, or with the schedule token) ----------------
async function rpc(fn: string, args: Record<string, unknown>, auth?: string | null) {
  const h: Record<string, string> = { apikey: SB_KEY, 'Content-Type': 'application/json' }
  if (auth) h.Authorization = auth
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: h, body: JSON.stringify(args) })
  const t = await r.text()
  if (!r.ok) throw new Error(`${fn}: ${t.slice(0, 300)}`)
  return t ? JSON.parse(t) : null
}
async function rest(path: string, auth: string) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, { headers: { apikey: SB_KEY, Authorization: auth } })
  const t = await r.text()
  if (!r.ok) throw new Error(t.slice(0, 300))
  return JSON.parse(t)
}

// ---------------- Claude ----------------
async function claude(body: Record<string, unknown>) {
  if (!AI_KEY) throw new Error('NO_KEY')
  for (let attempt = 0; ; attempt++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': AI_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 4000, ...body }),
    })
    const j = await r.json().catch(() => ({}))
    if (r.ok) return j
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
    }).then((r) => r.json())
    const j = await send(true)
    if (!j.ok) { const k = await send(false); if (!k.ok) throw new Error('Telegram: ' + (k.description || 'refused')) }
  }
}
async function sendWhatsApp(wa: any, text: string) {
  const parts = chunks(text, 1200)
  for (let i = 0; i < parts.length; i++) {
    const u = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(wa.phone)}&apikey=${encodeURIComponent(wa.apikey)}&text=${encodeURIComponent(parts[i])}`
    const r = await fetch(u); const t = await r.text()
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
  rest.stores = (rest.stores || []).map(({ id, ...s }: any) => s)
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

// ---------------- main ----------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  let body: any = {}
  try { body = await req.json() } catch { /* */ }
  const job = body.job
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
        done.push({ org, ...(await sendAll(data.settings, `🌅 *${data.settings.storeName || 'Sini Mart'}* — ${ymd(from)}\n\n${text}`)) })
      }
      return reply({ ok: true, done })
    }

    // ----- everything else: the signed-in owner/device of a business -----
    const auth = req.headers.get('authorization') || ''
    if (!/^Bearer\s+ey/i.test(auth)) return reply({ ok: false, error: 'Sign in to the cloud on this device first' })
    const me = await rpc('my_org', {}, auth).catch(() => null)
    const org = Array.isArray(me) ? me[0]?.id : me?.id
    if (!org) return reply({ ok: false, error: 'This sign-in is not part of a business yet' })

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
  }
})
