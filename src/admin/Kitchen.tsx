import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Printer, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp, londonToday } from '@/lib/format'
import { ORDER_TYPE_LABELS, PAYMENT_LABELS, UNIT_LABELS } from '@/lib/types'
import { PageHeader } from './shared'
import { useOrdersRealtime } from './realtime'
import { COLS, OrderTable, StatusChip, TypeChip, type OrderRow } from './Orders'

const KITCHEN = ['confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery']
const LEGACY = { statuses: ['new', 'accepted'], paid: ['paid', 'pay_on_collection', 'partially_refunded'] }

interface Ticket extends OrderRow {
  order_notes: string | null
  order_items: { item_name: string; variant_name: string | null; unit: string | null; quantity: number; special_instructions: string | null; menu_item_id: string | null; order_item_extras: { name: string; quantity: number }[]; order_item_choices?: { group_heading: string; option_name: string; quantity: number; sort_order: number }[] }[]
  special_order_details: { allergy_info: string | null; dietary_requirements: string | null; guests: number | null; packaging_notes: string | null } | { allergy_info: string | null; dietary_requirements: string | null; guests: number | null; packaging_notes: string | null }[] | null
}
const shift = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10) }
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v)

export function KitchenPrep() {
  const [date, setDate] = useState(londonToday())
  const [rows, setRows] = useState<Ticket[]>([])
  const [pending, setPending] = useState(0)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data }, { count }] = await Promise.all([
      supabase.from('orders').select(`${COLS}, order_notes, order_items(item_name, variant_name, unit, quantity, special_instructions, menu_item_id, order_item_extras(name, quantity), order_item_choices(group_heading, option_name, quantity, sort_order)), special_order_details(allergy_info, dietary_requirements, guests, packaging_notes)`)
        .eq('scheduled_date', date).in('status', [...KITCHEN, ...LEGACY.statuses]).order('slot_start'),
      supabase.from('orders').select('id', { count: 'exact', head: true }).eq('scheduled_date', date).in('status', ['pending_approval', 'info_requested', 'awaiting_deposit']),
    ])
    setRows(((data ?? []) as unknown as Ticket[]).filter((o) => KITCHEN.includes(o.status) || LEGACY.paid.includes(o.payment_status)))
    setPending(count ?? 0)
    setLoading(false)
  }, [date])
  useEffect(() => { void load() }, [load])
  useOrdersRealtime(() => { void load() })

  const totals = useMemo(() => {
    const m = new Map<string, { name: string; unit: string | null; qty: number; orders: Set<string> }>()
    for (const o of rows) for (const i of o.order_items) {
      const name = i.item_name + (i.variant_name ? ` (${i.variant_name})` : '')
      const k = `${name}|${i.unit ?? ''}`
      const cur = m.get(k) ?? { name, unit: i.unit, qty: 0, orders: new Set<string>() }
      cur.qty += i.quantity; cur.orders.add(o.order_number); m.set(k, cur)
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [rows])
  // Feast choices: how many of each chosen dish, per feast and size
  const choiceTotals = useMemo(() => {
    const m = new Map<string, { feast: string; group: string; option: string; qty: number }>()
    for (const o of rows) for (const i of o.order_items) for (const c of i.order_item_choices ?? []) {
      const feast = i.item_name + (i.variant_name ? ` (${i.variant_name.replace(/^\d+ (person|people)( · )?/, '') || 'per person'})` : '')
      const k = `${feast}|${c.group_heading}|${c.option_name}`
      const cur = m.get(k) ?? { feast, group: c.group_heading, option: c.option_name, qty: 0 }
      cur.qty += c.quantity * i.quantity; m.set(k, cur)
    }
    return [...m.values()].sort((x, y) => x.feast.localeCompare(y.feast) || x.group.localeCompare(y.group) || x.option.localeCompare(y.option))
  }, [rows])
  const guests = rows.reduce((a, o) => a + (one(o.special_order_details)?.guests ?? 0), 0)

  return (
    <div>
      <PageHeader title="Kitchen Prep">
        <button onClick={load} className="btn-outline no-print"><RefreshCw className="h-4 w-4" /> Refresh</button>
        <button onClick={() => window.print()} className="btn-primary no-print"><Printer className="h-4 w-4" /> Print prep sheet</button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2 no-print">
        <button onClick={() => setDate(shift(date, -1))} className="btn-ghost !px-2" aria-label="Previous day"><ChevronLeft className="h-5 w-5" /></button>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input w-auto" aria-label="Date" />
        <button onClick={() => setDate(shift(date, 1))} className="btn-ghost !px-2" aria-label="Next day"><ChevronRight className="h-5 w-5" /></button>
        <button onClick={() => setDate(londonToday())} className="btn-ghost">Today</button>
      </div>
      <h2 className="hidden text-2xl font-bold print:block">Prep sheet · {formatDate(date)}</h2>
      <p className="mb-4 text-sm text-ink/70">Only <strong>confirmed</strong> orders (deposit verified) are shown. {pending > 0 && <span className="text-amber-800 no-print">{pending} more for this date are still requests or awaiting deposit: <Link to="/admin/orders?tab=requests" className="underline">review them</Link>. Do not cook those yet.</span>}</p>
      {loading ? <p className="text-ink/60">Loading…</p> : !rows.length ? <p className="card p-6 text-ink/60">No confirmed orders for {formatDate(date)}.</p> : (
        <>
          <div className="card mb-6 p-5">
            <h3 className="mb-3 font-display text-xl font-semibold text-emerald-900">Dish totals · {rows.length} order{rows.length === 1 ? '' : 's'}{guests ? ` · ${guests} guests (events)` : ''}</h3>
            <table className="w-full text-base">
              <thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Qty</th><th>Dish</th><th className="print:hidden">Orders</th></tr></thead>
              <tbody>{totals.map((t) => <tr key={t.name + t.unit} className="border-t border-emerald-900/10"><td className="py-2 pr-4 text-xl font-bold">{t.qty}{t.unit ? <span className="ml-1 text-sm font-medium">{UNIT_LABELS[t.unit] ?? t.unit}</span> : ''}</td><td>{t.name}</td><td className="text-xs text-ink/55 print:hidden">{[...t.orders].join(', ')}</td></tr>)}</tbody>
            </table>
          </div>
          {choiceTotals.length > 0 && (
            <div className="card mb-6 p-5">
              <h3 className="mb-1 font-display text-xl font-semibold text-emerald-900">Feast choices</h3>
              <p className="mb-3 text-xs text-ink/55">Counted per feast ordered (or per person for per-person feasts), for the size shown.</p>
              <table className="w-full text-base">
                <thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Qty</th><th>Dish</th><th>Course</th><th>Feast</th></tr></thead>
                <tbody>{choiceTotals.map((t) => <tr key={t.feast + t.group + t.option} className="border-t border-emerald-900/10"><td className="py-2 pr-4 text-xl font-bold">{t.qty}</td><td>{t.option}</td><td className="text-sm text-ink/65">{t.group}</td><td className="text-sm text-ink/65">{t.feast}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2 print:block">
            {rows.map((o) => {
              const d = one(o.special_order_details)
              return (
                <div key={o.id} className="card break-inside-avoid p-4 print:mb-4 print:border print:border-black print:shadow-none">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><Link to={`/admin/orders/${o.id}`} className="text-lg font-bold text-emerald-900 underline print:no-underline">{o.order_number}</Link><p className="text-sm">{o.slot_start.slice(0, 5)} · <strong className="uppercase">{o.fulfilment}</strong> · {o.customer_name}</p></div>
                    <div className="no-print"><TypeChip t={o.order_type} test={o.is_test} /> <StatusChip s={o.status} /></div>
                    <p className="hidden text-sm font-semibold print:block">{ORDER_TYPE_LABELS[o.order_type]}{o.is_test ? ' · TEST' : ''}</p>
                  </div>
                  <ul className="mt-2 text-sm">{o.order_items.map((i, k) => <li key={k} className="border-t border-emerald-900/5 py-1"><strong>{i.quantity}{i.unit ? ` ${UNIT_LABELS[i.unit] ?? i.unit}` : '×'}</strong> {i.item_name}{i.variant_name ? ` (${i.variant_name})` : ''}{i.order_item_choices?.length ? <span className="block text-emerald-900/80">{[...i.order_item_choices].sort((a, b) => a.sort_order - b.sort_order).map((c) => `${c.option_name}${c.quantity > 1 ? ` ×${c.quantity}` : ''}`).join(' · ')}</span> : null}{i.order_item_extras?.length ? <span className="text-ink/60"> + {i.order_item_extras.map((e) => e.name).join(', ')}</span> : null}{i.special_instructions && <span className="block font-semibold text-chilli">NOTE: {i.special_instructions}</span>}</li>)}</ul>
                  {d?.allergy_info && <p className="mt-2 text-sm font-bold text-chilli">ALLERGIES: {d.allergy_info}</p>}
                  {d?.dietary_requirements && <p className="text-sm">Dietary: {d.dietary_requirements}</p>}
                  {d?.packaging_notes && <p className="text-sm">Packaging: {d.packaging_notes}</p>}
                  {o.order_notes && <p className="mt-1 text-sm font-semibold">Note: {o.order_notes}</p>}
                  <p className="mt-2 text-xs text-ink/60">{PAYMENT_LABELS[o.payment_status]}{o.total_pence > o.amount_paid_pence ? ` · collect ${gbp(o.total_pence - o.amount_paid_pence)}` : ''}</p>
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export function Balances() {
  const [rows, setRows] = useState<OrderRow[]>([])
  const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase.from('orders').select(COLS).in('status', ['confirmed', 'preparing', 'ready_for_collection', 'out_for_delivery', 'completed', 'awaiting_deposit']).order('scheduled_date')
    setRows(((data ?? []) as OrderRow[]).filter((o) => o.total_pence > o.amount_paid_pence))
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])
  useOrdersRealtime(() => { void load() })
  const confirmed = rows.filter((o) => o.status !== 'awaiting_deposit')
  const awaiting = rows.filter((o) => o.status === 'awaiting_deposit')
  const sum = (l: OrderRow[]) => l.filter((o) => !o.is_test).reduce((a, o) => a + o.total_pence - o.amount_paid_pence, 0)
  const overdue = awaiting.filter((o) => o.deposit_due_at && new Date(o.deposit_due_at) < new Date())
  return (
    <div>
      <PageHeader title="Outstanding Balances"><button onClick={load} className="btn-outline"><RefreshCw className="h-4 w-4" /> Refresh</button></PageHeader>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs text-ink/60">Balances on confirmed orders</p><p className="font-display text-3xl font-semibold text-emerald-900">{gbp(sum(confirmed))}</p></div>
        <div className="card p-4"><p className="text-xs text-ink/60">Unpaid on accepted orders (no deposit yet)</p><p className="font-display text-3xl font-semibold text-emerald-900">{gbp(sum(awaiting))}</p></div>
        <div className="card p-4"><p className="text-xs text-ink/60">Deposits past their deadline</p><p className={`font-display text-3xl font-semibold ${overdue.length ? 'text-chilli' : 'text-emerald-900'}`}>{overdue.length}</p></div>
      </div>
      <p className="mb-3 text-xs text-ink/55">Totals exclude test orders. Open an order to record a cash or bank payment, or send a reminder.</p>
      {loading ? <p className="text-ink/60">Loading…</p> : (
        <>
          <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">Confirmed orders with a balance to collect</h2>
          <OrderTable rows={confirmed} empty="No balances outstanding." />
          <h2 className="mb-2 mt-8 font-display text-xl font-semibold text-emerald-900">Accepted, deposit not yet paid</h2>
          {overdue.length > 0 && <p className="mb-2 text-sm text-chilli">Past deadline: {overdue.map((o) => `${o.order_number} (due ${formatDateTime(o.deposit_due_at!)})`).join(', ')}</p>}
          <OrderTable rows={awaiting} empty="None." />
        </>
      )}
    </div>
  )
}
