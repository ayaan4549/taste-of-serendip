import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, BellRing, CheckCircle2, Copy, Download, FlaskConical, HelpCircle, ImageIcon, Link2, MessageSquare, Plus, Printer, RefreshCw, Search, Send, Trash2, Wallet, XCircle } from 'lucide-react'
import { supabase, callFunction } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp, londonToday, toPence, toPounds, whatsappLink } from '@/lib/format'
import { OCCASION_LABEL, ORDER_TYPE_LABELS, PAYMENT_LABELS, STATUS_LABELS, UNIT_LABELS, type OrderStatus, type OrderType, type PaymentStatus } from '@/lib/types'
import { Field, Modal, PageHeader, statusColour, useToast } from './shared'
import { useOrdersRealtime } from './realtime'
import { useCosting, type Costing } from './costing/data'
import { costLines, snapshotOrderCosts, type CostLineIn } from './costing/quote'
import { pounds as money, pct as pctFmt } from '@/lib/costing'

export interface OrderRow {
  id: string; order_number: string; order_type: OrderType; is_test: boolean
  customer_name: string; customer_email: string; customer_phone: string
  fulfilment: 'collection' | 'delivery'; scheduled_date: string; slot_start: string; slot_end: string
  total_pence: number; amount_paid_pence: number; deposit_pence: number | null; deposit_due_at: string | null
  status: OrderStatus; payment_status: PaymentStatus; payment_method: string; created_at: string
}

export const COLS = 'id, order_number, order_type, is_test, customer_name, customer_email, customer_phone, fulfilment, scheduled_date, slot_start, slot_end, total_pence, amount_paid_pence, deposit_pence, deposit_due_at, status, payment_status, payment_method, created_at'
export const REQUEST_STATUSES: OrderStatus[] = ['pending_approval', 'info_requested', 'cancellation_requested']
/** Orders the kitchen should cook: confirmed by deposit (or legacy paid orders). */
export const KITCHEN_STATUSES: OrderStatus[] = ['confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery', 'new', 'accepted']
const CLOSED: OrderStatus[] = ['completed', 'declined', 'cancelled', 'refunded']
const LEGACY_LIVE = ['paid', 'pay_on_collection', 'partially_refunded']
const isKitchen = (o: Pick<OrderRow, 'status' | 'payment_status'>) => ['confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery'].includes(o.status) || (['new', 'accepted'].includes(o.status) && LEGACY_LIVE.includes(o.payment_status))

export function StatusChip({ s }: { s: OrderStatus }) {
  return <span className={`chip ${statusColour[s] ?? 'bg-ink/10'}`}>{STATUS_LABELS[s] ?? s}</span>
}
export function TypeChip({ t, test }: { t: OrderType; test?: boolean }) {
  const c = t === 'event' ? 'bg-violet-100 text-violet-800' : t === 'special' ? 'bg-pink-100 text-pink-800' : t === 'weekend' ? 'bg-gold-300/50 text-emerald-950' : 'bg-cream-200 text-ink/70'
  return <span className="inline-flex flex-wrap gap-1"><span className={`chip ${c}`}>{ORDER_TYPE_LABELS[t]}</span>{test && <span className="chip bg-sky-100 text-sky-800">TEST</span>}</span>
}

