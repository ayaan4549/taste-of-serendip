import { useCallback, useEffect, useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { ArrowLeft, Printer, RefreshCw, Search, BellRing, Download } from 'lucide-react'
import { supabase, callFunction } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp, londonToday } from '@/lib/format'
import { PAYMENT_LABELS, STATUS_LABELS, type OrderStatus, type PaymentStatus } from '@/lib/types'
import { PageHeader, statusColour, useToast } from './shared'
import { playChime, useOrdersRealtime } from './realtime'

export interface OrderRow {
  id: string
  order_number: string
  customer_name: string
  customer_email: string
  customer_phone: string
  fulfilment: 'collection' | 'delivery'
  scheduled_date: string
  slot_start: string
  slot_end: string
  total_pence: number
  status: OrderStatus
  payment_status: PaymentStatus
  payment_method: string
  created_at: string
}

const COLS = 'id, order_number, customer_name, customer_email, customer_phone, fulfilment, scheduled_date, slot_start, slot_end, total_pence, status, payment_status, payment_method, created_at'
// Orders that are real (paid, or pay-on-collection). Unpaid card checkouts are hidden from the kitchen by default.
const LIVE_PAYMENT = ['paid', 'pay_on_collection', 'partially_refunded']

function StatusChip({ s }: { s: OrderStatus }) {
  return <span className={`chip ${statusColour[s]}`}>{STATUS_LABELS[s]}</span>
}

export function Overview() {
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [lastCount, setLastCount] = useState<number | null>(null)
  const [alert, setAlert] = useState(false)
  const today = londonToday()

  const load = useCallback(async () => {
    const start = new Date(`${today}T00:00:00`)
    const { data } = await supabase.from('orders').select(COLS)
      .or(`created_at.gte.${start.toISOString()},scheduled_date.eq.${today}`)
      .order('created_at', { ascending: false })
    const rows = (data ?? []) as OrderRow[]
    setOrders(rows)
    const newCount = rows.filter((o) => o.status === 'new' && LIVE_PAYMENT.includes(o.payment_status)).length
    setLastCount((prev) => { if (prev !== null && newCount > prev) setAlert(true); return newCount })
  }, [today])

  useEffect(() => { void load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  useOrdersRealtime(() => { void load() })
  useEffect(() => { if (alert) playChime() }, [alert])
  const [weekend, setWeekend] = useState<{ name: string; service_date: string; sold: number; max_orders: number | null; reason: string | null }[]>([])
  useEffect(() => {
    void (async () => {
      const [{ data: st }, { data: items }] = await Promise.all([
        supabase.rpc('weekend_menu_status', { _days: 8 }),
        supabase.from('weekend_menus').select('menu_item_id, menu_items(name)'),
      ])
      const names = new Map(((items ?? []) as unknown as { menu_item_id: string; menu_items: { name: string } | null }[]).map((i) => [i.menu_item_id, i.menu_items?.name ?? 'Set menu']))
      setWeekend(((st ?? []) as { menu_item_id: string; service_date: string; sold: number; max_orders: number | null; reason: string | null }[]).map((r) => ({ ...r, name: names.get(r.menu_item_id) ?? 'Set menu' })))
    })()
  }, [orders])

  const live = orders.filter((o) => LIVE_PAYMENT.includes(o.payment_status))
  const todays = live.filter((o) => o.created_at.slice(0, 10) === today || o.scheduled_date === today)
  const active = todays.filter((o) => !['completed', 'cancelled', 'refunded'].includes(o.status))
  const stats = [
    { label: "Today's orders", value: todays.length },
    { label: 'Total sales today', value: gbp(todays.filter((o) => !['cancelled', 'refunded'].includes(o.status)).reduce((a, o) => a + o.total_pence, 0)) },
    { label: 'Pending', value: active.length },
    { label: 'Completed', value: todays.filter((o) => o.status === 'completed').length },
    { label: 'Collection', value: todays.filter((o) => o.fulfilment === 'collection').length },
    { label: 'Delivery', value: todays.filter((o) => o.fulfilment === 'delivery').length },
  ]

  return (
    <div>
      <PageHeader title="Dashboard Overview"><button onClick={load} className="btn-outline"><RefreshCw className="h-4 w-4" /> Refresh</button></PageHeader>
      {alert && (
        <button onClick={() => setAlert(false)} className="mb-4 flex w-full items-center gap-3 rounded-xl bg-gold-400 p-4 text-left font-semibold text-emerald-950 animate-pulse">
          <BellRing className="h-5 w-5" /> New order received! (tap to dismiss)
        </button>
      )}
      {lastCount !== null && <p className="sr-only" aria-live="polite">{lastCount} new orders</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="card p-4"><p className="text-xs text-ink/60">{s.label}</p><p className="mt-1 font-display text-3xl font-semibold text-emerald-900">{s.value}</p></div>
        ))}
      </div>
      <h2 className="mb-3 mt-8 font-display text-2xl font-semibold text-emerald-900">Active orders</h2>
      <OrderTable rows={active.sort((a, b) => (a.scheduled_date + a.slot_start).localeCompare(b.scheduled_date + b.slot_start))} empty="No active orders right now. This page updates automatically." />
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">Weekend set menus this week</h2>
        <Link to="/admin/weekend" className="btn-outline">Manage</Link>
      </div>
      {weekend.length ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {weekend.map((w) => (
            <div key={w.name + w.service_date} className="card p-4 text-sm">
              <p className="font-semibold">{w.name}</p>
              <p className="text-ink/60">{formatDate(w.service_date)}</p>
              <p className="mt-1 text-lg font-semibold text-emerald-900">{w.sold} ordered{w.max_orders !== null ? ` of ${w.max_orders}` : ''}</p>
              {w.reason && <span className="chip mt-1 bg-red-100 text-chilli">{w.reason === 'sold_out' ? 'Sold out' : w.reason === 'closed' ? 'Orders closed' : 'Paused'}</span>}
            </div>
          ))}
        </div>
      ) : <p className="card mt-3 p-4 text-sm text-ink/60">No published weekend set menus for the coming week.</p>}
    </div>
  )
}

