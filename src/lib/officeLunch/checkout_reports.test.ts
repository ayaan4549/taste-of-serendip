import { test } from 'node:test'
import assert from 'node:assert/strict'
import { basketSignature, buildRequest, checkoutProblems, checkoutTotals, emptyForm, priceBasket, windowsFor, type WindowOption } from './checkout.ts'
import { groupByWindow, kitchenReport, labels, mealsWithNames, ordersCsv, paymentLine, portionTotal, salesSummary, splitOrders, type ReportOrder, type SalesOrder } from './reports.ts'
import type { PublicDay } from './types.ts'

const W: WindowOption[] = [
  { id: 'd1', kind: 'delivery', start: '11:30', end: '12:30', weekdays: [1, 2, 3, 4, 5] },
  { id: 'd2', kind: 'delivery', start: '12:30', end: '13:00', weekdays: [1] },
  { id: 'c1', kind: 'collection', start: '12:00', end: '12:30', weekdays: [1, 2, 3, 4, 5] },
]
const day = (date: string, status: PublicDay['status'] = 'open', soldOut = false): PublicDay => ({ date, status, deadline: '2026-12-07T17:00:00Z', rotation_week: 2, menu: { title: 'Menu', description: null, photo_path: null, dishes: [],
  meals: [{ meal_type: 'chicken', name: 'Chicken', main_dish: 'Main', description: null, price_pence: 949, allergens: [], halal_note: null, sold_out: soldOut }, { meal_type: 'beef', name: 'Beef', main_dish: 'Main', description: null, price_pence: 999, allergens: [], halal_note: null, sold_out: false }] } })

test('checkout: windows filtered by fulfilment and weekday', () => {
  assert.deepEqual(windowsFor('2026-12-14', 'delivery', W).map((w) => w.id), ['d1', 'd2'])   // Monday
  assert.deepEqual(windowsFor('2026-12-15', 'delivery', W).map((w) => w.id), ['d1'])
  assert.deepEqual(windowsFor('2026-12-15', 'collection', W).map((w) => w.id), ['c1'])
})

test('checkout: basket repriced from the current menu; closed, sold-out and withdrawn meals removed with a reason', () => {
  const { priced, problems } = priceBasket({ '2026-12-08': { chicken: { quantity: 2, names: [] } }, '2026-12-07': { beef: { quantity: 1, names: [] } }, '2026-12-09': { chicken: { quantity: 1, names: [] }, beef: { quantity: 1, names: [] } }, '2026-12-10': { fish: { quantity: 1, names: [] } } },
    [day('2026-12-07', 'ordering_closed'), day('2026-12-08'), day('2026-12-09', 'open', true), day('2026-12-10')])
  assert.deepEqual(priced.map((d) => d.date), ['2026-12-08', '2026-12-09'])
  assert.equal(priced[0].meals[0].unit_price_pence, 949)
  assert.equal(priced[1].meals.length, 1)
  assert.equal(problems.length, 3)
})

test('checkout: totals with a delivery fee per day; collection has none', () => {
  const days = [{ date: 'a', meals: [{ meal_type: 'chicken' as const, quantity: 2, unit_price_pence: 949, names: [] }] }, { date: 'b', meals: [{ meal_type: 'beef' as const, quantity: 3, unit_price_pence: 999, names: [] }] }]
  const zone = { postcode: 'G2 4AB', deliverable: true, fee_pence: 300, minimum_type: 'meals' as const, minimum_amount: 3 }
  assert.equal(checkoutTotals(days, 'delivery', zone).total, 1898 + 300 + 2997 + 300)
  assert.equal(checkoutTotals(days, 'collection', zone).total, 1898 + 2997)
})