// ===================================================================== Overview
export function Overview() {
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [alert, setAlert] = useState(false)
  const [lastCount, setLastCount] = useState<number | null>(null)
  const today = londonToday()

  const load = useCallback(async () => {
    const { data } = await supabase.from('orders').select(COLS)
      .or(`status.in.(pending_approval,info_requested,cancellation_requested,awaiting_deposit,refund_pending),scheduled_date.gte.${today}`)
      .order('scheduled_date').order('slot_start').limit(500)
    const rows = (data ?? []) as OrderRow[]
    setOrders(rows)
    const n = rows.filter((o) => o.status === 'pending_approval').length
    setLastCount((prev) => { if (prev !== null && n > prev) setAlert(true); return n })
  }, [today])
  useEffect(() => { void load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  useOrdersRealtime(() => { void load() })

  const real = orders.filter((o) => !o.is_test)
  const requests = orders.filter((o) => REQUEST_STATUSES.includes(o.status))
  const awaiting = orders.filter((o) => o.status === 'awaiting_deposit')
  const todayKitchen = orders.filter((o) => o.scheduled_date === today && isKitchen(o))
  const upcoming = orders.filter((o) => o.scheduled_date > today && isKitchen(o))
  const owed = real.filter((o) => isKitchen(o) && o.total_pence > o.amount_paid_pence).reduce((a, o) => a + o.total_pence - o.amount_paid_pence, 0)
  const stats: { label: string; value: ReactNode; to: string; hot?: boolean }[] = [
    { label: 'Requests to review', value: requests.length, to: '/admin/orders?tab=requests', hot: requests.length > 0 },
    { label: 'Awaiting deposit', value: awaiting.length, to: '/admin/orders?tab=deposit' },
    { label: "Today's confirmed orders", value: todayKitchen.length, to: '/admin/kitchen' },
    { label: 'Upcoming confirmed', value: upcoming.length, to: '/admin/orders?tab=confirmed' },
    { label: 'Balances outstanding', value: gbp(owed), to: '/admin/balances' },
    { label: 'Refunds to decide', value: orders.filter((o) => o.status === 'refund_pending').length, to: '/admin/orders?tab=closed' },
  ]

  return (
    <div>
      <PageHeader title="Dashboard Overview"><button onClick={load} className="btn-outline"><RefreshCw className="h-4 w-4" /> Refresh</button></PageHeader>
      {alert && <button onClick={() => setAlert(false)} className="mb-4 flex w-full items-center gap-3 rounded-xl bg-gold-400 p-4 text-left font-semibold text-emerald-950 animate-pulse"><BellRing className="h-5 w-5" /> New order request received! (tap to dismiss)</button>}
      {lastCount !== null && <p className="sr-only" aria-live="polite">{lastCount} requests waiting</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {stats.map((s) => <Link key={s.label} to={s.to} className={`card p-4 hover:ring-2 hover:ring-emerald-700/20 ${s.hot ? 'ring-2 ring-gold-500' : ''}`}><p className="text-xs text-ink/60">{s.label}</p><p className="mt-1 font-display text-3xl font-semibold text-emerald-900">{s.value}</p></Link>)}
      </div>
      <h2 className="mb-3 mt-8 font-display text-2xl font-semibold text-emerald-900">Requests waiting for your decision</h2>
      <OrderTable rows={requests} empty="No requests waiting. New requests appear here automatically." />
      <h2 className="mb-3 mt-8 font-display text-2xl font-semibold text-emerald-900">Today's confirmed orders</h2>
      <OrderTable rows={todayKitchen} empty="No confirmed orders for today." />
      <h2 className="mb-3 mt-8 font-display text-2xl font-semibold text-emerald-900">Accepted, waiting for deposit</h2>
      <OrderTable rows={awaiting} empty="Nothing waiting for a deposit." />
    </div>
  )
}

export function OrderTable({ rows, empty }: { rows: OrderRow[]; empty: string }) {
  if (!rows.length) return <p className="card p-6 text-ink/60">{empty}</p>
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[820px] text-sm">
        <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50">
          <tr><th className="p-3">Order</th><th className="p-3">Category</th><th className="p-3">Customer</th><th className="p-3">For</th><th className="p-3">Total</th><th className="p-3">Paid</th><th className="p-3">Status</th></tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className="border-b border-emerald-900/5 hover:bg-cream-100">
              <td className="p-3"><Link to={`/admin/orders/${o.id}`} className="font-semibold text-emerald-800 underline">{o.order_number}</Link><span className="block text-xs text-ink/45">{formatDateTime(o.created_at)}</span></td>
              <td className="p-3"><TypeChip t={o.order_type} test={o.is_test} /></td>
              <td className="p-3">{o.customer_name}</td>
              <td className="p-3">{formatDate(o.scheduled_date)} {o.slot_start.slice(0, 5)}<span className="block text-xs capitalize text-ink/50">{o.fulfilment}</span></td>
              <td className="p-3">{o.total_pence ? gbp(o.total_pence) : <span className="text-ink/45">Quote needed</span>}</td>
              <td className="p-3 text-xs">{gbp(o.amount_paid_pence)}{o.deposit_pence !== null && <span className="block text-ink/50">deposit {gbp(o.deposit_pence)}</span>}</td>
              <td className="p-3"><StatusChip s={o.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ===================================================================== Orders list (inbox)
const TABS: { key: string; label: string; statuses: OrderStatus[] | null }[] = [
  { key: 'requests', label: 'Requests', statuses: REQUEST_STATUSES },
  { key: 'deposit', label: 'Awaiting deposit', statuses: ['awaiting_deposit'] },
  { key: 'confirmed', label: 'Confirmed & in progress', statuses: KITCHEN_STATUSES },
  { key: 'completed', label: 'Completed', statuses: ['completed'] },
  { key: 'closed', label: 'Declined / cancelled / refunds', statuses: ['declined', 'cancelled', 'refund_pending', 'refunded'] },
  { key: 'all', label: 'All', statuses: null },
]

export function OrdersList() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.key === params.get('tab')) ?? TABS[0]
  const [rows, setRows] = useState<OrderRow[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [fulfilment, setFulfilment] = useState('')
  const [tests, setTests] = useState<'include' | 'hide' | 'only'>('include')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    let query = supabase.from('orders').select(COLS).order(tab.key === 'requests' || tab.key === 'deposit' ? 'created_at' : 'scheduled_date', { ascending: tab.key !== 'all' && tab.key !== 'completed' && tab.key !== 'closed' }).limit(300)
    const term = q.trim().replace(/[%,()]/g, '')
    if (term) query = query.or(`order_number.ilike.%${term}%,customer_name.ilike.%${term}%,customer_email.ilike.%${term}%,customer_phone.ilike.%${term}%`)
    if (tab.statuses) query = query.in('status', tab.statuses)
    if (type) query = query.eq('order_type', type)
    if (fulfilment) query = query.eq('fulfilment', fulfilment)
    if (from) query = query.gte('scheduled_date', from)
    if (to) query = query.lte('scheduled_date', to)
    if (tests === 'hide') query = query.eq('is_test', false)
    if (tests === 'only') query = query.eq('is_test', true)
    const { data } = await query
    let list = (data ?? []) as OrderRow[]
    if (tab.key === 'confirmed') list = list.filter(isKitchen)
    setRows(list)
    setLoading(false)
    const c: Record<string, number> = {}
    await Promise.all(TABS.filter((t) => t.statuses && t.key !== 'completed').map(async (t) => {
      const { count } = await supabase.from('orders').select('id', { count: 'exact', head: true }).in('status', t.statuses!)
      c[t.key] = count ?? 0
    }))
    setCounts(c)
  }, [q, tab, type, from, to, fulfilment, tests])
  useOrdersRealtime(() => { void load() })
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t) }, [load])

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Order,Category,Test,Placed,Customer,Email,Phone,Type,Date,Time,Total (GBP),Deposit (GBP),Paid (GBP),Payment,Status',
      ...rows.map((o) => [o.order_number, ORDER_TYPE_LABELS[o.order_type], o.is_test ? 'TEST' : '', o.created_at, o.customer_name, o.customer_email, o.customer_phone, o.fulfilment, o.scheduled_date, o.slot_start.slice(0, 5), (o.total_pence / 100).toFixed(2), o.deposit_pence === null ? '' : (o.deposit_pence / 100).toFixed(2), (o.amount_paid_pence / 100).toFixed(2), PAYMENT_LABELS[o.payment_status], STATUS_LABELS[o.status]].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `orders-${londonToday()}.csv`; a.click()
  }

  return (
    <div>
      <PageHeader title="Orders & Requests">
        <button onClick={load} className="btn-outline no-print"><RefreshCw className="h-4 w-4" /> Refresh</button>
        <button onClick={exportCsv} disabled={!rows.length} className="btn-outline no-print"><Download className="h-4 w-4" /> Export CSV</button>
        <button onClick={() => window.print()} className="btn-outline no-print"><Printer className="h-4 w-4" /> Print list</button>
      </PageHeader>
      <div className="mb-4 flex gap-2 overflow-x-auto pb-1 no-print" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={t.key === tab.key} onClick={() => setParams({ tab: t.key })} className={`chip shrink-0 px-4 py-2 ${t.key === tab.key ? 'bg-emerald-800 text-white' : 'bg-cream-200'}`}>
            {t.label}{counts[t.key] ? <span className={`ml-1.5 rounded-full px-1.5 text-xs ${t.key === 'requests' ? 'bg-gold-400 text-emerald-950' : 'bg-white/30'}`}>{counts[t.key]}</span> : null}
          </button>
        ))}
      </div>
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 no-print">
        <div className="relative sm:col-span-2"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order number, name, email or phone" className="input pl-9" /></div>
        <select value={type} onChange={(e) => setType(e.target.value)} className="input" aria-label="Category"><option value="">All categories</option>{Object.entries(ORDER_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <select value={fulfilment} onChange={(e) => setFulfilment(e.target.value)} className="input" aria-label="Collection or delivery"><option value="">Collection &amp; delivery</option><option value="collection">Collection</option><option value="delivery">Delivery</option></select>
        <label className="text-xs text-ink/60">Date from <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input mt-1" /></label>
        <label className="text-xs text-ink/60">Date to <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input mt-1" /></label>
        <select value={tests} onChange={(e) => setTests(e.target.value as typeof tests)} className="input self-end" aria-label="Test orders"><option value="include">Include test orders</option><option value="hide">Hide test orders</option><option value="only">Only test orders</option></select>
      </div>
      <p className="mb-2 text-sm text-ink/60">{rows.length} order{rows.length === 1 ? '' : 's'}</p>
      {loading ? <p className="text-ink/60">Loading…</p> : <OrderTable rows={rows} empty="Nothing here." />}
    </div>
  )
}

// ===================================================================== Order detail
interface QuoteLine { key: string; description: string; quantity: string; unit: string; price: string; menu_item_id: string | null; bulk_option_id: string | null; cost?: string }
interface FullOrder extends OrderRow {
  address_line1: string | null; address_line2: string | null; city: string | null; postcode: string | null
  delivery_instructions: string | null; order_notes: string | null; admin_notes: string | null
  items_subtotal_pence: number; extras_total_pence: number; delivery_fee_pence: number; discount_pence: number; discount_code: string | null
  suggested_deposit_pence: number | null; balance_due_at: string | null; decline_reason: string | null; cancellation_reason: string | null; quote_sent_at: string | null; quote_notes: string | null
  order_items: { id: string; menu_item_id: string | null; item_name: string; variant_name: string | null; unit: string | null; quantity: number; line_total_pence: number; special_instructions: string | null; order_item_extras: { name: string; quantity: number }[]; order_item_choices?: { group_heading: string; option_name: string; quantity: number; premium_pence: number; sort_order: number }[] }[]
  order_status_history: { status: OrderStatus; note: string | null; created_at: string }[]
  payments: { id: string; status: string; kind: string | null; method: string | null; verification: string | null; amount_pence: number; reference: string | null; note: string | null; paid_at: string | null; recorded_by_email: string | null; stripe_payment_intent_id: string | null; created_at: string }[]
  order_messages: { id: string; direction: string; kind: string; subject: string | null; body: string; email_status: string; created_by_email: string | null; created_at: string }[]
  special_order_details: null | { occasion: string; occasion_other: string | null; guests: number | null; preferred_time: string | null; budget_pence: number | null; dietary_requirements: string | null; allergy_info: string | null; special_instructions: string | null; packaging_notes: string | null; estimated_total_pence: number | null; requested_items: { name: string; quantity: number; unit?: string; label?: string | null; notes?: string | null; custom?: boolean; menu_item_id?: string | null; bulk_option_id?: string | null; unit_price_pence?: number | null }[]; photo_path: string | null }
  quote_lines: { id: string; description: string; quantity: number; unit: string | null; unit_price_pence: number; menu_item_id: string | null; bulk_option_id: string | null; sort_order: number }[]
}

