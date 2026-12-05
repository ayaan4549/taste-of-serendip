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

interface PaymentRow { id: string; created_at: string; paid_at: string | null; status: string; kind: string | null; method: string | null; verification: string | null; reference: string | null; note: string | null; recorded_by_email: string | null; amount_pence: number; stripe_payment_intent_id: string | null; orders: { id: string; order_number: string; customer_name: string; is_test: boolean } | null }
interface V2 { deposits_received_pence: number; balances_received_pence: number; stripe_received_pence: number; manual_received_pence: number; refunds_pence: number; outstanding_balance_pence: number; awaiting_deposit: number }

const ROW_STATUS: Record<string, string> = { succeeded: 'Received', pending: 'Not paid yet', failed: 'Failed', expired: 'Checkout expired', refunded: 'Refunded', partially_refunded: 'Partly refunded', amount_mismatch: 'Amount mismatch: check in Stripe' }
const METHOD: Record<string, string> = { cash: 'Cash', bank_transfer: 'Bank transfer', card_terminal: 'Card machine', other: 'Other', stripe: 'Card (Stripe)' }
const monthStart = () => `${londonToday().slice(0, 8)}01`

export default function Payments() {
  const toast = useToast()
  const [s, setS] = useState<Settings | null>(null)
  const [stripeReady, setStripeReady] = useState<boolean | null>(null)
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(londonToday())
  const [sum, setSum] = useState<V2 | null>(null)
  const [rows, setRows] = useState<PaymentRow[]>([])
  const [method, setMethod] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase.from('restaurant_settings').select('*').eq('id', 1).single().then(({ data }) => setS(data as Settings))
    callFunction<{ card_payments: boolean }>('checkout', { action: 'status' }).then((r) => setStripeReady(r.card_payments)).catch(() => setStripeReady(false))
  }, [])

  const load = useCallback(async () => {
    const [r, p] = await Promise.all([
      supabase.rpc('admin_report_v2', { _from: from, _to: to }),
      supabase.from('payments').select('id, created_at, paid_at, status, kind, method, verification, reference, note, recorded_by_email, amount_pence, stripe_payment_intent_id, orders(id, order_number, customer_name, is_test)')
        .gte('created_at', new Date(`${from}T00:00:00`).toISOString()).lte('created_at', new Date(`${to}T23:59:59`).toISOString())
        .order('created_at', { ascending: false }).limit(500),
    ])
    setError(r.error?.message ?? p.error?.message ?? null)
    setSum((r.data ?? null) as V2 | null)
    setRows((p.data ?? []) as unknown as PaymentRow[])
  }, [from, to])
  useEffect(() => { void load() }, [load])

  async function save(patch: Partial<Settings>, msg: string) {
    const { error } = await supabase.from('restaurant_settings').update(patch).eq('id', 1)
    if (error) return toast.fail(error)
    setS((cur) => (cur ? { ...cur, ...patch } : cur)); invalidate('settings'); toast.ok(msg)
  }
  const shown = rows.filter((r) => !method || (method === 'stripe' ? r.verification === 'stripe_webhook' || r.method === 'stripe' : r.method === method))

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Date,Order,Test,Customer,Type,Method,Verified by,Reference,Note,Status,Amount (GBP)', ...shown.map((r) => [r.paid_at ?? r.created_at, r.orders?.order_number, r.orders?.is_test ? 'TEST' : '', r.orders?.customer_name, r.kind ?? 'payment', METHOD[r.method ?? ''] ?? r.method ?? 'Card', r.verification === 'manual_admin' ? `Manually verified by admin ${r.recorded_by_email ?? ''}` : r.verification === 'stripe_webhook' ? 'Stripe' : 'Not confirmed', r.reference ?? r.stripe_payment_intent_id, r.note, ROW_STATUS[r.status] ?? r.status, (r.amount_pence / 100).toFixed(2)].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `payments-${from}-to-${to}.csv`; a.click()
  }

  const cards: [string, string, string][] = sum ? [
    ['Deposits received', gbp(Number(sum.deposits_received_pence)), 'In this period'],
    ['Balances received', gbp(Number(sum.balances_received_pence)), 'In this period'],
    ['Card (confirmed by Stripe)', gbp(Number(sum.stripe_received_pence)), 'Only counted once Stripe confirms'],
    ['Cash / bank (manually verified)', gbp(Number(sum.manual_received_pence)), 'Recorded by an administrator'],
    ['Refunds', gbp(Number(sum.refunds_pence)), 'In this period'],
    ['Balances outstanding', gbp(Number(sum.outstanding_balance_pence)), 'All confirmed orders, any date'],
  ] : []

  return (
    <div>
      <PageHeader title="Payments"><button onClick={exportCsv} disabled={!shown.length} className="btn-outline"><Download className="h-4 w-4" /> Export CSV</button></PageHeader>

      {s && (
        <div className="card mb-6 p-5">
          <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">How customers pay</h2>
          <p className="mb-3 text-sm text-ink/70">Customers never pay when they send a request. After you accept, they pay the deposit online (if card payments are on) or by cash / bank transfer that you record on the order. The balance can be paid online or in person.</p>
          {stripeReady === false && s.online_payments_enabled && <p className="mb-3 flex items-start gap-2 rounded-lg bg-gold-300/25 p-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-gold-700" /> Card payments are switched on, but Stripe isn't connected yet, so customers will be told to pay by cash or bank transfer instead.</p>}
          {stripeReady && <p className="mb-3 flex items-center gap-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" /> Stripe is connected. Customers pay on Stripe's secure page; card details never reach this website.</p>}
          <Toggle checked={s.online_payments_enabled} onChange={(v) => save({ online_payments_enabled: v }, v ? 'Card payments switched on' : 'Card payments switched off')} label="Let customers pay deposits and balances by card (Stripe)" />
          <p className="mt-2 text-xs text-ink/55">A card payment only counts once Stripe confirms it to our server. Manual payments are always labelled “Manually verified by admin” with the name of the person who recorded them.</p>
        </div>
      )}

      <div className="card mb-6 flex flex-wrap items-end gap-3 p-4">
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">All</option><option value="stripe">Card (Stripe)</option><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="card_terminal">Card machine</option><option value="other">Other</option></select></Field>
      </div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(([l, v, h]) => <div key={l} className="card p-4"><p className="text-xs text-ink/60">{l}</p><p className="mt-1 font-display text-2xl font-semibold text-emerald-900">{v}</p><p className="mt-1 text-xs text-ink/55">{h}</p></div>)}
      </div>
      <p className="mb-4 text-sm"><Link to="/admin/balances" className="text-emerald-800 underline">See outstanding balances</Link> · Figures exclude test orders.</p>

      <h2 className="mb-3 font-display text-2xl font-semibold text-emerald-900">Payment ledger</h2>
      {!shown.length ? <p className="card p-6 text-sm text-ink/60">No payments in this period.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50"><tr><th className="p-3">Date</th><th className="p-3">Order</th><th className="p-3">Type</th><th className="p-3">Method</th><th className="p-3">Verified by</th><th className="p-3">Status</th><th className="p-3 text-right">Amount</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-emerald-900/5 align-top">
                  <td className="p-3">{formatDateTime(r.paid_at ?? r.created_at)}</td>
                  <td className="p-3">{r.orders ? <Link to={`/admin/orders/${r.orders.id}`} className="font-semibold text-emerald-800 underline">{r.orders.order_number}</Link> : '–'}{r.orders?.is_test && <span className="chip ml-1 bg-sky-100 text-sky-800">TEST</span>}<span className="block text-xs text-ink/55">{r.orders?.customer_name}</span></td>
                  <td className="p-3 capitalize">{r.kind ?? 'payment'}</td>
                  <td className="p-3">{METHOD[r.method ?? ''] ?? r.method ?? 'Card'}{(r.reference || r.stripe_payment_intent_id) && <span className="block break-all text-xs text-ink/50">{r.reference ?? r.stripe_payment_intent_id}</span>}{r.note && <span className="block text-xs text-ink/50">{r.note}</span>}</td>
                  <td className="p-3 text-xs">{r.verification === 'manual_admin' ? <span className="chip bg-amber-100 text-amber-800">Manually verified by admin{r.recorded_by_email ? ` (${r.recorded_by_email})` : ''}</span> : r.verification === 'stripe_webhook' ? <span className="chip bg-emerald-50 text-emerald-800">Confirmed by Stripe</span> : <span className="chip bg-ink/10">Not confirmed</span>}</td>
                  <td className="p-3"><span className={`chip ${r.status === 'succeeded' ? 'bg-emerald-100 text-emerald-800' : 'bg-ink/10 text-ink/70'}`}>{ROW_STATUS[r.status] ?? r.status}</span></td>
                  <td className="p-3 text-right font-medium">{r.amount_pence < 0 ? `−${gbp(-r.amount_pence)}` : gbp(r.amount_pence)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {toast.node}
    </div>
  )
}
