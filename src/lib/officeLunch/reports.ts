// Office Lunch kitchen sheet, delivery run, collections, labels, CSV and sales figures, built from the frozen
// copies saved with each order (so later menu edits never change what the kitchen sees).
import { mondayOf } from './logic.ts'

export interface ReportDiner { seat_no: number; diner_name: string }
export interface ReportMeal {
  meal_type: string; meal_name: string; main_dish_name: string; main_portion: string | null; menu_title: string; rotation_week: number | null
  sides: { role: string; name: string; portion: string | null; allergens: string[] }[]; allergens: string[]
  quantity: number; unit_price_pence: number; line_total_pence: number; ol_order_diners: ReportDiner[]
}
export interface ReportOrder {
  id: string; order_number: string; status: string; payment_status: string; is_test: boolean; fulfilment: 'delivery' | 'collection'
  scheduled_date: string; slot_start: string; slot_end: string; customer_name: string; customer_phone: string; customer_email: string
  address_line1: string | null; address_line2: string | null; city: string | null; postcode: string | null
  delivery_instructions: string | null; order_notes: string | null; total_pence: number; amount_paid_pence: number; delivery_fee_pence: number
  checkout: { reference: string; business_name: string | null; collection_notes: string | null; payment_choice: string } | null
  meals: ReportMeal[]
}

/** Orders that go ahead (paid or not). */
export const GOING_AHEAD = ['confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery', 'completed']

export function splitOrders(orders: ReportOrder[]) {
  const going = (o: ReportOrder) => GOING_AHEAD.includes(o.status)
  return {
    counted: orders.filter((o) => !o.is_test && going(o)),
    excluded: orders.filter((o) => !o.is_test && !going(o)),
    tests: orders.filter((o) => o.is_test),
  }
}

export const owed = (o: Pick<ReportOrder, 'total_pence' | 'amount_paid_pence'>) => Math.max(0, o.total_pence - o.amount_paid_pence)
const money = (p: number) => `£${(p / 100).toFixed(2)}`
export function paymentLine(o: ReportOrder): string {
  const how = o.checkout?.payment_choice === 'pay_on_delivery' ? 'Pay on Delivery' : o.checkout?.payment_choice === 'pay_on_collection' ? 'Pay on Collection' : 'Card'
  if (!GOING_AHEAD.includes(o.status)) return `${how} · nothing to collect`
  const due = owed(o)
  // Pay later stays due until staff record the money.
  return due === 0 ? `${how} · Paid` : `${how} · Collect ${money(due)} ${o.fulfilment === 'delivery' ? 'on delivery' : 'at collection'}`
}

/** "150.00 g" → { amount: 150, unit: 'g' } */
export function parsePortion(p: string | null): { amount: number; unit: string } | null {
  const m = (p ?? '').trim().match(/^([\d.]+)\s+(\S+)$/)
  return m ? { amount: Number(m[1]), unit: m[2] } : null
}
export function portionTotal(p: string | null, qty: number): string | null {
  const x = parsePortion(p)
  if (!x) return null
  const total = Math.round(x.amount * qty * 100) / 100
  if (x.unit === 'g' && total >= 1000) return `${(total / 1000).toFixed(2).replace(/\.?0+$/, '')} kg`
  if (x.unit === 'ml' && total >= 1000) return `${(total / 1000).toFixed(2).replace(/\.?0+$/, '')} litres`
  const unit = x.unit === 'piece' ? (total === 1 ? 'piece' : 'pieces') : x.unit === 'serving' ? (total === 1 ? 'serving' : 'servings') : x.unit
  return `${Number.isInteger(total) ? total : total.toFixed(2)} ${unit}`
}
export const portionLabel = (p: string | null) => { const x = parsePortion(p); return x ? `${Number.isInteger(x.amount) ? x.amount : x.amount} ${x.unit}` : 'portion not set' }

const ALLERGY_WORDS = /allerg|intoleran|coeliac|celiac|gluten|nut|dairy|lactose|vegan|halal|sesame|shellfish|egg/i