test('checkout: problems listed before sending (fields, postcode, per-day minimum, windows)', () => {
  const days = [{ date: '2026-12-15', meals: [{ meal_type: 'chicken' as const, quantity: 2, unit_price_pence: 949, names: [] }] }]
  const f = { ...emptyForm(), fulfilment: 'delivery' as const, name: 'A', email: 'a@b.co', phone: '0712345678', business: 'Acme', line1: '1 Rd', postcode: 'g2 4ab' }
  const zone = { postcode: 'G2 4AB', deliverable: true, fee_pence: 300, minimum_type: 'meals' as const, minimum_amount: 3 }
  const p = checkoutProblems(f, days, W, zone, { delivery: true, collection: true })
  assert.ok(p.some((x) => x.includes('at least 3 meals')))
  assert.ok(p.some((x) => x.includes('Choose a delivery time')))
  assert.deepEqual(checkoutProblems({ ...f, windows: { '2026-12-15': 'd1' } }, [{ ...days[0], meals: [{ ...days[0].meals[0], quantity: 3 }] }], W, zone, { delivery: true, collection: true }), [])
  assert.ok(checkoutProblems({ ...f, postcode: 'G3 1AA' }, days, W, zone, { delivery: true, collection: true }).includes('Check the delivery postcode.'))
  assert.ok(checkoutProblems(f, days, W, { postcode: 'G2 4AB', deliverable: false, message: 'Not here' }, { delivery: true, collection: true }).includes('Not here'))
  assert.ok(checkoutProblems({ ...f, fulfilment: 'delivery' }, days, W, zone, { delivery: false, collection: true }).includes('Delivery is not available.'))
})

test('checkout: request never carries prices or account ids; signature changes with the basket', () => {
  const f = { ...emptyForm(), fulfilment: 'collection' as const, name: ' A ', email: 'a@b.co', phone: '0712345678', windows: { '2026-12-15': 'c1' } }
  const days = [{ date: '2026-12-15', meals: [{ meal_type: 'chicken' as const, quantity: 2, unit_price_pence: 949, names: ['Sarah ', ''] }] }]
  const r = buildRequest(f, days, 1898, 'ol-key')
  const s = JSON.stringify(r)
  assert.ok(!s.includes('unit_price') && !s.includes('user_id') && !s.includes('is_test'))
  assert.equal(r.payment_choice, 'pay_on_collection')
  assert.deepEqual(r.days[0].meals[0].names, ['Sarah', ''])
  assert.equal((buildRequest(f, days, 1898, 'k', { test: true }) as Record<string, unknown>).test, true)
  assert.notEqual(basketSignature(f, days), basketSignature(f, [{ ...days[0], meals: [{ ...days[0].meals[0], quantity: 3 }] }]))
  assert.equal(basketSignature(f, days), basketSignature({ ...f, name: 'changed name' }, days))
})

const meal = (type: string, name: string, qty: number, diners: [number, string][] = []) => ({ meal_type: type, meal_name: name, main_dish_name: `Main ${name}`, main_portion: '150.00 g', menu_title: 'Menu A', rotation_week: 2,
  sides: [{ role: 'rice', name: 'Rice', portion: '200.00 g', allergens: [] }, { role: 'dessert', name: 'Dessert', portion: '1.00 piece', allergens: ['Eggs'] }], allergens: ['Mustard'], quantity: qty, unit_price_pence: 949, line_total_pence: 949 * qty,
  ol_order_diners: diners.map(([seat_no, diner_name]) => ({ seat_no, diner_name })) })
const order = (n: string, extra: Partial<ReportOrder> = {}): ReportOrder => ({ id: n, order_number: n, status: 'confirmed', payment_status: 'unpaid', is_test: false, fulfilment: 'delivery', scheduled_date: '2026-12-08', slot_start: '11:30:00', slot_end: '12:30:00',
  customer_name: 'Ann', customer_phone: '07', customer_email: 'a@b.co', address_line1: '1 Rd', address_line2: null, city: 'Glasgow', postcode: 'G2 4AB', delivery_instructions: null, order_notes: null, total_pence: 2198, amount_paid_pence: 0, delivery_fee_pence: 300,
  checkout: { reference: 'OL-1', business_name: 'Acme', collection_notes: null, payment_choice: 'pay_on_delivery' }, meals: [meal('chicken', 'Chicken', 2, [[1, 'Sarah']])], ...extra })

test('kitchen: genuine orders going ahead are counted whether paid or not; test, cancelled and refunded are not', () => {
  const s = splitOrders([order('A'), order('B', { payment_status: 'paid', amount_paid_pence: 2198 }), order('T', { is_test: true }), order('X', { status: 'cancelled' }), order('R', { status: 'refunded' })])
  assert.deepEqual(s.counted.map((o) => o.id), ['A', 'B'])
  assert.deepEqual(s.excluded.map((o) => o.id), ['X', 'R'])
  assert.deepEqual(s.tests.map((o) => o.id), ['T'])
  const k = kitchenReport(s.counted)
  assert.deepEqual(k.totals, { orders: 2, meals: 4, delivery: 2, collection: 0 })
  assert.equal(k.mains[0].quantity, 4)
  assert.deepEqual(k.sides.map((x) => [x.name, x.quantity]), [['Rice', 4], ['Dessert', 4]])
  assert.deepEqual(k.allergens, ['Eggs', 'Mustard'])
})

