import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Download, FlaskConical, Printer, AlertTriangle } from 'lucide-react'
import { loadDayOrders, loadDishStatus, loadSales, useOlLoad } from '@/lib/officeLunch/api'
import { addDays, londonToday, mondayOf } from '@/lib/officeLunch/logic'
import { groupByWindow, kitchenReport, labels, mealsWithNames, ordersCsv, paymentLine, portionLabel, portionTotal, salesSummary, splitOrders, type ReportOrder } from '@/lib/officeLunch/reports'
import { DISH_ROLE_LABEL, type DishRole } from '@/lib/officeLunch/types'
import { formatDate, gbp } from '@/lib/format'
import { NotInstalledNotice } from './OfficeLunchAdmin'

const STATUS: Record<string, string> = { confirmed: 'Confirmed', preparing: 'Preparing', ready_for_collection: 'Ready for collection', out_for_delivery: 'Out for delivery', completed: 'Completed', cancelled: 'Cancelled', refund_pending: 'Refund pending', refunded: 'Refunded', cancellation_requested: 'Cancellation requested' }

function download(name: string, text: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
}

function DateBar({ date, setDate, children }: { date: string; setDate: (d: string) => void; children?: React.ReactNode }) {
  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-2">
      <button onClick={() => setDate(addDays(date, -1))} className="btn-outline px-3" aria-label="Previous day"><ChevronLeft className="h-4 w-4" /></button>
      <input type="date" className="input w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      <button onClick={() => setDate(addDays(date, 1))} className="btn-outline px-3" aria-label="Next day"><ChevronRight className="h-4 w-4" /></button>
      <button onClick={() => setDate(londonToday())} className="btn-ghost text-sm">Today</button>
      <div className="ml-auto flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function useDay(initial = londonToday()) {
  const [date, setDate] = useState(initial)
  const q = useOlLoad(() => loadDayOrders(date), [date])
  return { date, setDate, ...q }
}

function TestToggle({ on, set, count }: { on: boolean; set: (v: boolean) => void; count: number }) {
  return (
    <div className="no-print inline-flex rounded-full bg-cream-50 p-1 ring-1 ring-emerald-900/10" role="group">
      <button onClick={() => set(false)} className={`rounded-full px-3 py-1.5 text-sm ${!on ? 'bg-emerald-800 text-cream-50' : ''}`}>Genuine orders</button>
      <button onClick={() => set(true)} className={`rounded-full px-3 py-1.5 text-sm ${on ? 'bg-sky-700 text-white' : ''}`}><FlaskConical className="mr-1 inline h-3.5 w-3.5" />Test orders only ({count})</button>
    </div>
  )
}

const TestMark = () => <p className="mb-3 rounded-xl border-4 border-dashed border-sky-400 bg-sky-50 p-3 text-center text-2xl font-black tracking-[0.3em] text-sky-700">TEST · NOT REAL ORDERS</p>