const DECLINE_REASONS = ['Fully booked on that date', 'We can’t make this dish for that date', 'Not enough notice', 'Outside our delivery area', 'Kitchen closed on that date']
const EMAIL_LABEL: Record<string, string> = { not_sent_email_off: 'Not sent: email is switched off', sent: 'Emailed', failed: 'Email failed', not_applicable: '' }
const METHOD_LABEL: Record<string, string> = { cash: 'Cash', bank_transfer: 'Bank transfer', card_terminal: 'Card machine', other: 'Other', stripe: 'Card (Stripe)' }
const newKey = () => Math.random().toString(36).slice(2)
const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null)

export function OrderDetail() {
  const { id } = useParams()
  const { role } = useOutletContext<{ role: string }>()
  const isAdmin = role === 'admin'
  const { c: costing } = useCosting(isAdmin)
  const [o, setO] = useState<FullOrder | null>(null)
  const [allergens, setAllergens] = useState<Record<string, string[]>>({})
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState<null | 'accept' | 'decline' | 'info' | 'send_quote' | 'payment' | 'refund' | 'cancel' | 'message'>(null)
  const [lastMsg, setLastMsg] = useState<{ subject: string | null; body: string; email_status: string; link?: string } | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [photo, setPhoto] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [adminNotes, setAdminNotes] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    const { data } = await supabase.from('orders').select('*, order_items(*, order_item_extras(*), order_item_choices(*)), order_status_history(*), payments(*), order_messages(*), special_order_details(*), quote_lines(*)').eq('id', id!).single()
    if (!data) return
    const order = data as unknown as FullOrder
    if (Array.isArray(order.special_order_details)) order.special_order_details = (order.special_order_details as unknown as FullOrder['special_order_details'][])[0] ?? null
    order.order_status_history.sort((a, b) => a.created_at.localeCompare(b.created_at))
    order.order_messages.sort((a, b) => a.created_at.localeCompare(b.created_at))
    order.payments.sort((a, b) => a.created_at.localeCompare(b.created_at))
    order.quote_lines.sort((a, b) => a.sort_order - b.sort_order)
    setO(order); setAdminNotes(order.admin_notes ?? '')
    const ids = order.order_items.map((i) => i.menu_item_id).filter(Boolean) as string[]
    if (ids.length) {
      const { data: al } = await supabase.from('item_allergens').select('menu_item_id, presence, allergens(name)').in('menu_item_id', ids)
      const map: Record<string, string[]> = {}
      for (const a of (al ?? []) as unknown as { menu_item_id: string; presence: string; allergens: { name: string } }[]) (map[a.menu_item_id] ??= []).push(a.presence === 'may_contain' ? `may contain ${a.allergens.name}` : a.allergens.name)
      setAllergens(map)
    }
  }, [id])
  useEffect(() => { void load() }, [load])

  async function act(action: string, body: Record<string, unknown> = {}, success?: string) {
    if (!o) return null
    setBusy(true)
    try {
      const r = await callFunction<{ ok?: boolean; message?: { subject: string | null; body: string; email_status: string; link?: string } | null; link?: string }>('admin-orders', { action, order_id: o.id, ...body }, true)
      if (r.message) setLastMsg(r.message)
      if (success) toast.ok(success)
      setModal(null)
      await load()
      setBusy(false)
      return r
    } catch (e) { toast.fail(e); setBusy(false); return null }
  }
  async function getLink() { const r = await callFunction<{ link: string }>('admin-orders', { action: 'get_link', order_id: o!.id }, true).catch((e) => { toast.fail(e); return null }); if (r) setLink(r.link) }
  async function getPhoto() { const r = await callFunction<{ url: string | null }>('admin-orders', { action: 'photo_url', order_id: o!.id }, true).catch((e) => { toast.fail(e); return null }); setPhoto(r?.url ?? null) }

  if (!o) return <p className="text-ink/60">Loading…</p>
  const special = o.order_type === 'special' || o.order_type === 'event'
  const open = o.status === 'pending_approval' || o.status === 'info_requested'
  const balance = o.total_pence - o.amount_paid_pence
  const kitchenNext: Record<string, OrderStatus[]> = { confirmed: ['preparing'], preparing: [o.fulfilment === 'delivery' ? 'out_for_delivery' : 'ready_for_collection'], ready_for_collection: ['completed'], out_for_delivery: ['completed'] }
  const canTakePayment = isAdmin && balance > 0 && ['awaiting_deposit', 'confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery', 'completed', 'cancellation_requested'].includes(o.status)
  const d = o.special_order_details

  return (
    <div>
      <div className="no-print">
        <Link to="/admin/orders" className="mb-4 inline-flex items-center gap-1 text-sm text-emerald-800"><ArrowLeft className="h-4 w-4" /> Orders &amp; requests</Link>
        <PageHeader title={o.order_number}>
          <button onClick={getLink} className="btn-outline"><Link2 className="h-4 w-4" /> Customer link</button>
          <button onClick={() => window.print()} className="btn-outline"><Printer className="h-4 w-4" /> Print ticket</button>
        </PageHeader>
        <div className="mb-4 flex flex-wrap items-center gap-2"><StatusChip s={o.status} /><TypeChip t={o.order_type} test={o.is_test} /><span className="chip bg-cream-200">{PAYMENT_LABELS[o.payment_status]}</span></div>
        {o.is_test && <p className="mb-4 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 p-3 text-sm font-semibold text-sky-800"><FlaskConical className="mr-1 inline h-4 w-4" />Test order: excluded from reports, and no customer emails are sent for it.</p>}
        {link && <CopyBox title="Private link for this customer" text={link} onClose={() => setLink(null)} phone={o.customer_phone} />}
        {lastMsg && <MessageResult m={lastMsg} phone={o.customer_phone} onClose={() => setLastMsg(null)} />}

        {/* Decision panel */}
        <div className="card mb-6 p-5">
          {open && <p className="mb-3 text-sm text-ink/70"><strong>This is a request.</strong> Nothing has been charged. {special ? 'Build a quote below, then send it with a deposit amount.' : 'Accept it to ask the customer for a deposit, or decline it.'}</p>}
          {o.status === 'awaiting_deposit' && <p className="mb-3 text-sm text-ink/70">Accepted. Waiting for the deposit of <strong>{gbp(o.deposit_pence ?? 0)}</strong>{o.deposit_due_at ? ` by ${formatDateTime(o.deposit_due_at)}` : ''}. <strong>Do not prepare yet.</strong></p>}
          {o.status === 'cancellation_requested' && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-chilli">The customer asked to cancel{o.cancellation_reason ? `: “${o.cancellation_reason}”` : '.'} Decide below.</p>}
          {o.status === 'refund_pending' && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-chilli">Cancelled with {gbp(o.amount_paid_pence)} still held. Issue a refund (full or partial) or record your decision in a note.</p>}
          {o.status === 'declined' && o.decline_reason && <p className="mb-3 text-sm">Declined: {o.decline_reason}</p>}
          <div className="flex flex-wrap gap-2">
            {isAdmin && open && !special && <button disabled={busy} onClick={() => setModal('accept')} className="btn-primary"><CheckCircle2 className="h-4 w-4" />Accept &amp; request deposit</button>}
            {isAdmin && (open || (o.status === 'awaiting_deposit' && o.amount_paid_pence === 0)) && <button disabled={busy} onClick={() => setModal('decline')} className="btn-outline !border-chilli/40 !text-chilli"><XCircle className="h-4 w-4" />Decline</button>}
            {isAdmin && open && <button disabled={busy} onClick={() => setModal('info')} className="btn-outline"><HelpCircle className="h-4 w-4" />Ask for more information</button>}
            {(kitchenNext[o.status] ?? []).map((s) => <button key={s} disabled={busy} onClick={() => act('set_status', { status: s }, `Marked ${STATUS_LABELS[s]}`)} className="btn-primary">Mark {STATUS_LABELS[s]}</button>)}
            {isAdmin && o.status === 'cancellation_requested' && <><button disabled={busy} onClick={() => setModal('cancel')} className="btn-outline !text-chilli">Approve cancellation</button><button disabled={busy} onClick={() => act('keep_order', {}, 'Order kept')} className="btn-outline">Keep the order</button></>}
            {canTakePayment && <button disabled={busy} onClick={() => setModal('payment')} className="btn-outline"><Wallet className="h-4 w-4" />Record cash / bank payment</button>}
            {isAdmin && o.amount_paid_pence > 0 && <button disabled={busy} onClick={() => setModal('refund')} className="btn-outline">Refund</button>}
            {isAdmin && balance > 0 && KITCHEN_STATUSES.includes(o.status) && o.amount_paid_pence > 0 && <button disabled={busy} onClick={() => act('balance_reminder', {}, 'Reminder saved')} className="btn-ghost">Send balance reminder</button>}
            {isAdmin && !CLOSED.includes(o.status) && o.status !== 'refund_pending' && o.status !== 'cancellation_requested' && <button disabled={busy} onClick={() => setModal('cancel')} className="btn-ghost text-chilli">Cancel order</button>}
          </div>
          {!isAdmin && <p className="mt-3 text-xs text-ink/55">Only administrators can accept, decline, quote, take payments or refund. You can update kitchen progress and add notes.</p>}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {/* Special / event request */}
          {d && (
            <div className="card p-5 text-sm no-print">
              <h3 className="mb-2 font-display text-xl font-semibold text-emerald-900">{o.order_type === 'event' ? 'Event catering request' : 'Special order request'}</h3>
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                <div><dt className="inline text-ink/55">Occasion: </dt><dd className="inline">{d.occasion === 'other' && d.occasion_other ? d.occasion_other : OCCASION_LABEL[d.occasion] ?? d.occasion}</dd></div>
                <div><dt className="inline text-ink/55">Guests: </dt><dd className="inline">{d.guests ?? '-'}</dd></div>
                <div><dt className="inline text-ink/55">Preferred time: </dt><dd className="inline">{d.preferred_time?.slice(0, 5) ?? o.slot_start.slice(0, 5)}</dd></div>
                <div><dt className="inline text-ink/55">Budget: </dt><dd className="inline">{d.budget_pence !== null ? gbp(d.budget_pence) : '-'}</dd></div>
                {d.estimated_total_pence !== null && <div><dt className="inline text-ink/55">Customer saw estimate: </dt><dd className="inline">{gbp(d.estimated_total_pence)}</dd></div>}
              </dl>
              {d.requested_items.length > 0 && <ul className="mt-3 divide-y divide-emerald-900/10 rounded-lg bg-cream-100 px-3">{d.requested_items.map((r, i) => <li key={i} className="py-2"><strong>{r.quantity} {r.unit ? UNIT_LABELS[r.unit] ?? r.unit : ''}</strong> · {r.name}{r.label ? ` (${r.label})` : ''}{r.custom && <span className="chip ml-1 bg-pink-100 text-pink-800">custom</span>}{r.unit_price_pence != null && <span className="text-ink/50"> · list price {gbp(r.unit_price_pence)}</span>}{r.notes && <span className="block text-ink/60">{r.notes}</span>}</li>)}</ul>}
              {d.dietary_requirements && <p className="mt-2"><strong>Dietary:</strong> {d.dietary_requirements}</p>}
              {d.allergy_info && <p className="mt-1 font-semibold text-chilli">Allergies: {d.allergy_info}</p>}
              {d.special_instructions && <p className="mt-1 whitespace-pre-line"><strong>Instructions:</strong> {d.special_instructions}</p>}
              {d.packaging_notes && <p className="mt-1"><strong>Packaging:</strong> {d.packaging_notes}</p>}
              {d.photo_path && (photo ? <img src={photo} alt="Customer reference" className="mt-3 max-h-80 rounded-lg" /> : <button onClick={getPhoto} className="btn-ghost mt-2"><ImageIcon className="h-4 w-4" />View reference photo</button>)}
            </div>
          )}

          {special && isAdmin && <QuoteBuilder o={o} busy={busy} onSaved={load} onSend={() => setModal('send_quote')} toast={toast} costing={costing} />}

          {/* Kitchen ticket */}
          <div className="card p-5 print:shadow-none print:ring-0">
            <div className="hidden print:block"><p className="text-2xl font-bold">{o.order_number}{o.is_test ? ' (TEST)' : ''}</p><p className="text-lg font-bold uppercase">{ORDER_TYPE_LABELS[o.order_type]} · {o.fulfilment}</p></div>
            <p className="text-lg font-semibold">{o.fulfilment === 'delivery' ? 'DELIVERY' : 'COLLECTION'}: {formatDate(o.scheduled_date)} {o.slot_start.slice(0, 5)}{o.slot_end && o.slot_end !== o.slot_start ? `–${o.slot_end.slice(0, 5)}` : ''}</p>
            {!o.order_items.length && <p className="mt-3 text-sm text-ink/60">No order lines yet{special ? ': they are created when you send the quote.' : '.'}</p>}
            <ul className="mt-4 divide-y divide-emerald-900/10">
              {o.order_items.map((i) => (
                <li key={i.id} className="py-3">
                  <div className="flex justify-between gap-3 text-base"><span><strong className="text-xl">{i.quantity}{i.unit ? ` ${UNIT_LABELS[i.unit] ?? i.unit}` : '×'}</strong> {i.item_name}{i.variant_name ? ` (${i.variant_name})` : ''}</span><span className="print:hidden">{gbp(i.line_total_pence)}</span></div>
                  {i.order_item_choices?.length ? <ChoiceList choices={i.order_item_choices} /> : null}
                  {i.order_item_extras?.length > 0 && <p className="text-ink/70">+ {i.order_item_extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', ')}</p>}
                  {i.special_instructions && <p className="font-semibold text-chilli">NOTE: {i.special_instructions}</p>}
                  <p className="text-xs text-amber-800">Allergens: {(i.menu_item_id && allergens[i.menu_item_id]?.join(', ')) || 'not recorded'}</p>
                </li>
              ))}
            </ul>
            {d?.allergy_info && <p className="mt-2 font-bold text-chilli print:block">CUSTOMER ALLERGIES: {d.allergy_info}</p>}
            {o.order_notes && <p className="mt-3 rounded-lg bg-gold-300/30 p-3 font-semibold">Order note: {o.order_notes}</p>}
            <dl className="mt-4 space-y-1 border-t border-emerald-900/10 pt-3 text-sm">
              <div className="flex justify-between"><dt>Items</dt><dd>{gbp(o.items_subtotal_pence)}</dd></div>
              {o.extras_total_pence > 0 && <div className="flex justify-between"><dt>Extras &amp; premium choices</dt><dd>{gbp(o.extras_total_pence)}</dd></div>}
              {o.discount_pence > 0 && <div className="flex justify-between"><dt>Discount {o.discount_code && `(${o.discount_code})`}</dt><dd>−{gbp(o.discount_pence)}</dd></div>}
              {o.fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{gbp(o.delivery_fee_pence)}</dd></div>}
              <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{gbp(o.total_pence)}</dd></div>
              <div className="flex justify-between"><dt>Deposit</dt><dd>{o.deposit_pence !== null ? gbp(o.deposit_pence) : o.suggested_deposit_pence !== null ? `suggested ${gbp(o.suggested_deposit_pence)}` : '-'}</dd></div>
              <div className="flex justify-between"><dt>Paid</dt><dd>{gbp(o.amount_paid_pence)}</dd></div>
              <div className="flex justify-between font-semibold"><dt>Balance outstanding</dt><dd>{gbp(Math.max(0, balance))}</dd></div>
            </dl>
          </div>

          {/* Payments ledger */}
          <div className="card p-5 text-sm no-print">
            <h3 className="mb-2 font-display text-xl font-semibold text-emerald-900">Payments</h3>
            {!o.payments.length ? <p className="text-ink/60">No payments yet.</p> : (
              <table className="w-full text-left">
                <thead className="text-xs uppercase text-ink/50"><tr><th className="py-1">When</th><th>Type</th><th>Method</th><th>Verified by</th><th className="text-right">Amount</th></tr></thead>
                <tbody>{o.payments.map((p) => (
                  <tr key={p.id} className="border-t border-emerald-900/5 align-top">
                    <td className="py-2">{formatDateTime(p.paid_at ?? p.created_at)}</td>
                    <td className="capitalize">{p.kind ?? 'payment'}{p.status !== 'succeeded' && <span className="block text-xs text-ink/50">{p.status}</span>}</td>
                    <td>{METHOD_LABEL[p.method ?? ''] ?? p.method ?? 'Card'}{p.reference && <span className="block break-all text-xs text-ink/50">Ref: {p.reference}</span>}{p.note && <span className="block text-xs text-ink/50">{p.note}</span>}</td>
                    <td className="text-xs">{p.verification === 'manual_admin' ? <span className="chip bg-amber-100 text-amber-800">Manually verified by admin{p.recorded_by_email ? ` (${p.recorded_by_email})` : ''}</span> : p.verification === 'stripe_webhook' ? <span className="chip bg-emerald-50 text-emerald-800">Confirmed by Stripe</span> : <span className="chip bg-ink/10">Not confirmed</span>}</td>
                    <td className="text-right font-semibold">{p.amount_pence < 0 ? `−${gbp(-p.amount_pence)}` : gbp(p.amount_pence)}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
        </div>

        <div className="space-y-4 no-print">
          <div className="card p-5 text-sm">
            <h3 className="mb-2 font-semibold text-emerald-900">Customer</h3>
            <p>{o.customer_name}</p>
            <p><a href={`tel:${o.customer_phone}`} className="text-emerald-800 underline">{o.customer_phone}</a></p>
            <p className="break-all"><a href={`mailto:${o.customer_email}`} className="text-emerald-800 underline">{o.customer_email}</a></p>
            {o.fulfilment === 'delivery' && (
              <div className="mt-3"><h3 className="mb-1 font-semibold text-emerald-900">Delivery address</h3><p>{[o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(', ')}</p>{o.delivery_instructions && <p className="mt-1 italic">“{o.delivery_instructions}”</p>}</div>
            )}
          </div>

          {/* Messages */}
          <div className="card p-5 text-sm">
            <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold text-emerald-900"><MessageSquare className="mr-1 inline h-4 w-4" />Messages</h3>{isAdmin && <button onClick={() => setModal('message')} className="btn-ghost !px-2 !py-1 text-xs"><Send className="h-3 w-3" />Message customer</button>}</div>
            <ul className="max-h-[420px] space-y-2 overflow-y-auto">
              {o.order_messages.map((m) => (
                <li key={m.id} className={`rounded-lg p-2 ${m.direction === 'from_customer' ? 'bg-emerald-50' : m.direction === 'internal' ? 'border border-dashed border-ink/20 bg-white' : 'bg-cream-100'}`}>
                  <p className="text-xs text-ink/50">{m.direction === 'from_customer' ? 'Customer' : m.direction === 'internal' ? `Internal note · ${m.created_by_email ?? ''}` : `To customer · ${m.kind.replace(/_/g, ' ')}`} · {formatDateTime(m.created_at)}</p>
                  <p className="whitespace-pre-line">{m.body}</p>
                  {m.direction === 'to_customer' && EMAIL_LABEL[m.email_status] && <p className={`mt-1 text-xs ${m.email_status === 'sent' ? 'text-emerald-700' : 'text-amber-700'}`}>{EMAIL_LABEL[m.email_status]}</p>}
                </li>
              ))}
              {!o.order_messages.length && <li className="text-ink/55">No messages yet.</li>}
            </ul>
            <div className="mt-3 flex gap-2"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add an internal note (staff only)" className="input py-2" /><button disabled={busy || note.trim().length < 2} onClick={async () => { if (await act('add_note', { note })) setNote('') }} className="btn-outline !px-3"><Plus className="h-4 w-4" /></button></div>
          </div>

          {isAdmin && (
            <div className="card p-5 text-sm">
              <h3 className="mb-2 font-semibold text-emerald-900">Admin notes</h3>
              <textarea value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} rows={3} className="input" placeholder="Private notes about this order" />
              <button disabled={busy || adminNotes === (o.admin_notes ?? '')} onClick={() => act('save_admin_notes', { admin_notes: adminNotes }, 'Notes saved')} className="btn-outline mt-2">Save notes</button>
            </div>
          )}

          <div className="card p-5 text-sm">
            <h3 className="mb-2 font-semibold text-emerald-900">History</h3>
            <ul className="space-y-1.5">{o.order_status_history.map((h, i) => <li key={i}><span className="text-ink/50">{formatDateTime(h.created_at)}</span> · {STATUS_LABELS[h.status] ?? h.status}{h.note && !/^[a-z_]+$/.test(h.note) && <span className="block text-xs text-ink/60">{h.note}</span>}</li>)}</ul>
          </div>
        </div>
      </div>

      {modal === 'accept' && <DepositModal title="Accept & request deposit" o={o} busy={busy} onClose={() => setModal(null)} withDate onSubmit={async (b) => { const ok = await act('accept', b, 'Accepted. The customer has been asked for a deposit.'); if (ok && costing) await snapshotOrderCosts(costing, o.id, 'accepted', o.order_items.map((i) => ({ description: i.item_name, quantity: i.quantity, unit_price_pence: i.quantity ? Math.round(i.line_total_pence / i.quantity) : 0, menu_item_id: i.menu_item_id, variant_id: (i as { variant_id?: string | null }).variant_id ?? null }))) }} />}
      {modal === 'send_quote' && <DepositModal title="Send quote & request deposit" o={o} busy={busy} onClose={() => setModal(null)} onSubmit={async (b) => { const ok = await act('send_quote', b, 'Quote sent'); if (ok && costing) { const { data: last } = await supabase.from('order_cost_snapshots').select('lines').eq('order_id', o.id).eq('event', 'quote_saved').order('created_at', { ascending: false }).limit(1).maybeSingle(); const manual = new Map(((last?.lines ?? []) as { description: string; manual_cost_each_pence: number | null }[]).map((x) => [x.description, x.manual_cost_each_pence])); await snapshotOrderCosts(costing, o.id, 'quote_sent', o.quote_lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price_pence: l.unit_price_pence, menu_item_id: l.menu_item_id, bulk_option_id: l.bulk_option_id, manual_cost_each_pence: manual.get(l.description) ?? null }))) } }} />}
      {modal === 'decline' && <ReasonModal title="Decline request" label="Reason (shown to the customer)" presets={DECLINE_REASONS} busy={busy} confirmText="Decline request" danger onClose={() => setModal(null)} onSubmit={(reason) => act('decline', { reason }, 'Request declined')} />}
      {modal === 'info' && <ReasonModal title="Ask for more information" label="Your question for the customer" busy={busy} confirmText="Send question" onClose={() => setModal(null)} onSubmit={(message) => act('request_info', { message }, 'Question saved')} long />}
      {modal === 'message' && <ReasonModal title="Message the customer" label="Message" busy={busy} confirmText="Save & send" onClose={() => setModal(null)} onSubmit={(message) => act('send_message', { message }, 'Message saved')} long />}
      {modal === 'cancel' && <ReasonModal title={o.status === 'cancellation_requested' ? 'Approve cancellation' : 'Cancel order'} label={o.amount_paid_pence > 0 ? `Reason. ${gbp(o.amount_paid_pence)} has been paid: the order will move to "Refund pending" so you can decide the refund.` : 'Reason (shown to the customer)'} busy={busy} confirmText="Cancel order" danger onClose={() => setModal(null)} onSubmit={(reason) => act('cancel', { reason }, 'Order cancelled')} />}
      {modal === 'payment' && <PaymentModal o={o} busy={busy} onClose={() => setModal(null)} onSubmit={(b) => act('record_payment', b, 'Payment recorded')} />}
      {modal === 'refund' && <RefundModal o={o} busy={busy} onClose={() => setModal(null)} onSubmit={(b) => act('refund', b, 'Refund recorded')} />}
      {toast.node}
    </div>
  )
}

// --------------------------------------------------------------------- helpers
function CopyBox({ title, text, onClose, phone }: { title: string; text: string; onClose: () => void; phone?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mb-4 rounded-xl bg-emerald-50 p-4 text-sm ring-1 ring-emerald-700/20">
      <div className="flex items-start justify-between gap-2"><p className="font-semibold text-emerald-900">{title}</p><button onClick={onClose} className="text-ink/50" aria-label="Close">×</button></div>
      <p className="mt-1 break-all font-mono text-xs">{text}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }} className="btn-outline !py-1.5"><Copy className="h-4 w-4" />{copied ? 'Copied' : 'Copy'}</button>
        {phone && whatsappLink(phone, text) && <a href={whatsappLink(phone, text)!} target="_blank" rel="noopener noreferrer" className="btn-outline !py-1.5">Send on WhatsApp</a>}
      </div>
    </div>
  )
}

