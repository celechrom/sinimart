// Permissions
export const POS_PERMS = [
  ['acceptPayments', 'Take payments'],
  ['restrictedDiscounts', 'Give manager-only discounts'],
  ['changePrice', 'Change price in a sale'],
  ['voidSaved', 'Remove items from saved tickets'],
  ['viewAllReceipts', 'See all receipts (not only own)'],
  ['refunds', 'Give refunds'],
  ['reprint', 'Reprint / resend receipts'],
  ['shift', 'Open, close and view shifts'],
  ['receiveStock', 'Scan / receive stock (needs approval)'],
  ['transfers', 'Send and receive stock transfers between shops'],
  ['noSale', 'Open cash drawer without a sale'],
  ['labels', 'Print price tags'],
  ['viewCost', 'See item cost'],
  ['vouchers', 'Sell gift vouchers'],
  ['priceLevels', 'Choose a price level (e.g. wholesale) on a ticket'],
  ['training', 'Turn on training mode'],
  ['layout', 'Arrange the shelves on the sales screen'],
]

export const BO_PERMS = [
  ['reports', 'View sales reports'],
  ['items', 'Manage items & prices'],
  ['inventory', 'Manage inventory, purchase orders, transfers'],
  ['approveStock', 'Approve received stock'],
  ['viewCost', 'See item cost & profit'],
  ['customers', 'Manage customers & credit'],
  ['promotions', 'Manage promotions'],
  ['employees', 'Manage employees, roles & timecards'],
  ['settings', 'Change settings, shops, payment types, taxes'],
  ['expenses', 'Record expenses, see profit & loss'],
  ['ai', 'Use the AI assistant (ask, morning report)'],
  ['documents', 'Make quotations, invoices and bills'],
]

const allOn = (list) => Object.fromEntries(list.map(([k]) => [k, true]))

export const DEFAULT_ROLES = [
  {
    id: 'r_owner',
    name: 'Owner',
    fixed: true,
    pos: true,
    backOffice: true,
    posPerms: allOn(POS_PERMS),
    boPerms: allOn(BO_PERMS),
  },
  {
    id: 'r_manager',
    name: 'Manager',
    pos: true,
    backOffice: true,
    posPerms: allOn(POS_PERMS),
    boPerms: { ...allOn(BO_PERMS), employees: false, settings: false },
  },
  {
    id: 'r_cashier',
    name: 'Cashier',
    pos: true,
    backOffice: false,
    posPerms: {
      acceptPayments: true,
      reprint: true,
      shift: true,
      receiveStock: true,
      transfers: true,
      labels: true,
      vouchers: true,
    },
    boPerms: {},
  },
]

// auto-lock minutes: 'Never' only when someone chose it on purpose; old data with no choice locks after 5 min
export const lockMinutes = (st) => Number(st?.autoLockMin) || (st?.autoLockNeverOk ? 0 : 5)

export function roleOf(db, user) {
  return (
    db.roles?.find((r) => r.id === user?.roleId) || DEFAULT_ROLES.find((r) => r.id === user?.roleId) || DEFAULT_ROLES[2]
  )
}

// can(db, user, 'pos.refunds') / can(db, user, 'bo.reports')
export function can(db, user, perm) {
  if (!user) return false
  const r = roleOf(db, user)
  if (r.fixed) return true
  const [area, key] = perm.split('.')
  if (area === 'pos') return !!(r.pos && r.posPerms?.[key])
  if (area === 'bo') return !!(r.backOffice && r.boPerms?.[key])
  return false
}

export const canBackOffice = (db, user) => !!roleOf(db, user).backOffice

// cashiers never see the Back Office button on the POS (they have Item list and Receive stock on the POS itself)
export const isCashierRole = (db, user) => {
  const r = roleOf(db, user)
  return !r.fixed && (r.id === 'r_cashier' || /cashier|juruwang/i.test(r.name || ''))
}

export const posBackOffice = (db, user) => canBackOffice(db, user) && !isCashierRole(db, user)