test('kitchen: portion totals, names, payment due and allergy notes', () => {
  assert.equal(portionTotal('150.00 g', 12), '1.8 kg')
  assert.equal(portionTotal('1.00 piece', 3), '3 pieces')
  assert.equal(portionTotal('250 ml', 2), '500 ml')
  assert.equal(portionTotal(null, 2), null)
  assert.equal(mealsWithNames(order('A', { meals: [meal('chicken', 'Chicken', 2, [[1, 'Sarah']]), meal('vegetarian', 'Vegetarian', 2)] })), 'Sarah – Chicken, 1 × Chicken unnamed, 2 × Vegetarian')
  assert.equal(paymentLine(order('A')), 'Pay on Delivery · Collect £21.98 on delivery')
  assert.equal(paymentLine(order('A', { amount_paid_pence: 2198 })), 'Pay on Delivery · Paid')
  assert.equal(paymentLine(order('C', { fulfilment: 'collection', checkout: { reference: 'r', business_name: null, collection_notes: null, payment_choice: 'pay_on_collection' } })), 'Pay on Collection · Collect £21.98 at collection')
  const k = kitchenReport([order('A', { delivery_instructions: 'One person has a nut allergy' }), order('B', { delivery_instructions: 'Ring the bell' })])
  assert.equal(k.allergyNotes.length, 1)
})

test('delivery run grouped by window; labels one per meal with names; CSV escapes', () => {
  const g = groupByWindow([order('B', { slot_start: '12:30:00', slot_end: '13:00:00' }), order('A'), order('C', { fulfilment: 'collection' })], 'delivery')
  assert.deepEqual(g.map((x) => [x.window, x.orders.length, x.meals]), [['11:30–12:30', 1, 2], ['12:30–13:00', 1, 2]])
  const l = labels([order('A')])
  assert.equal(l.length, 2); assert.equal(l[0].name, 'Sarah'); assert.equal(l[1].name, ''); assert.deepEqual(l[0].allergens, ['Mustard', 'Eggs'])
  const csv = ordersCsv([order('A', { delivery_instructions: 'Gate code "12", back door' })])
  assert.ok(csv.split('\n')[1].includes('"Gate code ""12"", back door"'))
  assert.equal(csv.split('\n').length, 2)
})

test('sales: genuine only, cancelled separate, received vs outstanding, by day, week and meal type', () => {
  const s = (id: string, date: string, extra: Partial<SalesOrder> = {}): SalesOrder => ({ id, scheduled_date: date, status: 'confirmed', is_test: false, total_pence: 2198, delivery_fee_pence: 300, amount_paid_pence: 0, meals: [{ meal_type: 'chicken', meal_name: 'Chicken', quantity: 2, line_total_pence: 1898 }], payments: [], ...extra })
  const r = salesSummary([s('a', '2026-12-08'), s('b', '2026-12-09', { status: 'completed', amount_paid_pence: 2198, payments: [{ amount_pence: 2198, status: 'succeeded', kind: 'full' }] }), s('c', '2026-12-15'), s('x', '2026-12-08', { status: 'cancelled' }), s('t', '2026-12-08', { is_test: true })])
  assert.equal(r.orders, 3); assert.equal(r.meals, 6); assert.equal(r.revenue, 3 * 2198); assert.equal(r.fees, 900); assert.equal(r.food, 3 * 1898)
  assert.equal(r.received, 2198); assert.equal(r.outstanding, 2 * 2198)
  assert.deepEqual(r.cancelled, { orders: 1, value: 2198 }); assert.equal(r.testsExcluded, 1)
  assert.deepEqual(r.byWeek.map((w) => [w.key, w.orders]), [['2026-12-07', 2], ['2026-12-14', 1]])
  assert.deepEqual(r.byType, [{ key: 'Chicken', orders: 0, meals: 6, revenue: 3 * 1898 }])
})