// ---------------- Daily Orders ----------------
export function DailyOrders() {
  const d = useDay()
  const [tests, setTests] = useState(false)
  if (d.notInstalled) return <NotInstalledNotice />
  const all = d.data ?? []
  const s = splitOrders(all)
  const list = tests ? s.tests : [...s.counted, ...s.excluded]
  return (
    <div>
      <DateBar date={d.date} setDate={d.setDate}>
        <TestToggle on={tests} set={setTests} count={s.tests.length} />
        <button onClick={() => download(`office-lunch-orders-${d.date}${tests ? '-TEST' : ''}.csv`, ordersCsv(list))} disabled={list.length === 0} className="btn-outline"><Download className="h-4 w-4" /> CSV</button>
      </DateBar>
      {d.error && <p className="text-chilli">{d.error}</p>}
      {tests && <TestMark />}
      {tests ? <p className="mb-3 text-sm text-ink/70">{formatDate(d.date)} · {s.tests.length} test order(s), not counted anywhere</p> : <p className="mb-3 text-sm text-ink/70">{formatDate(d.date)} · {s.counted.length} order(s) going ahead · {s.counted.reduce((a, o) => a + o.meals.reduce((x, m) => x + m.quantity, 0), 0)} meals{s.excluded.length ? ` · ${s.excluded.length} cancelled or refunded` : ''}{!tests && s.tests.length ? ` · ${s.tests.length} test order(s) hidden` : ''}</p>}
      {list.length === 0 ? <p className="card p-5 text-sm text-ink/60">{d.loading ? 'Loading…' : 'No Office Lunch orders for this date.'}</p> : (
        <div className="overflow-x-auto rounded-2xl bg-cream-50 ring-1 ring-emerald-900/5">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Order</th><th className="p-3">Time</th><th className="p-3">Customer</th><th className="p-3">Meals and names</th><th className="p-3">Total</th><th className="p-3">Payment</th><th className="p-3">Status</th></tr></thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id} className={`border-b border-emerald-900/5 align-top ${['cancelled', 'refunded', 'refund_pending'].includes(o.status) ? 'opacity-60' : ''}`}>
                  <td className="p-3"><Link to={`/admin/orders/${o.id}`} className="font-semibold text-emerald-800 underline">{o.order_number}</Link>{o.is_test && <span className="chip ml-1 bg-sky-100 text-sky-800">TEST</span>}<span className="block text-xs text-ink/50">{o.checkout?.reference}</span></td>
                  <td className="p-3">{o.fulfilment === 'delivery' ? 'Delivery' : 'Collection'}<span className="block">{o.slot_start.slice(0, 5)}–{o.slot_end.slice(0, 5)}</span></td>
                  <td className="p-3">{o.checkout?.business_name && <span className="block font-medium">{o.checkout.business_name}</span>}{o.customer_name}<span className="block text-xs text-ink/55">{o.customer_phone}</span>
                    {o.fulfilment === 'delivery' && <span className="mt-1 block text-xs">{[o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(', ')}</span>}
                    {(o.delivery_instructions || o.checkout?.collection_notes || o.order_notes) && <span className="mt-1 block text-xs italic text-ink/70">“{[o.delivery_instructions, o.checkout?.collection_notes, o.order_notes].filter(Boolean).join(' · ')}”</span>}</td>
                  <td className="p-3">{mealsWithNames(o)}</td>
                  <td className="p-3">{gbp(o.total_pence)}</td>
                  <td className="p-3">{paymentLine(o)}</td>
                  <td className="p-3">{STATUS[o.status] ?? o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="no-print mt-3 text-xs text-ink/55">Open an order to update its status or record a payment. Pay on Collection and Pay on Delivery orders stay unpaid until a payment is recorded, and can't be marked completed before then.</p>
    </div>
  )
}

// ---------------- Kitchen Sheet ----------------
export function KitchenSheet() {
  const d = useDay()
  const [tests, setTests] = useState(false)
  const off = useOlLoad(() => loadDishStatus(d.date), [d.date])
  if (d.notInstalled) return <NotInstalledNotice />
  const s = splitOrders(d.data ?? [])
  const orders = tests ? s.tests.filter((o) => !['cancelled', 'refunded', 'refund_pending'].includes(o.status)) : s.counted
  const k = kitchenReport(orders)
  const deliveries = groupByWindow(orders, 'delivery')
  const collections = groupByWindow(orders, 'collection')
  return (
    <div>
      <DateBar date={d.date} setDate={d.setDate}>
        <TestToggle on={tests} set={setTests} count={s.tests.length} />
        <button onClick={() => window.print()} className="btn-primary"><Printer className="h-4 w-4" /> Print kitchen sheet</button>
      </DateBar>
      {(off.data ?? []).length > 0 && (
        <p className="mb-3 flex items-start gap-2 rounded-xl border-2 border-chilli/40 bg-chilli/10 p-3 text-sm font-semibold text-chilli"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Marked unavailable today, don't prepare: {(off.data ?? []).map((x) => `${DISH_ROLE_LABEL[x.role]}${x.note ? ` (${x.note})` : ''}`).join(', ')}. Orders placed earlier still list it.</p>
      )}
      {d.loading && !d.data ? <p className="text-ink/50">Loading…</p> : (
        <div className="space-y-6 print:space-y-0">
          <section className="card p-5 print:shadow-none print:ring-0">
            {tests && <TestMark />}
            <h2 className="font-display text-2xl font-semibold text-emerald-900">Office Lunch · {formatDate(d.date)}</h2>
            <p className="text-sm text-ink/60">{k.menus.join(' · ') || 'No menu'} · printed {new Date().toLocaleString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</p>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[['Orders', k.totals.orders], ['Meals', k.totals.meals], ['Deliveries', k.totals.delivery], ['Collections', k.totals.collection]].map(([l, v]) => <div key={l as string} className="rounded-xl bg-white p-2 ring-1 ring-emerald-900/10"><p className="text-xs text-ink/55">{l}</p><p className="text-2xl font-semibold">{v}</p></div>)}
            </div>
            {k.totals.meals === 0 ? <p className="mt-4 text-sm text-ink/60">Nothing to prepare for this date.</p> : (
              <>
                <h3 className="mt-5 font-semibold text-emerald-900">Mains</h3>
                <div className="overflow-x-auto print:overflow-visible"><table className="mt-1 w-full min-w-[520px] text-sm print:min-w-0"><thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Meal</th><th>Dish</th><th className="text-right">Quantity</th><th className="text-right">Portion</th><th className="text-right">Total to prepare</th></tr></thead>
                  <tbody>{k.mains.map((m) => <tr key={`${m.meal_type}${m.main_dish_name}`} className="border-t border-emerald-900/10"><td className="py-1.5 font-medium">{m.meal_name}</td><td>{m.main_dish_name}</td><td className="text-right text-lg font-semibold">{m.quantity}</td><td className="text-right">{portionLabel(m.portion)}</td><td className="text-right">{portionTotal(m.portion, m.quantity) ?? '—'}</td></tr>)}</tbody></table></div>
                <h3 className="mt-5 font-semibold text-emerald-900">Rice, vegetables and dessert (with every meal)</h3>
                <div className="overflow-x-auto print:overflow-visible"><table className="mt-1 w-full min-w-[480px] text-sm print:min-w-0"><tbody>{k.sides.map((x) => <tr key={`${x.role}${x.name}`} className="border-t border-emerald-900/10"><td className="py-1.5 text-ink/60">{DISH_ROLE_LABEL[x.role as DishRole] ?? x.role}</td><td className="font-medium">{x.name}</td><td className="text-right text-lg font-semibold">{x.quantity}</td><td className="text-right">{portionLabel(x.portion)}</td><td className="text-right">{portionTotal(x.portion, x.quantity) ?? '—'}</td></tr>)}</tbody></table></div>
                <h3 className="mt-5 font-semibold text-emerald-900">Allergens in today's food</h3>
                <p className="text-sm">{k.allergens.join(', ') || 'None recorded'}</p>
                {k.allergyNotes.length > 0 && (
                  <div className="mt-3 rounded-xl border-2 border-chilli/60 bg-chilli/5 p-3">
                    <p className="flex items-center gap-1 font-semibold text-chilli"><AlertTriangle className="h-4 w-4" /> Customer notes that mention allergies or diets</p>
                    <ul className="mt-1 text-sm">{k.allergyNotes.map((n, i) => <li key={i}><strong>{n.order_number}</strong> · {n.name}: {n.note}</li>)}</ul>
                  </div>
                )}
              </>
            )}
            {!tests && s.excluded.length > 0 && <p className="mt-4 text-xs text-ink/55">Not counted: {s.excluded.map((o) => `${o.order_number} (${STATUS[o.status] ?? o.status})`).join(', ')}.</p>}
            {!tests && s.tests.length > 0 && <p className="text-xs text-ink/55">{s.tests.length} test order(s) excluded; see "Test orders only".</p>}
          </section>

          <RunSection title="Delivery run" groups={deliveries} tests={tests} kind="delivery" />
          <RunSection title="Collections" groups={collections} tests={tests} kind="collection" />
        </div>
      )}
    </div>
  )
}

function RunSection({ title, groups, tests, kind }: { title: string; groups: ReturnType<typeof groupByWindow>; tests: boolean; kind: 'delivery' | 'collection' }) {
  return (
    <section className="card p-5 print:break-before-page print:shadow-none print:ring-0">
      {tests && <TestMark />}
      <h2 className="font-display text-2xl font-semibold text-emerald-900">{title}</h2>
      {groups.length === 0 ? <p className="text-sm text-ink/60">None.</p> : groups.map((g) => (
        <div key={g.window} className="mt-4">
          <h3 className="border-b-2 border-emerald-900/20 pb-1 font-semibold">{g.window} · {g.orders.length} order(s) · {g.meals} meals</h3>
          {g.orders.map((o: ReportOrder) => (
            <div key={o.id} className="border-b border-emerald-900/10 py-2 text-sm print:break-inside-avoid">
              <p className="font-semibold">{o.order_number} · {kind === 'delivery' ? (o.checkout?.business_name ?? o.customer_name) : o.customer_name}{o.is_test && <span className="chip ml-1 bg-sky-100 text-sky-800">TEST</span>}</p>
              {kind === 'delivery' && <p>{[o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(', ')}</p>}
              <p>{o.customer_name} · {o.customer_phone}</p>
              <p className="mt-1">{mealsWithNames(o)}</p>
              {(o.delivery_instructions || o.checkout?.collection_notes || o.order_notes) && <p className="mt-1 italic">Instructions: {[o.delivery_instructions, o.checkout?.collection_notes, o.order_notes].filter(Boolean).join(' · ')}</p>}
              <p className="mt-1 font-semibold">{paymentLine(o)}</p>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

// ---------------- Labels ----------------
export function PackingLabels() {
  const d = useDay()
  const [tests, setTests] = useState(false)
  if (d.notInstalled) return <NotInstalledNotice />
  const s = splitOrders(d.data ?? [])
  const items = labels(tests ? s.tests.filter((o) => !['cancelled', 'refunded', 'refund_pending'].includes(o.status)) : s.counted)
  return (
    <div>
      <DateBar date={d.date} setDate={d.setDate}>
        <TestToggle on={tests} set={setTests} count={s.tests.length} />
        <button onClick={() => window.print()} disabled={items.length === 0} className="btn-primary"><Printer className="h-4 w-4" /> Print {items.length} label(s)</button>
      </DateBar>
      {items.length === 0 ? <p className="card p-5 text-sm text-ink/60">{d.loading ? 'Loading…' : 'No labels for this date.'}</p> : (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 print:grid-cols-3">
          {items.map((l, i) => (
            <div key={i} className={`break-inside-avoid rounded-lg border-2 p-2 text-sm ${l.test ? 'border-dashed border-sky-400' : 'border-ink/30'}`}>
              {l.test && <p className="text-center text-xs font-black tracking-widest text-sky-700">TEST</p>}
              <p className="text-lg font-bold leading-tight">{l.name || ' '}</p>
              <p className="font-semibold">{l.meal} · {l.main}</p>
              <p className="text-xs">{formatDate(l.date)} · {l.order_number}</p>
              <p className="text-xs">{l.fulfilment}</p>
              {l.allergens.length > 0 && <p className="mt-0.5 text-xs font-semibold">Contains: {l.allergens.join(', ')}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------- Sales ----------------
export function OfficeLunchSales() {
  const today = londonToday()
  const [from, setFrom] = useState(mondayOf(addDays(today, -28)))
  const [to, setTo] = useState(addDays(mondayOf(today), 4))
  const q = useOlLoad(() => loadSales(from, to), [from, to])
  if (q.notInstalled) return <NotInstalledNotice />
  const s = q.data ? salesSummary(q.data) : null
  const csv = () => s && download(`office-lunch-sales-${from}-to-${to}.csv`, ['Day,Orders,Meals,Sales (GBP)', ...s.byDay.map((r) => `${r.key},${r.orders},${r.meals},${(r.revenue / 100).toFixed(2)}`)].join('\n'))
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">From<input type="date" className="input mt-1" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="text-sm">To<input type="date" className="input mt-1" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <button onClick={csv} disabled={!s || s.byDay.length === 0} className="btn-outline"><Download className="h-4 w-4" /> CSV</button>
      </div>
      <p className="text-sm text-ink/60">Office Lunch only, by lunch date. Genuine orders going ahead, paid or not; cancelled and refunded shown separately; test orders always excluded. Your existing Sales &amp; Reports page is unchanged.</p>
      {q.error && <p className="text-chilli">{q.error}</p>}
      {s && (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[['Orders', String(s.orders)], ['Meals', String(s.meals)], ['Sales', gbp(s.revenue)], ['Delivery fees', gbp(s.fees)], ['Money received', gbp(s.received)], ['Still to collect', gbp(s.outstanding)]].map(([l, v]) => <div key={l} className="card p-3"><p className="text-xs text-ink/55">{l}</p><p className="text-xl font-semibold">{v}</p></div>)}
          </div>
          <p className="text-xs text-ink/55">Cancelled or refunded: {s.cancelled.orders} order(s), {gbp(s.cancelled.value)}. Test orders excluded: {s.testsExcluded}.</p>
          <div className="grid gap-4 lg:grid-cols-3">
            <Breakdown title="By day" rows={s.byDay.map((r) => ({ label: formatDate(r.key), ...r }))} />
            <Breakdown title="By week" rows={s.byWeek.map((r) => ({ label: `w/c ${formatDate(r.key)}`, ...r }))} />
            <Breakdown title="By meal type" rows={s.byType.map((r) => ({ label: r.key, ...r }))} hideOrders />
          </div>
        </>
      )}
    </div>
  )
}

function Breakdown({ title, rows, hideOrders }: { title: string; rows: { label: string; orders: number; meals: number; revenue: number }[]; hideOrders?: boolean }) {
  return (
    <div className="card p-4">
      <h3 className="mb-2 font-semibold text-emerald-900">{title}</h3>
      {rows.length === 0 ? <p className="text-sm text-ink/50">No sales in this period.</p> : (
        <div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-sm"><tbody>{rows.map((r) => <tr key={r.label} className="border-t border-emerald-900/10"><td className="py-1">{r.label}</td>{!hideOrders && <td className="pl-3 text-right text-ink/60">{r.orders} ord.</td>}<td className="pl-3 text-right">{r.meals} meals</td><td className="pl-3 text-right font-medium">{gbp(r.revenue)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  )
}
