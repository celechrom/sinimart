// Practice data (made-up items, customers, staff PINs 1234/2222/1111 and 45 days of sales).
// Only included in test builds (`npm run build:demo`); the real app starts empty.
import { uid, r2, roundCash, startOfDay, addDays } from './format'
// (the practice shop comes with a few real-looking sales)
import { calcTicket, buildReceipt } from '../sales/ticket'
import { migrateMulti } from './data'

function rng(seed) {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

export function demoDb() {
  const cats = [
    { id: 'c_drink', name: 'Drinks', color: '#1e88e5' },
    { id: 'c_snack', name: 'Snacks', color: '#ff7518' },
    { id: 'c_grocery', name: 'Groceries', color: '#43a047' },
    { id: 'c_dairy', name: 'Dairy & Bakery', color: '#fdd835' },
    { id: 'c_house', name: 'Household', color: '#8e24aa' },
    { id: 'c_care', name: 'Personal Care', color: '#d81b60' },
    { id: 'c_fresh', name: 'Fresh (by weight)', color: '#7cb342' },
  ]
  const I = (id, name, categoryId, price, cost, stock, barcode, extra = {}) => ({
    id,
    name,
    categoryId,
    price,
    cost,
    sku: id.toUpperCase().replace('I_', 'SM-'),
    barcode,
    trackStock: true,
    stock,
    lowStock: 10,
    soldBy: 'each',
    taxIds: [],
    color: null,
    available: true,
    ...extra,
  })
  const items = [
    I('i_1001', 'Mineral Water 1.5L', 'c_drink', 1.9, 1.1, 120, '9556001000011'),
    I('i_1002', 'Cola Can 320ml', 'c_drink', 2.5, 1.5, 96, '9556001000028'),
    I('i_1003', 'Isotonic Drink 500ml', 'c_drink', 2.8, 1.7, 80, '9556001000035'),
    I('i_1004', 'Iced Lemon Tea 450ml', 'c_drink', 2.6, 1.5, 60, '9556001000042'),
    I('i_1005', 'Chocolate Malt 1kg', 'c_drink', 21.9, 17.2, 24, '9556001000059'),
    I('i_1006', '3-in-1 Coffee 20s', 'c_drink', 13.5, 10.1, 30, '9556001000066'),
    I('i_1007', 'Instant Noodles Curry 5s', 'c_snack', 5.4, 4.0, 70, '9556001000073'),
    I('i_1008', 'Potato Chips 60g', 'c_snack', 3.5, 2.2, 55, '9556001000080'),
    I('i_1009', 'Chocolate Bar', 'c_snack', 2.9, 1.8, 8, '9556001000097'),
    I('i_1010', 'Cream Crackers 400g', 'c_snack', 6.2, 4.6, 40, '9556001000103'),
    I('i_1011', 'Peanuts 150g', 'c_snack', 4.5, 3.0, 35, '9556001000110'),
    I('i_1012', 'Rice 5kg', 'c_grocery', 18.9, 15.5, 25, '9556001000127'),
    I('i_1013', 'Cooking Oil 2kg', 'c_grocery', 13.4, 11.2, 18, '9556001000134'),
    I('i_1014', 'Sugar 1kg', 'c_grocery', 2.85, 2.5, 6, '9556001000141'),
    I('i_1015', 'Wheat Flour 1kg', 'c_grocery', 2.7, 2.1, 22, '9556001000158'),
    I('i_1016', 'Soy Sauce 640ml', 'c_grocery', 5.9, 4.1, 20, '9556001000165'),
    I('i_1017', 'Eggs Grade A (10s)', 'c_dairy', 5.2, 4.3, 30, '9556001000172'),
    I('i_1018', 'White Bread 600g', 'c_dairy', 4.4, 3.4, 15, '9556001000189'),
    I('i_1019', 'Fresh Milk 1L', 'c_dairy', 7.9, 6.0, 20, '9556001000196'),
    I('i_1020', 'Butter 250g', 'c_dairy', 11.5, 9.0, 4, '9556001000202'),
    I('i_1021', 'Dish Soap 900ml', 'c_house', 6.5, 4.4, 26, '9556001000219'),
    I('i_1022', 'Laundry Powder 2kg', 'c_house', 17.9, 13.5, 14, '9556001000226'),
    I('i_1023', 'Facial Tissue 4x', 'c_house', 9.9, 7.0, 28, '9556001000233'),
    I('i_1024', 'Toothpaste 175g', 'c_care', 7.2, 5.0, 22, '9556001000240'),
    I('i_1025', 'Shampoo 400ml', 'c_care', 14.9, 10.8, 12, '9556001000257'),
    I('i_1026', 'Bath Soap 3x', 'c_care', 5.5, 3.6, 18, '9556001000264'),
    I('i_1027', 'Bananas', 'c_fresh', 5.0, 3.2, 40, '2100001000003', { soldBy: 'weight' }),
    I('i_1028', 'Onions', 'c_fresh', 6.0, 4.0, 30, '2100002000002', { soldBy: 'weight' }),
    I('i_1029', 'Plastic Bag', 'c_house', 0.2, 0.05, 0, '', { trackStock: false }),
    I('i_1030', 'Top-up / Misc', 'c_house', null, 0, 0, '', { trackStock: false }),
  ]
  const taxes = []
  const suppliers = [
    { id: 'sp_1', name: 'Borneo Wholesale Sdn Bhd', phone: '', note: '' },
    { id: 'sp_2', name: 'Kedai Runcit Supplies', phone: '', note: '' },
  ]
  const discounts = [
    { id: 'd_5', name: 'Member 5%', type: 'percent', value: 5 },
    { id: 'd_10', name: 'Promo 10%', type: 'percent', value: 10 },
    { id: 'd_rm1', name: 'RM1 off', type: 'amount', value: 1 },
  ]
  const employees = [
    { id: 'e_owner', name: 'Owner', pin: '1234', role: 'owner' },
    { id: 'e_manager', name: 'Manager', pin: '2222', role: 'manager' },
    { id: 'e_cashier', name: 'Cashier 1', pin: '1111', role: 'cashier' },
  ]
  const customers = [
    {
      id: 'cu_1',
      name: 'Aisyah Rahman',
      phone: '012-3456789',
      email: '',
      points: 42,
      visits: 0,
      spent: 0,
      note: '',
      createdAt: Date.now(),
    },
    {
      id: 'cu_2',
      name: 'Tan Wei Ming',
      phone: '017-2223344',
      email: '',
      points: 15,
      visits: 0,
      spent: 0,
      note: '',
      createdAt: Date.now(),
    },
    {
      id: 'cu_3',
      name: 'Ravi Kumar',
      phone: '019-8877665',
      email: '',
      points: 0,
      visits: 0,
      spent: 0,
      note: '',
      createdAt: Date.now(),
    },
  ]
  const db = {
    settings: {
      storeName: 'Sini Mart',
      address: 'Your store address here',
      phone: '',
      currency: 'RM',
      receiptHeader: 'Thank you for shopping with us!',
      receiptFooter: 'Goods sold are not returnable without receipt.',
      cashRounding: 0.05,
      loyaltyEnabled: true,
      loyaltyPercent: 1,
      pointValue: 0.01,
      paymentTypes: ['Cash', 'Card', 'DuitNow QR', 'E-wallet'],
      openTicketsEnabled: true,
      predefinedTickets: ['Counter 1', 'Counter 2', 'Delivery', 'Phone order'],
      requireShift: false,
      shiftRuleV2: true,
      onceManagerDocs: true, // (a new shop needs none of the once-only steps)
      cashNeedsShift: false,
      nextReceiptNo: 1,
      darkMode: false,
      demo: true,
    },
    categories: cats,
    items,
    taxes,
    discounts,
    employees,
    customers,
    suppliers,
    receipts: [],
    openTickets: [],
    shifts: [],
    stockMoves: [],
    receivings: [],
    ocrAliases: {},
  }
  migrateMulti(db)
  // demo stock in the other two shops
  db.items.forEach((i, k) => {
    if (i.trackStock) {
      const s1 = i.stockBy.st_1
      i.stockBy.st_2 = Math.round(s1 * (0.5 + (k % 5) / 10))
      i.stockBy.st_3 = Math.round(s1 * (0.3 + (k % 3) / 10))
    }
  })
  seedSales(db)
  return db
}

function seedSales(db) {
  const rand = rng(20261129)
  const today = startOfDay(new Date())
  const sellable = db.items.filter((i) => i.price != null)
  let no = 1
  for (let d = 45; d >= 1; d--) {
    const day = addDays(today, -d)
    const weekend = [0, 6].includes(day.getDay())
    const n = Math.floor((weekend ? 22 : 14) + rand() * 12)
    for (let k = 0; k < n; k++) {
      const hour = 8 + Math.floor(Math.pow(rand(), 0.8) * 14)
      const when = new Date(day)
      when.setHours(hour, Math.floor(rand() * 60))
      const cnt = 1 + Math.floor(rand() * 4)
      const lines = []
      for (let j = 0; j < cnt; j++) {
        const it = sellable[Math.floor(rand() * sellable.length)]
        if (lines.find((l) => l.itemId === it.id)) continue
        const qty = it.soldBy === 'weight' ? r2(0.3 + rand() * 1.5) : 1 + Math.floor(rand() * 2)
        lines.push({
          key: uid(),
          itemId: it.id,
          name: it.name,
          price: it.price,
          cost: it.cost,
          qty,
          discountIds: [],
          taxIds: [],
        })
      }
      const discountIds = rand() < 0.08 ? ['d_5'] : []
      const customerId = rand() < 0.15 ? db.customers[Math.floor(rand() * db.customers.length)].id : null
      const t = calcTicket({ lines, discountIds }, db)
      const type = rand() < 0.55 ? 'Cash' : rand() < 0.6 ? 'DuitNow QR' : 'Card'
      const total = type === 'Cash' ? roundCash(t.total, 0.05) : t.total
      db.receipts.push(
        buildReceipt({
          no: no++,
          date: when.getTime(),
          lines: t.lines,
          calc: t,
          discountIds,
          customerId,
          employeeId: rand() < 0.7 ? 'e_cashier' : 'e_owner',
          payments: [{ type, amount: total }],
          rounding: r2(total - t.total),
          change: 0,
          pointsEarned: 0,
          pointsRedeemed: 0,
          storeId: rand() < 0.45 ? 'st_1' : rand() < 0.6 ? 'st_2' : 'st_3',
        }),
      )
      if (customerId) {
        const c = db.customers.find((x) => x.id === customerId)
        c.visits++
        c.spent = r2(c.spent + total)
      }
    }
  }
  db.settings.nextReceiptNo = no
}
