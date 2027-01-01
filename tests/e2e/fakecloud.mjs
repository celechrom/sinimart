// A stand-in for the Supabase client in the browser tests (makeClient uses window.__SM_TEST_CLIENT). Pass it to
// context.addInitScript. The cloud's other-shop history comes from localStorage 'test-cloud-history' (rows as the
// docs table gives them).
// The owner's one account and its password, what reached the cloud, and every sign-out asked for. This device is
// already connected to the cloud, from the POS at Riana Green (st_1).
export function fakeCloud() {
  const S = (window.__cloud = {
    session: { access_token: 'a' },
    password: 'owner-pass-1',
    sent: [],
    signOuts: [],
    listeners: new Set(),
    asked: [],
  })
  if (!localStorage.getItem('sinimart-cloud'))
    localStorage.setItem(
      'sinimart-cloud',
      JSON.stringify({
        url: 'https://example.supabase.co',
        key: 'k',
        email: 'owner@sinimart.test',
        orgId: 'org1',
        orgName: 'Sini Mart',
        device: 'TT1',
        retentionDays: 90,
        posStore: 'st_1',
        lastPull: new Date().toISOString(),
        damagedSent: true,
      }),
    )
  const refused = { code: '42501', message: 'permission denied for table docs' }
  // every read finds nothing new, except the fill-in of other shops' history (.in('coll', …).neq('store_id', shop))
  const query = () => {
    const calls = []
    const answer = () => {
      if (!S.session) return { data: null, error: refused }
      // downloading everything to a device (downloadAll): the rows of localStorage 'test-cloud-docs'
      const all = calls.find((c) => c[0] === 'range')
      if (all && calls.some((c) => c[0] === 'or'))
        return { data: all[1] > 0 ? [] : JSON.parse(localStorage.getItem('test-cloud-docs') || '[]'), error: null }
      const neq = calls.find((c) => c[0] === 'neq')
      if (!calls.some((c) => c[0] === 'in') || !neq) return { data: [], error: null }
      S.asked.push(calls)
      const range = calls.find((c) => c[0] === 'range')
      const history = JSON.parse(localStorage.getItem('test-cloud-history') || '[]') // read when asked: tests may set it after the page started
      return { data: range && range[1] > 0 ? [] : history.filter((r) => r.data.storeId !== neq[2]), error: null }
    }
    const q = new Proxy(
      {},
      {
        get: (_, k) =>
          k === 'then'
            ? (ok, no) => Promise.resolve(answer()).then(ok, no)
            : (...a) => {
                calls.push([k, ...a])
                return q
              },
      },
    )
    return q
  }
  window.__SM_TEST_CLIENT = () => ({
    auth: {
      getSession: async () => ({ data: { session: S.session } }),
      signInWithPassword: async ({ password }) => {
        if (password !== S.password) return { data: {}, error: { message: 'Invalid login credentials' } }
        S.session = { access_token: 'b' }
        return { data: { session: S.session }, error: null }
      },
      signOut: async (o) => {
        S.signOuts.push(o || {})
        S.session = null
        return { error: null }
      },
      onAuthStateChange: (cb) => {
        S.listeners.add(cb)
        return { data: { subscription: { unsubscribe: () => S.listeners.delete(cb) } } }
      },
    },
    from: () => ({
      upsert: async (rows) => (S.session ? (S.sent.push(...rows), { error: null }) : { error: refused }),
      select: () => query(),
    }),
    rpc: async () =>
      S.session ? { data: [{ id: 'org1', name: 'Sini Mart' }], error: null } : { data: null, error: refused },
    channel: () => {
      const ch = { on: () => ch, subscribe: () => ch }
      return ch
    },
    removeChannel() {},
  })
}