function OrderTable({ rows, empty }: { rows: OrderRow[]; empty: string }) {
  if (!rows.length) return <p className="card p-6 text-ink/60">{empty}</p>
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50">
          <tr><th className="p-3">Order</th><th className="p-3">Customer</th><th className="p-3">Type</th><th className="p-3">Time</th><th className="p-3">Total</th><th className="p-3">Payment</th><th className="p-3">Status</th></tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className="border-b border-emerald-900/5 hover:bg-cream-100">
              <td className="p-3"><Link to={`/admin/orders/${o.id}`} className="font-semibold text-emerald-800 underline">{o.order_number}</Link></td>
              <td className="p-3">{o.customer_name}</td>
              <td className="p-3 capitalize">{o.fulfilment}</td>
              <td className="p-3">{formatDate(o.scheduled_date)} {o.slot_start.slice(0, 5)}</td>
              <td className="p-3">{gbp(o.total_pence)}</td>
              <td className="p-3 text-xs">{PAYMENT_LABELS[o.payment_status]}</td>
              <td className="p-3"><StatusChip s={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function OrdersList() {
  const [rows, setRows] = useState<OrderRow[]>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [showUnpaid, setShowUnpaid] = useState(false)
  const [fulfilment, setFulfilment] = useState('')
  const [payment, setPayment] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    let query = supabase.from('orders').select(COLS).order('created_at', { ascending: false }).limit(200)
    const term = q.trim().replace(/[%,()]/g, '')
    if (term) query = query.or(`order_number.ilike.%${term}%,customer_name.ilike.%${term}%,customer_email.ilike.%${term}%,customer_phone.ilike.%${term}%`)
    if (status) query = query.eq('status', status)
    if (fulfilment) query = query.eq('fulfilment', fulfilment)
    if (payment) query = query.eq('payment_status', payment)
    if (from) query = query.gte('scheduled_date', from)
    if (to) query = query.lte('scheduled_date', to)
    if (!showUnpaid && !payment) query = query.in('payment_status', [...LIVE_PAYMENT, 'refunded'])
    const { data } = await query
    setRows((data ?? []) as OrderRow[])
    setLoading(false)
  }, [q, status, from, to, showUnpaid, fulfilment, payment])
  useOrdersRealtime(() => { void load() })

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Order,Placed,Customer,Email,Phone,Type,Date,Time,Total (GBP),Payment,Status',
      ...rows.map((o) => [o.order_number, o.created_at, o.customer_name, o.customer_email, o.customer_phone, o.fulfilment, o.scheduled_date, o.slot_start.slice(0, 5), (o.total_pence / 100).toFixed(2), PAYMENT_LABELS[o.payment_status], STATUS_LABELS[o.status]].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `orders-${londonToday()}.csv`; a.click()
  }

  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  return (
    <div>
      <PageHeader title="All Orders">
        <button onClick={load} className="btn-outline no-print"><RefreshCw className="h-4 w-4" /> Refresh</button>
        <button onClick={exportCsv} disabled={!rows.length} className="btn-outline no-print"><Download className="h-4 w-4" /> Export CSV</button>
        <button onClick={() => window.print()} className="btn-outline no-print"><Printer className="h-4 w-4" /> Print list</button>
      </PageHeader>
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 no-print">
        <div className="relative sm:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order number, name, email or phone" className="input pl-9" /></div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input" aria-label="Status"><option value="">All statuses</option>{Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={fulfilment} onChange={(e) => setFulfilment(e.target.value)} className="input" aria-label="Collection or delivery"><option value="">Collection &amp; delivery</option><option value="collection">Collection</option><option value="delivery">Delivery</option></select>
        <select value={payment} onChange={(e) => setPayment(e.target.value)} className="input" aria-label="Payment"><option value="">All payments</option>{Object.entries(PAYMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <label className="text-xs text-ink/60">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input mt-1" /></label>
        <label className="text-xs text-ink/60">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input mt-1" /></label>
        <label className="flex items-center gap-2 self-end pb-3 text-sm text-ink/70"><input type="checkbox" checked={showUnpaid} onChange={(e) => setShowUnpaid(e.target.checked)} /> Include unpaid / abandoned</label>
      </div>
      <p className="mb-2 text-sm text-ink/60">{rows.length} order{rows.length === 1 ? '' : 's'}{rows.length === 200 ? ' (showing the latest 200; narrow the dates to see more)' : ''}</p>
      {loading ? <p className="text-ink/60">Loading…</p> : <OrderTable rows={rows} empty="No orders match these filters." />}
    </div>
  )
}

interface FullOrder extends OrderRow {
  address_line1: string | null; address_line2: string | null; city: string | null; postcode: string | null
  delivery_instructions: string | null; order_notes: string | null
  items_subtotal_pence: number; extras_total_pence: number; delivery_fee_pence: number; discount_pence: number; discount_code: string | null
  order_items: { id: string; menu_item_id: string | null; item_name: string; variant_name: string | null; quantity: number; line_total_pence: number; special_instructions: string | null; order_item_extras: { name: string; quantity: number }[] }[]
  order_status_history: { status: OrderStatus; note: string | null; created_at: string }[]
  payments: { status: string; amount_pence: number; stripe_payment_intent_id: string | null; created_at: string }[]
}

const NEXT_STEPS: Record<string, OrderStatus[]> = {
  new: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready_for_collection', 'out_for_delivery', 'cancelled'],
  ready_for_collection: ['completed'],
  out_for_delivery: ['completed'],
  completed: [],
  cancelled: [],
  refunded: [],
}

export function OrderDetail() {
  const { id } = useParams()
  const { role } = useOutletContext<{ role: string }>()
  const [o, setO] = useState<FullOrder | null>(null)
  const [allergens, setAllergens] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  const load = useCallback(async () => {
    const { data } = await supabase.from('orders').select('*, order_items(*, order_item_extras(*)), order_status_history(*), payments(*)').eq('id', id!).single()
    if (!data) return
    const order = data as FullOrder
    order.order_status_history.sort((a, b) => a.created_at.localeCompare(b.created_at))
    setO(order)
    const ids = order.order_items.map((i) => i.menu_item_id).filter(Boolean) as string[]
    if (ids.length) {
      const { data: al } = await supabase.from('item_allergens').select('menu_item_id, presence, allergens(name)').in('menu_item_id', ids)
      const map: Record<string, string[]> = {}
      for (const a of (al ?? []) as unknown as { menu_item_id: string; presence: string; allergens: { name: string } }[]) {
        (map[a.menu_item_id] ??= []).push(a.presence === 'may_contain' ? `may contain ${a.allergens.name}` : a.allergens.name)
      }
      setAllergens(map)
    }
  }, [id])

  useEffect(() => { void load() }, [load])

  async function setStatus(s: OrderStatus) {
    if (!o) return
    if (s === 'cancelled' && !confirm(o.payment_status === 'paid' ? 'Cancel this order? The customer has paid by card, so you will also need to refund them (use the Refund button).' : 'Cancel this order?')) return
    setBusy(true)
    const { error } = await supabase.from('orders').update({ status: s }).eq('id', o.id)
    setBusy(false)
    if (error) return toast.fail(error)
    toast.ok(`Order marked ${STATUS_LABELS[s]}`)
    void load()
  }

  async function refund() {
    if (!o || !confirm(`Refund ${gbp(o.total_pence)} to the customer's card? This cannot be undone.`)) return
    setBusy(true)
    try {
      await callFunction('admin-refund', { order_id: o.id }, true)
      toast.ok('Refund requested. The status will update once Stripe confirms.')
      setTimeout(load, 3000)
    } catch (e) { toast.fail(e) }
    setBusy(false)
  }

  if (!o) return <p className="text-ink/60">Loading…</p>
  const live = LIVE_PAYMENT.includes(o.payment_status)

  return (
    <div>
      <div className="no-print">
        <Link to="/admin/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-emerald-800"><ArrowLeft className="h-4 w-4" /> All orders</Link>
        <PageHeader title={o.order_number}>
          <button onClick={() => window.print()} className="btn-outline"><Printer className="h-4 w-4" /> Print kitchen ticket</button>
          {role === 'admin' && o.payment_status === 'paid' && <button onClick={refund} disabled={busy} className="btn-danger">Refund</button>}
        </PageHeader>
        {!live && <p className="mb-4 rounded-xl bg-red-50 p-4 text-sm text-chilli"><strong>Do not prepare.</strong> Payment status: {PAYMENT_LABELS[o.payment_status]}.</p>}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <StatusChip s={o.status} />
          {live && NEXT_STEPS[o.status].filter((s) => s !== (o.fulfilment === 'delivery' ? 'ready_for_collection' : 'out_for_delivery')).map((s) => (
            <button key={s} disabled={busy} onClick={() => setStatus(s)} className={s === 'cancelled' ? 'btn-outline !border-chilli/40 !text-chilli' : 'btn-primary'}>
              {s === 'accepted' ? 'Accept order' : s === 'cancelled' ? (o.status === 'new' ? 'Reject order' : 'Cancel') : `Mark ${STATUS_LABELS[s]}`}
            </button>
          ))}
        </div>
      </div>

      {/* Kitchen ticket (also the printable view) */}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="card p-5 print:shadow-none print:ring-0">
          <div className="hidden print:block"><p className="text-2xl font-bold">{o.order_number}</p><p className="text-lg font-bold uppercase">{o.fulfilment}</p></div>
          <p className="text-lg font-semibold">{o.fulfilment === 'delivery' ? 'DELIVERY' : 'COLLECTION'}: {formatDate(o.scheduled_date)} {o.slot_start.slice(0, 5)}–{o.slot_end.slice(0, 5)}</p>
          <ul className="mt-4 divide-y divide-emerald-900/10">
            {o.order_items.map((i) => (
              <li key={i.id} className="py-3">
                <div className="flex justify-between gap-3 text-base"><span><strong className="text-xl">{i.quantity}×</strong> {i.item_name}{i.variant_name ? ` (${i.variant_name})` : ''}</span><span className="print:hidden">{gbp(i.line_total_pence)}</span></div>
                {i.order_item_extras.length > 0 && <p className="text-ink/70">+ {i.order_item_extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', ')}</p>}
                {i.special_instructions && <p className="font-semibold text-chilli">NOTE: {i.special_instructions}</p>}
                <p className="text-xs text-amber-800">Allergens: {(i.menu_item_id && allergens[i.menu_item_id]?.join(', ')) || 'not recorded'}</p>
              </li>
            ))}
          </ul>
          {o.order_notes && <p className="mt-3 rounded-lg bg-gold-300/30 p-3 font-semibold">Order note: {o.order_notes}</p>}
          <dl className="mt-4 space-y-1 border-t border-emerald-900/10 pt-3 text-sm">
            <div className="flex justify-between"><dt>Items</dt><dd>{gbp(o.items_subtotal_pence)}</dd></div>
            {o.extras_total_pence > 0 && <div className="flex justify-between"><dt>Extras</dt><dd>{gbp(o.extras_total_pence)}</dd></div>}
            {o.discount_pence > 0 && <div className="flex justify-between"><dt>Discount {o.discount_code && `(${o.discount_code})`}</dt><dd>−{gbp(o.discount_pence)}</dd></div>}
            {o.fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{gbp(o.delivery_fee_pence)}</dd></div>}
            <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{gbp(o.total_pence)} · {PAYMENT_LABELS[o.payment_status]}</dd></div>
          </dl>
        </div>
        <div className="space-y-4">
          <div className="card p-5 text-sm">
            <h3 className="mb-2 font-semibold text-emerald-900">Customer</h3>
            <p>{o.customer_name}</p>
            <p><a href={`tel:${o.customer_phone}`} className="text-emerald-800 underline">{o.customer_phone}</a></p>
            <p className="break-all"><a href={`mailto:${o.customer_email}`} className="text-emerald-800 underline">{o.customer_email}</a></p>
            {o.fulfilment === 'delivery' && (
              <div className="mt-3">
                <h3 className="mb-1 font-semibold text-emerald-900">Delivery address</h3>
                <p>{[o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(', ')}</p>
                {o.delivery_instructions && <p className="mt-1 italic">“{o.delivery_instructions}”</p>}
                {o.postcode && <a className="mt-1 inline-block text-emerald-800 underline no-print" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([o.address_line1, o.postcode].join(' '))}`}>Open in Maps</a>}
              </div>
            )}
          </div>
          <div className="card p-5 text-sm no-print">
            <h3 className="mb-2 font-semibold text-emerald-900">History</h3>
            <ul className="space-y-1.5">{o.order_status_history.map((h, i) => <li key={i}><span className="text-ink/50">{formatDateTime(h.created_at)}</span> · {STATUS_LABELS[h.status]}{h.note && <span className="block text-xs text-ink/60">{h.note}</span>}</li>)}</ul>
            {o.payments.length > 0 && (
              <>
                <h3 className="mb-1 mt-4 font-semibold text-emerald-900">Payments</h3>
                <ul className="space-y-1">{o.payments.map((p, i) => <li key={i}>{p.status} · {gbp(p.amount_pence)} <span className="block break-all text-xs text-ink/50">{p.stripe_payment_intent_id}</span></li>)}</ul>
              </>
            )}
          </div>
        </div>
      </div>
      {toast.node}
    </div>
  )
}
