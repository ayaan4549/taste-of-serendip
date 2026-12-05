import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, AlertTriangle, Download } from 'lucide-react'
import { supabase, callFunction } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { formatDateTime, gbp, londonToday } from '@/lib/format'
import type { Settings } from '@/lib/types'
import { Field, PageHeader, Toggle, useToast } from './shared'

export interface Summary {
  orders_total: number; completed_sales_orders: number; completed_sales_pence: number
  card_captured_pence: number; card_captured_orders: number; refunded_pence: number; refunded_orders: number
  pay_on_collection_orders: number; pay_on_collection_pence: number; pending_orders: number; pending_pence: number
  abandoned_orders: number; cancelled_orders: number; collection_orders: number; delivery_orders: number
  weekend_menus: { item_name: string; quantity: number; revenue_pence: number }[]
}

interface PaymentRow { id: string; created_at: string; status: string; amount_pence: number; currency: string; stripe_payment_intent_id: string | null; orders: { id: string; order_number: string; customer_name: string } | null }

const PAYMENT_ROW_LABEL: Record<string, string> = { succeeded: 'Captured', refunded: 'Refunded', partially_refunded: 'Partly refunded', failed: 'Failed', amount_mismatch: 'Amount mismatch: check in Stripe' }
const monthStart = () => `${londonToday().slice(0, 8)}01`

export default function Payments() {
  const toast = useToast()
  const [s, setS] = useState<Settings | null>(null)
  const [stripeReady, setStripeReady] = useState<boolean | null>(null)
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(londonToday())
  const [sum, setSum] = useState<Summary | null>(null)
  const [rows, setRows] = useState<PaymentRow[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('restaurant_settings').select('*').eq('id', 1).single().then(({ data }) => setS(data as Settings))
    callFunction<{ card_payments: boolean }>('checkout', { action: 'status' }).then((r) => setStripeReady(r.card_payments)).catch(() => setStripeReady(false))
  }, [])

  const load = useCallback(async () => {
    const [r, p] = await Promise.all([
      supabase.rpc('admin_report_summary', { _from: from, _to: to }),
      supabase.from('payments').select('id, created_at, status, amount_pence, currency, stripe_payment_intent_id, orders(id, order_number, customer_name)')
        .gte('created_at', new Date(`${from}T00:00:00`).toISOString()).lte('created_at', new Date(`${to}T23:59:59`).toISOString())
        .order('created_at', { ascending: false }).limit(300),
    ])
    setError(r.error?.message ?? p.error?.message ?? null)
    setSum((r.data ?? null) as Summary | null)
    setRows((p.data ?? []) as unknown as PaymentRow[])
  }, [from, to])
  useEffect(() => { void load() }, [load])

  async function save(patch: Partial<Settings>, msg: string) {
    const { error } = await supabase.from('restaurant_settings').update(patch).eq('id', 1)
    if (error) return toast.fail(error)
    setS((cur) => (cur ? { ...cur, ...patch } : cur)); invalidate('settings'); toast.ok(msg)
    callFunction<{ card_payments: boolean }>('checkout', { action: 'status' }).then((r) => setStripeReady(r.card_payments)).catch(() => {})
  }

  function exportCsv() {
    const csv = ['Date,Order,Customer,Status,Amount (GBP),Stripe reference', ...rows.map((r) => [r.created_at, r.orders?.order_number ?? '', `"${(r.orders?.customer_name ?? '').replace(/"/g, '""')}"`, PAYMENT_ROW_LABEL[r.status] ?? r.status, (r.amount_pence / 100).toFixed(2), r.stripe_payment_intent_id ?? ''].join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `payments-${from}-to-${to}.csv`; a.click()
  }

  const cards: [string, string, string][] = sum ? [
    ['Card payments captured', gbp(Number(sum.card_captured_pence)), `${sum.card_captured_orders} orders paid by card`],
    ['Refunded', gbp(Number(sum.refunded_pence)), `${sum.refunded_orders} orders`],
    ['Pay on collection', gbp(Number(sum.pay_on_collection_pence)), `${sum.pay_on_collection_orders} orders (paid in person, not through Stripe)`],
    ['Awaiting payment', gbp(Number(sum.pending_pence)), `${sum.pending_orders} checkouts still open: not paid`],
    ['Abandoned / failed', String(sum.abandoned_orders), 'Card checkouts that were not completed: never prepared'],
  ] : []

  return (
    <div>
      <PageHeader title="Payment Management"><button onClick={exportCsv} disabled={!rows.length} className="btn-outline"><Download className="h-4 w-4" /> Export CSV</button></PageHeader>

      {s && (
        <div className="card mb-6 p-5">
          <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">How customers pay</h2>
          {stripeReady === false && s.online_payments_enabled && (
            <p className="mb-3 flex items-start gap-2 rounded-lg bg-gold-300/25 p-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold-700" /> Card payments are switched on, but the Stripe keys haven't been added to the server yet, so customers can't pay by card. The setup guide (README) explains the two keys to add in Supabase.</p>
          )}
          {stripeReady && <p className="mb-3 flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Stripe is connected. Customers pay on Stripe's secure page; card details never reach this website.</p>}
          <Toggle checked={s.online_payments_enabled} onChange={(v) => save({ online_payments_enabled: v }, v ? 'Card payments switched on' : 'Card payments switched off')} label="Accept card payments online (Stripe)" />
          <Toggle checked={s.pay_on_collection_enabled} onChange={(v) => save({ pay_on_collection_enabled: v }, v ? 'Pay on collection allowed' : 'Pay on collection switched off')} label="Allow pay on collection" hint="Collection orders only. You take payment in person." />
          <p className="mt-2 text-xs text-ink/55">An order only counts as paid when Stripe confirms it to our server. Refunds are issued from the order page (administrators only) and go back to the customer's card.</p>
        </div>
      )}

      <div className="card mb-6 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map(([l, v, h]) => (
          <div key={l} className="card p-4"><p className="text-xs text-ink/60">{l}</p><p className="mt-1 font-display text-2xl font-semibold text-emerald-900">{v}</p><p className="mt-1 text-xs text-ink/55">{h}</p></div>
        ))}
      </div>
      {sum && sum.pending_orders + sum.abandoned_orders > 0 && <p className="mb-4 text-sm"><Link to="/admin/orders" className="text-emerald-800 underline">View unpaid checkouts in All Orders</Link> (tick “Include unpaid / abandoned”).</p>}

      <h2 className="mb-3 font-display text-2xl font-semibold text-emerald-900">Stripe payment records</h2>
      {!rows.length ? <p className="card p-6 text-sm text-ink/60">No card payments in this period.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50"><tr><th className="p-3">Date</th><th className="p-3">Order</th><th className="p-3">Customer</th><th className="p-3">Status</th><th className="p-3 text-right">Amount</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-emerald-900/5">
                  <td className="p-3">{formatDateTime(r.created_at)}</td>
                  <td className="p-3">{r.orders ? <Link to={`/admin/orders/${r.orders.id}`} className="font-semibold text-emerald-800 underline">{r.orders.order_number}</Link> : '–'}</td>
                  <td className="p-3">{r.orders?.customer_name}</td>
                  <td className="p-3"><span className={`chip ${r.status === 'succeeded' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-chilli'}`}>{PAYMENT_ROW_LABEL[r.status] ?? r.status}</span></td>
                  <td className="p-3 text-right font-medium">{r.amount_pence < 0 ? `−${gbp(-r.amount_pence)}` : gbp(r.amount_pence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