export function kitchenReport(counted: ReportOrder[]) {
  const meals = counted.flatMap((o) => o.meals)
  const byMain = new Map<string, { meal_type: string; meal_name: string; main_dish_name: string; portion: string | null; quantity: number }>()
  const sides = new Map<string, { role: string; name: string; portion: string | null; quantity: number }>()
  for (const m of meals) {
    const k = `${m.meal_type}|${m.main_dish_name}|${m.main_portion}`
    const cur = byMain.get(k) ?? { meal_type: m.meal_type, meal_name: m.meal_name, main_dish_name: m.main_dish_name, portion: m.main_portion, quantity: 0 }
    cur.quantity += m.quantity; byMain.set(k, cur)
    for (const s of m.sides ?? []) {
      const sk = `${s.role}|${s.name}|${s.portion}`
      const sc = sides.get(sk) ?? { role: s.role, name: s.name, portion: s.portion, quantity: 0 }
      sc.quantity += m.quantity; sides.set(sk, sc)
    }
  }
  const order = ['vegetarian', 'chicken', 'fish', 'beef']
  const roleOrder = ['rice', 'vegetable_1', 'vegetable_2', 'dessert']
  const notes = counted.flatMap((o) => [o.delivery_instructions, o.order_notes, o.checkout?.collection_notes].filter((n): n is string => !!n && ALLERGY_WORDS.test(n)).map((n) => ({ order_number: o.order_number, name: o.checkout?.business_name ?? o.customer_name, note: n })))
  return {
    totals: { orders: counted.length, meals: meals.reduce((a, m) => a + m.quantity, 0), delivery: counted.filter((o) => o.fulfilment === 'delivery').length, collection: counted.filter((o) => o.fulfilment === 'collection').length },
    menus: [...new Set(meals.map((m) => `${m.menu_title}${m.rotation_week ? ` · Week ${m.rotation_week}` : ''}`))],
    mains: [...byMain.values()].sort((a, b) => order.indexOf(a.meal_type) - order.indexOf(b.meal_type) || a.main_dish_name.localeCompare(b.main_dish_name)),
    sides: [...sides.values()].sort((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role)),
    allergens: [...new Set(meals.flatMap((m) => [...m.allergens, ...(m.sides ?? []).flatMap((s) => s.allergens ?? [])]))].sort(),
    allergyNotes: notes,
  }
}

/** "Sarah – Chicken, John – Beef, 2 × Vegetarian unnamed" */
export function mealsWithNames(o: ReportOrder): string {
  const parts: string[] = []
  for (const m of o.meals) {
    const named = (m.ol_order_diners ?? []).filter((d) => d.diner_name.trim()).sort((a, b) => a.seat_no - b.seat_no)
    for (const d of named) parts.push(`${d.diner_name} – ${m.meal_name}`)
    const unnamed = m.quantity - named.length
    if (unnamed > 0) parts.push(`${unnamed} × ${m.meal_name}${named.length ? ' unnamed' : ''}`)
  }
  return parts.join(', ')
}

export function groupByWindow(orders: ReportOrder[], kind: 'delivery' | 'collection') {
  const m = new Map<string, ReportOrder[]>()
  for (const o of orders.filter((x) => x.fulfilment === kind).sort((a, b) => a.slot_start.localeCompare(b.slot_start) || a.order_number.localeCompare(b.order_number))) {
    const k = `${o.slot_start.slice(0, 5)}–${o.slot_end.slice(0, 5)}`
    m.set(k, [...(m.get(k) ?? []), o])
  }
  return [...m.entries()].map(([window, list]) => ({ window, orders: list, meals: list.reduce((a, o) => a + o.meals.reduce((x, y) => x + y.quantity, 0), 0) }))
}

export interface Label { name: string; meal: string; main: string; date: string; order_number: string; fulfilment: string; allergens: string[]; test: boolean }
export function labels(orders: ReportOrder[]): Label[] {
  const out: Label[] = []
  for (const o of orders) for (const m of o.meals) {
    const names = new Map((m.ol_order_diners ?? []).map((d) => [d.seat_no, d.diner_name]))
    for (let i = 1; i <= m.quantity; i++) out.push({ name: names.get(i) ?? '', meal: m.meal_name, main: m.main_dish_name, date: o.scheduled_date, order_number: o.order_number, fulfilment: o.fulfilment === 'delivery' ? (o.checkout?.business_name ?? 'Delivery') : `Collection · ${o.customer_name}`, allergens: [...new Set([...m.allergens, ...(m.sides ?? []).flatMap((s) => s.allergens ?? [])])], test: o.is_test })
  }
  return out
}

