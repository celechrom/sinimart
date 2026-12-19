// Shops
// the registered business (Sini Mart is only its trade mark); used when Settings holds none
export const LEGAL_NAME = 'Zia MJ Enterprise',
  LEGAL_SSM = '202503078116 (PG0568765-D)'

export const legalName = (s) => String(s?.companyName || '').trim() || LEGAL_NAME

export const legalSsm = (s) => String(s?.ssmNo || '').trim() || LEGAL_SSM

export const DEFAULT_STORES = [
  { id: 'st_1', name: 'Sini Mart Riana Green', address: '', phone: '' },
  { id: 'st_2', name: 'Sini Mart Seri Riana', address: '', phone: '' },
  { id: 'st_3', name: 'Sini Mart Hamilton', address: '', phone: '' },
]

export const ALL = 'all'

export const storeName = (db, id) => (id === ALL ? 'All shops' : db.stores.find((s) => s.id === id)?.name || '—')

export const userStores = (db, user) =>
  !user?.storeIds?.length ? db.stores : db.stores.filter((s) => user.storeIds.includes(s.id))