function MessageResult({ m, phone, onClose }: { m: { subject: string | null; body: string; email_status: string }; phone: string; onClose: () => void }) {
  const sent = m.email_status === 'sent'
  return (
    <div className={`mb-4 rounded-xl p-4 text-sm ring-1 ${sent ? 'bg-emerald-50 ring-emerald-700/20' : 'bg-amber-50 ring-amber-600/30'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{sent ? 'Message saved and emailed to the customer.' : m.email_status === 'failed' ? 'Message saved, but the email failed. Please send it yourself:' : 'Message saved to the order. Email is switched off, so the customer has NOT been emailed. Copy it or send it on WhatsApp:'}</p>
        <button onClick={onClose} className="text-ink/50" aria-label="Close">×</button>
      </div>
      {!sent && <CopyInline text={`${m.subject ? m.subject + '\n\n' : ''}${m.body}`} phone={phone} />}
    </div>
  )
}
function CopyInline({ text, phone }: { text: string; phone: string }) {
  const [copied, setCopied] = useState(false)
  const wa = whatsappLink(phone, text)
  return (
    <>
      <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-white p-3 font-sans text-xs">{text}</pre>
      <div className="mt-2 flex flex-wrap gap-2"><button onClick={() => { void navigator.clipboard.writeText(text); setCopied(true) }} className="btn-outline !py-1.5"><Copy className="h-4 w-4" />{copied ? 'Copied' : 'Copy message'}</button>{wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn-outline !py-1.5">Open WhatsApp</a>}</div>
    </>
  )
}

function ReasonModal({ title, label, presets, busy, confirmText, danger, long, onClose, onSubmit }: { title: string; label: string; presets?: string[]; busy: boolean; confirmText: string; danger?: boolean; long?: boolean; onClose: () => void; onSubmit: (text: string) => void }) {
  const [text, setText] = useState('')
  return (
    <Modal title={title} onClose={onClose}>
      {presets && <div className="mb-3 flex flex-wrap gap-2">{presets.map((p) => <button key={p} type="button" onClick={() => setText(p)} className={`chip px-3 py-1.5 ${text === p ? 'bg-emerald-800 text-white' : 'bg-cream-200'}`}>{p}</button>)}</div>}
      <Field label={label}><textarea value={text} onChange={(e) => setText(e.target.value)} rows={long ? 5 : 3} className="input" maxLength={2000} /></Field>
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Back</button><button disabled={busy || text.trim().length < 3} onClick={() => onSubmit(text.trim())} className={danger ? 'btn-danger' : 'btn-primary'}>{busy ? 'Saving…' : confirmText}</button></div>
    </Modal>
  )
}

function DepositModal({ title, o, busy, withDate, onClose, onSubmit }: { title: string; o: FullOrder; busy: boolean; withDate?: boolean; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void | Promise<void> }) {
  const [suggest, setSuggest] = useState<{ suggested_deposit_pence: number; deposit_percent: number } | null>(null)
  const [deposit, setDeposit] = useState('')
  const [due, setDue] = useState('')
  const [balanceDue, setBalanceDue] = useState('')
  const [date, setDate] = useState(o.scheduled_date)
  const [start, setStart] = useState(o.slot_start.slice(0, 5))
  const [end, setEnd] = useState(o.slot_end.slice(0, 5))
  useEffect(() => {
    callFunction<{ suggested_deposit_pence: number; deposit_percent: number }>('admin-orders', { action: 'suggest_deposit', order_id: o.id }, true).then((s) => { setSuggest(s); setDeposit(toPounds(s.suggested_deposit_pence)) }).catch(() => setDeposit(toPounds(o.suggested_deposit_pence ?? 0)))
  }, [o.id, o.suggested_deposit_pence])
  const pence = toPence(deposit)
  const valid = pence !== null && pence >= 30 && pence <= o.total_pence
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-3 text-sm">Order total: <strong>{gbp(o.total_pence)}</strong>{suggest && <> · suggested deposit ({suggest.deposit_percent}% plus any dish rules): <strong>{gbp(suggest.suggested_deposit_pence)}</strong></>}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Deposit to request (£)" hint="At least £0.30. The order is confirmed once this is paid."><input value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" className="input" /></Field>
        <Field label="Deposit due by" hint="Leave empty to use your default deadline."><input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className="input" /></Field>
        <Field label="Balance due by (optional)"><input type="datetime-local" value={balanceDue} onChange={(e) => setBalanceDue(e.target.value)} className="input" /></Field>
        {withDate && <Field label="Date (change if agreed with customer)"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" /></Field>}
        {withDate && <div className="grid grid-cols-2 gap-2"><Field label="From"><input type="time" value={start} onChange={(e) => setStart(e.target.value)} className="input" /></Field><Field label="To"><input type="time" value={end} onChange={(e) => setEnd(e.target.value)} className="input" /></Field></div>}
      </div>
      {pence !== null && pence < 30 && <p className="mt-2 text-sm text-chilli">Card payments must be at least £0.30.</p>}
      <p className="mt-3 rounded-lg bg-cream-100 p-3 text-xs text-ink/70">The order becomes “Accepted – Awaiting Deposit”. It's only confirmed once the deposit is verified (by Stripe, or recorded by an admin).</p>
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Back</button>
        <button disabled={busy || !valid} onClick={() => onSubmit({ deposit_pence: pence, deposit_due_at: fromLocalInput(due), balance_due_at: fromLocalInput(balanceDue), ...(withDate ? { scheduled_date: date !== o.scheduled_date ? date : undefined, slot_start: start !== o.slot_start.slice(0, 5) ? start : undefined, slot_end: end !== o.slot_end.slice(0, 5) ? end : undefined } : {}) })} className="btn-primary">{busy ? 'Saving…' : title}</button>
      </div>
    </Modal>
  )
}

function PaymentModal({ o, busy, onClose, onSubmit }: { o: FullOrder; busy: boolean; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const owed = o.total_pence - o.amount_paid_pence
  const depositLeft = Math.max(0, (o.deposit_pence ?? 0) - o.amount_paid_pence)
  const [f, setF] = useState({ amount: toPounds(o.status === 'awaiting_deposit' && depositLeft ? depositLeft : owed), method: 'bank_transfer', kind: o.status === 'awaiting_deposit' ? 'deposit' : 'balance', reference: '', note: '', paid_at: toLocalInput(new Date().toISOString()) })
  const pence = toPence(f.amount)
  const ok = pence !== null && pence > 0 && pence <= owed && (f.reference.trim() || f.note.trim()) && f.paid_at
  return (
    <Modal title="Record a manual payment" onClose={onClose}>
      <p className="mb-3 text-sm">Still owed: <strong>{gbp(owed)}</strong>{o.status === 'awaiting_deposit' && <> · deposit needed to confirm: <strong>{gbp(depositLeft)}</strong></>}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount received (£)"><input value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" className="input" /></Field>
        <Field label="How was it paid?"><select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} className="input"><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card_terminal">Card machine</option><option value="other">Other</option></select></Field>
        <Field label="This payment is for"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} className="input"><option value="deposit">Deposit</option><option value="balance">Balance</option><option value="other">Other</option></select></Field>
        <Field label="Date received"><input type="datetime-local" value={f.paid_at} onChange={(e) => setF({ ...f, paid_at: e.target.value })} className="input" /></Field>
        <Field label="Payment reference" hint="e.g. bank reference"><input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} className="input" maxLength={200} /></Field>
        <Field label="Note" hint="e.g. 'Cash at collection'"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} className="input" maxLength={500} /></Field>
      </div>
      <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Only record money you have actually received and checked. It will be labelled <strong>“Manually verified by admin”</strong> with your name, and never shown as a Stripe payment.</p>
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Back</button><button disabled={busy || !ok} onClick={() => onSubmit({ amount_pence: pence, method: f.method, kind: f.kind, reference: f.reference, note: f.note, paid_at: fromLocalInput(f.paid_at) })} className="btn-primary">{busy ? 'Saving…' : 'Record payment'}</button></div>
    </Modal>
  )
}

function RefundModal({ o, busy, onClose, onSubmit }: { o: FullOrder; busy: boolean; onClose: () => void; onSubmit: (b: Record<string, unknown>) => void }) {
  const pays = o.payments.filter((p) => p.status === 'succeeded' && p.kind !== 'refund' && p.amount_pence > 0)
  const [payId, setPayId] = useState(pays[0]?.id ?? '')
  const [amount, setAmount] = useState(toPounds(o.amount_paid_pence))
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const pay = pays.find((p) => p.id === payId)
  const stripe = pay?.verification === 'stripe_webhook'
  const pence = toPence(amount)
  const ok = !!pay && pence !== null && pence > 0 && pence <= o.amount_paid_pence && reason.trim().length >= 3 && (stripe || reference.trim())
  return (
    <Modal title="Refund" onClose={onClose}>
      <p className="mb-3 text-sm">Currently held for this order: <strong>{gbp(o.amount_paid_pence)}</strong>. Check your refund policy before refunding.</p>
      <div className="grid gap-3">
        <Field label="Refund against payment"><select value={payId} onChange={(e) => setPayId(e.target.value)} className="input">{pays.map((p) => <option key={p.id} value={p.id}>{gbp(p.amount_pence)} · {METHOD_LABEL[p.method ?? ''] ?? 'Card'} · {formatDate((p.paid_at ?? p.created_at).slice(0, 10))}</option>)}</select></Field>
        <Field label="Amount to refund (£)" hint="Partial refunds are allowed."><input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className="input" /></Field>
        <Field label="Reason"><input value={reason} onChange={(e) => setReason(e.target.value)} className="input" maxLength={300} /></Field>
        {!stripe && <Field label="Refund reference" hint="You return this money yourself (cash or bank transfer). Enter the reference."><input value={reference} onChange={(e) => setReference(e.target.value)} className="input" maxLength={200} /></Field>}
      </div>
      {stripe && <p className="mt-3 rounded-lg bg-cream-100 p-3 text-xs">This sends the refund to the customer's card through Stripe. It can't be undone.</p>}
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Back</button><button disabled={busy || !ok} onClick={() => onSubmit({ payment_id: payId, amount_pence: pence, reason, reference, method: pay?.method })} className="btn-danger">{busy ? 'Working…' : stripe ? 'Refund to card' : 'Record refund'}</button></div>
    </Modal>
  )
}

interface BulkOpt { id: string; unit: string; label: string; price_pence: number | null; menu_item_id: string; menu_items: { name: string } | null }
function QuoteBuilder({ o, busy, onSaved, onSend, toast, costing }: { o: FullOrder; busy: boolean; onSaved: () => Promise<void>; onSend: () => void; toast: ReturnType<typeof useToast>; costing: Costing | null }) {
  const locked = o.amount_paid_pence > 0 || !['pending_approval', 'info_requested', 'awaiting_deposit'].includes(o.status)
  const initial = useMemo<QuoteLine[]>(() => {
    if (o.quote_lines.length) return o.quote_lines.map((l) => ({ key: l.id, description: l.description, quantity: String(l.quantity), unit: l.unit ?? '', price: toPounds(l.unit_price_pence), menu_item_id: l.menu_item_id, bulk_option_id: l.bulk_option_id }))
    return (o.special_order_details?.requested_items ?? []).map((r) => ({ key: newKey(), description: r.name + (r.label ? ` (${r.label})` : ''), quantity: String(r.quantity), unit: r.unit ?? '', price: r.unit_price_pence != null ? toPounds(r.unit_price_pence) : '', menu_item_id: r.menu_item_id ?? null, bulk_option_id: r.bulk_option_id ?? null }))
  }, [o.quote_lines, o.special_order_details])
  const [lines, setLines] = useState<QuoteLine[]>(initial)
  const [delivery, setDelivery] = useState(toPounds(o.delivery_fee_pence))
  const [discount, setDiscount] = useState(toPounds(o.discount_pence))
  const [notes, setNotes] = useState(o.quote_notes ?? '')
  const [opts, setOpts] = useState<BulkOpt[]>([])
  const [saving, setSaving] = useState(false)
  useEffect(() => { setLines(initial) }, [initial])
  // Manual cost estimates for lines without a recipe come from the last saved costing snapshot
  useEffect(() => {
    void supabase.from('order_cost_snapshots').select('lines').eq('order_id', o.id).eq('event', 'quote_saved').order('created_at', { ascending: false }).limit(1).maybeSingle().then(({ data }) => {
      const m = new Map(((data?.lines ?? []) as { description: string; manual_cost_each_pence: number | null }[]).filter((x) => x.manual_cost_each_pence != null).map((x) => [x.description, toPounds(x.manual_cost_each_pence)]))
      if (m.size) setLines((ls) => ls.map((l) => (m.has(l.description) && !l.cost ? { ...l, cost: m.get(l.description) } : l)))
    })
  }, [o.id, initial])
  const costIn: CostLineIn[] = lines.map((l) => ({ description: l.description, quantity: Number(l.quantity) || 0, unit_price_pence: toPence(l.price) ?? 0, menu_item_id: l.menu_item_id, bulk_option_id: l.bulk_option_id, manual_cost_each_pence: l.cost ? toPence(l.cost) : null }))
  const costed = costing ? costLines(costing, costIn) : null
  useEffect(() => { void supabase.from('bulk_options').select('id, unit, label, price_pence, menu_item_id, menu_items(name)').eq('is_active', true).order('sort_order').then(({ data }) => setOpts((data ?? []) as unknown as BulkOpt[])) }, [])

  const sub = lines.reduce((a, l) => a + (toPence(l.price) ?? 0) * (Number(l.quantity) || 0), 0)
  const total = Math.max(0, sub + (toPence(delivery) ?? 0) - (toPence(discount) ?? 0))
  const savedMatches = o.quote_lines.length > 0 && sub === o.items_subtotal_pence && total === o.total_pence && JSON.stringify(lines.map((l) => [l.description, l.quantity, l.unit, l.price])) === JSON.stringify(initial.map((l) => [l.description, l.quantity, l.unit, l.price])) && (o.quote_notes ?? '') === notes
  const valid = lines.length > 0 && lines.every((l) => l.description.trim() && Number(l.quantity) >= 1 && toPence(l.price) !== null)

  async function save() {
    setSaving(true)
    try {
      await callFunction('admin-orders', { action: 'save_quote', order_id: o.id, lines: lines.map((l) => ({ description: l.description, quantity: Number(l.quantity), unit: l.unit || null, unit_price_pence: toPence(l.price), menu_item_id: l.menu_item_id, bulk_option_id: l.bulk_option_id })), delivery_fee_pence: toPence(delivery) ?? 0, discount_pence: toPence(discount) ?? 0, notes }, true)
      if (costing) await snapshotOrderCosts(costing, o.id, 'quote_saved', costIn)
      toast.ok('Quote saved')
      await onSaved()
    } catch (e) { toast.fail(e) }
    setSaving(false)
  }
  const set = (k: string, p: Partial<QuoteLine>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)))

  return (
    <div className="card p-5 text-sm no-print">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="font-display text-xl font-semibold text-emerald-900">Quote</h3>{o.quote_sent_at && <span className="text-xs text-ink/55">Last sent {formatDateTime(o.quote_sent_at)}</span>}</div>
      {locked && <p className="mb-3 rounded-lg bg-cream-100 p-3 text-xs">The quote is locked because money has been received or the order has moved on.</p>}
      <div className="space-y-2">
        {lines.map((l) => (
          <div key={l.key} className="grid gap-2 rounded-lg border border-emerald-900/10 p-2 sm:grid-cols-12">
            <input disabled={locked} value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} className="input py-2 sm:col-span-5" placeholder="Description" aria-label="Description" />
            <input disabled={locked} value={l.quantity} onChange={(e) => set(l.key, { quantity: e.target.value })} type="number" min={1} className="input py-2 sm:col-span-2" aria-label="Quantity" />
            <select disabled={locked} value={l.unit} onChange={(e) => set(l.key, { unit: e.target.value })} className="input py-2 sm:col-span-2" aria-label="Unit"><option value="">each</option>{Object.entries(UNIT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input disabled={locked} value={l.price} onChange={(e) => set(l.key, { price: e.target.value })} inputMode="decimal" className="input py-2 sm:col-span-2" placeholder="£ each" aria-label="Price each in pounds" />
            <button disabled={locked} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="btn-ghost !px-2 sm:col-span-1" aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            {costed && (() => {
              const cl = costed.lines[lines.indexOf(l)]
              if (!cl) return null
              const st = cl.analysis?.status
              return (
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2 py-1 text-xs sm:col-span-12 ${st === 'below_cost' ? 'bg-red-50 text-chilli' : st === 'below_min' ? 'bg-amber-50 text-amber-900' : 'bg-cream-100 text-ink/70'}`}>
                  {cl.source === 'recipe' ? <span>Cost {money(cl.cost!)} <span className="text-ink/45">(recipe)</span></span> : (
                    <span className="flex items-center gap-1">Est. cost each £<input disabled={locked} value={l.cost ?? ''} onChange={(e) => set(l.key, { cost: e.target.value })} inputMode="decimal" className="input w-20 py-0.5 text-xs" aria-label="Estimated cost each" placeholder="?" /></span>
                  )}
                  {cl.suggestedEach !== null && <span>Suggested {money(cl.suggestedEach)} each</span>}
                  {cl.minimumEach !== null && <span>Minimum {money(cl.minimumEach)} each</span>}
                  {cl.analysis && <span className="font-semibold">Profit {money(cl.analysis.profit)} · margin {pctFmt(cl.analysis.marginPct)}</span>}
                  {st === 'below_cost' && <span className="font-semibold">Below cost</span>}
                  {st === 'below_min' && <span className="font-semibold">Below minimum margin</span>}
                  {cl.source === 'none' && <span className="text-ink/45">No recipe linked: enter an estimated cost to see profit</span>}
                </div>
              )
            })()}
          </div>
        ))}
      </div>
      {!locked && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button onClick={() => setLines((ls) => [...ls, { key: newKey(), description: '', quantity: '1', unit: '', price: '', menu_item_id: null, bulk_option_id: null }])} className="btn-outline !py-1.5"><Plus className="h-4 w-4" />Add line</button>
          {opts.length > 0 && <select value="" onChange={(e) => { const x = opts.find((b) => b.id === e.target.value); if (x) setLines((ls) => [...ls, { key: newKey(), description: `${x.menu_items?.name ?? 'Dish'} (${x.label})`, quantity: '1', unit: x.unit, price: x.price_pence != null ? toPounds(x.price_pence) : '', menu_item_id: x.menu_item_id, bulk_option_id: x.id }]) }} className="input w-auto py-1.5" aria-label="Add from catering list"><option value="">+ From catering list…</option>{opts.map((b) => <option key={b.id} value={b.id}>{b.menu_items?.name} · {b.label}{b.price_pence != null ? ` · ${gbp(b.price_pence)}` : ''}</option>)}</select>}
        </div>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Field label="Delivery (£)"><input disabled={locked} value={delivery} onChange={(e) => setDelivery(e.target.value)} inputMode="decimal" className="input py-2" /></Field>
        <Field label="Discount (£)"><input disabled={locked} value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" className="input py-2" /></Field>
        <div className="self-end rounded-lg bg-cream-100 p-3 text-right"><p className="text-xs text-ink/55">Quote total</p><p className="text-xl font-semibold text-emerald-900">{gbp(total)}</p></div>
      </div>
      {costed && (
        <div className={`mt-3 rounded-lg p-3 text-sm ${costed.totals?.status === 'below_cost' ? 'bg-red-50' : costed.totals?.status === 'below_min' ? 'bg-amber-50' : 'bg-emerald-50'}`}>
          <p className="font-semibold text-emerald-900">Before you send (admins only, never shown to the customer)</p>
          {costed.totals ? <p>Food lines: price {money(costed.totals.price)} · estimated cost {money(costed.totals.cost)} · profit <strong>{money(costed.totals.profit)}</strong> · margin <strong>{pctFmt(costed.totals.marginPct)}</strong>{costed.uncosted > 0 && <span className="text-amber-800"> · {costed.uncosted} line(s) not costed yet</span>}</p> : <p className="text-ink/65">Add recipe links or estimated costs to see expected profit.</p>}
          <p className="text-xs text-ink/55">Delivery and discount aren't included in these figures. Costs are frozen with the quote when you save and send it.</p>
        </div>
      )}
      <Field label="Notes for the customer (shown with the quote)"><textarea disabled={locked} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="input" maxLength={2000} /></Field>
      {!locked && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button disabled={saving || busy || !valid} onClick={save} className="btn-outline">{saving ? 'Saving…' : 'Save quote'}</button>
          <button disabled={busy || !savedMatches} onClick={onSend} className="btn-primary" title={savedMatches ? '' : 'Save the quote first'}><Send className="h-4 w-4" />{o.quote_sent_at ? 'Send revised quote' : 'Send quote & request deposit'}</button>
          {!savedMatches && lines.length > 0 && <span className="self-center text-xs text-ink/55">Save before sending.</span>}
        </div>
      )}
    </div>
  )
}

/** Feast choices on an order line, grouped by course. */
function ChoiceList({ choices }: { choices: { group_heading: string; option_name: string; quantity: number; premium_pence: number; sort_order: number }[] }) {
  const groups = new Map<string, string[]>()
  for (const c of [...choices].sort((a, b) => a.sort_order - b.sort_order))
    groups.set(c.group_heading, [...(groups.get(c.group_heading) ?? []), `${c.option_name}${c.quantity > 1 ? ` ×${c.quantity}` : ''}${c.premium_pence ? ` (+${gbp(c.premium_pence)})` : ''}`])
  return <ul className="mt-0.5 text-emerald-900/80">{[...groups].map(([h, v]) => <li key={h}><span className="text-ink/55">{h}:</span> {v.join(', ')}</li>)}</ul>
}