const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
export function ordersCsv(orders: ReportOrder[]): string {
  const head = ['Date', 'Order', 'Checkout', 'Test', 'Status', 'Fulfilment', 'Time', 'Business', 'Customer', 'Phone', 'Address', 'Postcode', 'Meal', 'Main dish', 'Quantity', 'Names', 'Unit price', 'Line total', 'Delivery fee', 'Order total', 'Payment', 'Instructions']
  const rows = orders.flatMap((o) => o.meals.map((m) => [
    o.scheduled_date, o.order_number, o.checkout?.reference ?? '', o.is_test ? 'TEST' : '', o.status, o.fulfilment, `${o.slot_start.slice(0, 5)}-${o.slot_end.slice(0, 5)}`,
    o.checkout?.business_name ?? '', o.customer_name, o.customer_phone, [o.address_line1, o.address_line2, o.city].filter(Boolean).join(', '), o.postcode ?? '',
    m.meal_name, m.main_dish_name, m.quantity, (m.ol_order_diners ?? []).sort((a, b) => a.seat_no - b.seat_no).map((d) => d.diner_name).join('; '),
    (m.unit_price_pence / 100).toFixed(2), (m.line_total_pence / 100).toFixed(2), (o.delivery_fee_pence / 100).toFixed(2), (o.total_pence / 100).toFixed(2), paymentLine(o),
    [o.delivery_instructions, o.checkout?.collection_notes, o.order_notes].filter(Boolean).join(' | '),
  ].map(esc).join(',')))
  return [head.join(','), ...rows].join('\n')
}

// ---------- Sales (Office Lunch only; existing sales reports are not changed) ----------
export interface SalesOrder { id: string; scheduled_date: string; status: string; is_test: boolean; total_pence: number; delivery_fee_pence: number; amount_paid_pence: number; meals: { meal_type: string; meal_name: string; quantity: number; line_total_pence: number }[]; payments: { amount_pence: number; status: string; kind: string | null }[] }

export function salesSummary(orders: SalesOrder[]) {
  const genuine = orders.filter((o) => !o.is_test)
  const live = genuine.filter((o) => GOING_AHEAD.includes(o.status))
  const lost = genuine.filter((o) => ['cancelled', 'refund_pending', 'refunded'].includes(o.status))
  const add = <K extends string>(m: Map<K, { orders: number; meals: number; revenue: number }>, k: K, meals: number, revenue: number, orders = 1) => {
    const c = m.get(k) ?? { orders: 0, meals: 0, revenue: 0 }; c.orders += orders; c.meals += meals; c.revenue += revenue; m.set(k, c)
  }
  const byDay = new Map<string, { orders: number; meals: number; revenue: number }>()
  const byWeek = new Map<string, { orders: number; meals: number; revenue: number }>()
  const byType = new Map<string, { orders: number; meals: number; revenue: number }>()
  for (const o of live) {
    const meals = o.meals.reduce((a, m) => a + m.quantity, 0)
    add(byDay, o.scheduled_date, meals, o.total_pence)
    add(byWeek, mondayOf(o.scheduled_date), meals, o.total_pence)
    for (const m of o.meals) add(byType, m.meal_name, m.quantity, m.line_total_pence, 0)
  }
  const received = live.reduce((a, o) => a + o.payments.filter((p) => p.status === 'succeeded').reduce((x, p) => x + p.amount_pence, 0), 0)
  return {
    orders: live.length, meals: live.reduce((a, o) => a + o.meals.reduce((x, m) => x + m.quantity, 0), 0),
    revenue: live.reduce((a, o) => a + o.total_pence, 0), food: live.reduce((a, o) => a + o.total_pence - o.delivery_fee_pence, 0), fees: live.reduce((a, o) => a + o.delivery_fee_pence, 0),
    received, outstanding: live.reduce((a, o) => a + owed(o), 0),
    cancelled: { orders: lost.length, value: lost.reduce((a, o) => a + o.total_pence, 0) },
    testsExcluded: orders.length - genuine.length,
    byDay: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ key: k, ...v })),
    byWeek: [...byWeek.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ key: k, ...v })),
    byType: [...byType.entries()].map(([k, v]) => ({ key: k, ...v })).sort((a, b) => b.meals - a.meals),
  }
}
