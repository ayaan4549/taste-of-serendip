// Office Lunch checkout: rules the checkout page uses before sending. The server checks everything again;
// these exist so the customer sees problems before pressing "Place order".
import { dayTotals, isoWeekday, minimumShortfall, type BasketDay } from './logic.ts'
import type { MealTypeCode, PublicDay } from './types.ts'

export interface WindowOption { id: string; kind: 'delivery' | 'collection'; start: string; end: string; weekdays: number[] }
export interface ZoneQuote { postcode: string; deliverable: boolean; zone?: string; fee_pence?: number; minimum_type?: 'meals' | 'value' | null; minimum_amount?: number | null; message?: string }

export interface CheckoutForm {
  fulfilment: 'delivery' | 'collection' | null
  name: string; email: string; phone: string
  business: string; line1: string; line2: string; city: string; postcode: string; instructions: string
  collectionNotes: string
  windows: Record<string, string>                       // date -> window id
  notes: Record<string, string>                         // date -> note for that day
}

export const emptyForm = (): CheckoutForm => ({ fulfilment: null, name: '', email: '', phone: '', business: '', line1: '', line2: '', city: '', postcode: '', instructions: '', collectionNotes: '', windows: {}, notes: {} })

/** Windows a customer can pick on a date: the chosen fulfilment, active on that weekday. */
export const windowsFor = (date: string, kind: 'delivery' | 'collection', all: WindowOption[]) => all.filter((w) => w.kind === kind && w.weekdays.includes(isoWeekday(date)))

export interface BasketInput { [date: string]: Partial<Record<MealTypeCode, { quantity: number; names: string[] }>> }

/** Joins the basket with the current menu: only open days, current prices; flags anything that changed. */
export function priceBasket(basket: BasketInput, days: PublicDay[]) {
  const priced: (BasketDay & { deadline: string; title: string })[] = []
  const problems: string[] = []
  for (const [date, meals] of Object.entries(basket).sort(([a], [b]) => a.localeCompare(b))) {
    const day = days.find((d) => d.date === date)
    if (!day || day.status !== 'open' || !day.menu) { problems.push(`${date}: no longer available to order, removed.`); continue }
    const lines: BasketDay['meals'] = []
    for (const [type, m] of Object.entries(meals)) {
      if (!m || m.quantity < 1) continue
      const pm = day.menu.meals.find((x) => x.meal_type === type)
      if (!pm) { problems.push(`${date}: ${type} is no longer offered, removed.`); continue }
      if (pm.sold_out) { problems.push(`${date}: ${pm.name} is sold out, removed.`); continue }
      lines.push({ meal_type: type as MealTypeCode, quantity: m.quantity, unit_price_pence: pm.price_pence, names: m.names })
    }
    if (lines.length) priced.push({ date, meals: lines, deadline: day.deadline, title: day.menu.title })
  }
  return { priced, problems }
}

export function checkoutTotals(days: BasketDay[], fulfilment: CheckoutForm['fulfilment'], zone: ZoneQuote | null) {
  const fee = fulfilment === 'delivery' && zone?.deliverable ? zone.fee_pence ?? 0 : 0
  const perDay = days.map((d) => { const t = dayTotals(d); return { date: d.date, meals: t.meals, food: t.value, fee, total: t.value + fee } })
  return { perDay, total: perDay.reduce((a, d) => a + d.total, 0), meals: perDay.reduce((a, d) => a + d.meals, 0) }
}

/** Problems to fix before sending, in plain words. Empty list = ready. */
export function checkoutProblems(f: CheckoutForm, days: BasketDay[], windows: WindowOption[], zone: ZoneQuote | null, opts: { delivery: boolean; collection: boolean }): string[] {
  const p: string[] = []
  if (days.length === 0) p.push('Your basket is empty.')
  if (!f.fulfilment) p.push('Choose delivery or collection.')
  else if (f.fulfilment === 'delivery' && !opts.delivery) p.push('Delivery is not available.')
  else if (f.fulfilment === 'collection' && !opts.collection) p.push('Collection is not available.')
  if (!f.name.trim()) p.push('Enter your name.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) p.push('Enter a valid email address.')
  if (f.phone.replace(/[^\d]/g, '').length < 6) p.push('Enter a valid phone number.')
  if (f.fulfilment === 'delivery') {
    if (!f.business.trim()) p.push('Enter the business name.')
    if (!f.line1.trim()) p.push('Enter the delivery address.')
    if (!zone || zone.postcode.replace(/\s/g, '') !== f.postcode.toUpperCase().replace(/\s/g, '')) p.push('Check the delivery postcode.')
    else if (!zone.deliverable) p.push(zone.message ?? 'We don\'t deliver to that postcode yet.')
    else for (const d of days) {
      const short = minimumShortfall({ minimum_type: zone.minimum_type ?? null, minimum_amount: zone.minimum_amount ?? null }, d)
      if (short) p.push(`${d.date} needs ${short}.`)
    }
  }
  if (f.fulfilment) for (const d of days) {
    const id = f.windows[d.date]
    if (!id || !windowsFor(d.date, f.fulfilment, windows).some((w) => w.id === id)) p.push(`Choose a ${f.fulfilment} time for ${d.date}.`)
  }
  return p
}

/** The request body. Prices are not sent, only the total the customer saw (the server compares it). */
export function buildRequest(f: CheckoutForm, days: BasketDay[], expectedTotal: number, key: string, extra: { test?: boolean; confirmDuplicate?: boolean } = {}) {
  return {
    action: 'place', idempotency_key: key, fulfilment: f.fulfilment, payment_choice: f.fulfilment === 'delivery' ? 'pay_on_delivery' : 'pay_on_collection',
    customer: { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), business_name: f.business.trim() || undefined },
    address: f.fulfilment === 'delivery' ? { line1: f.line1.trim(), line2: f.line2.trim() || undefined, city: f.city.trim() || undefined, postcode: f.postcode.trim(), instructions: f.instructions.trim() || undefined } : undefined,
    collection_notes: f.fulfilment === 'collection' ? f.collectionNotes.trim() || undefined : undefined,
    days: days.map((d) => ({ date: d.date, window_id: f.windows[d.date], notes: f.notes[d.date]?.trim() || undefined, meals: d.meals.map((m) => ({ meal_type: m.meal_type, quantity: m.quantity, names: m.names.map((n) => (n ?? '').trim()) })) })),
    expected_total_pence: expectedTotal,
    ...(extra.test ? { test: true } : {}), ...(extra.confirmDuplicate ? { confirm_duplicate: true } : {}),
  }
}

/** One idempotency key per basket: the same basket keeps its key (so retries are safe); a changed basket gets a new one. */
export function basketSignature(f: CheckoutForm, days: BasketDay[]) {
  return JSON.stringify([f.fulfilment, f.email.trim().toLowerCase(), f.postcode.toUpperCase().replace(/\s/g, ''), days.map((d) => [d.date, f.windows[d.date] ?? '', d.meals.map((m) => [m.meal_type, m.quantity])])])
}
export const newKey = () => `ol-${crypto.randomUUID()}`
