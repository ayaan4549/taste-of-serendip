import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Clock, Loader2, Search, XCircle } from 'lucide-react'
import { callFunction } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp } from '@/lib/format'
import { PAYMENT_LABELS, STATUS_LABELS, type OrderStatus, type PaymentStatus } from '@/lib/types'
import { useCart } from '@/store/cart'
import { useSeo } from '@/components/Seo'
import { PageHero } from './ContentPage'

interface TrackedOrder {
  order_number: string
  status: OrderStatus
  payment_status: PaymentStatus
  payment_method: 'card' | 'pay_on_collection'
  fulfilment: 'collection' | 'delivery'
  scheduled_date: string
  slot_start: string
  slot_end: string
  customer_first_name: string
  address: string | null
  items: { name: string; variant: string | null; quantity: number; line_total_pence: number; special_instructions: string | null; extras: { name: string; quantity: number }[]; allergens: string[] }[]
  subtotal_pence: number
  delivery_fee_pence: number
  discount_pence: number
  total_pence: number
  history: { status: OrderStatus; created_at: string }[]
}

function OrderDetails({ o }: { o: TrackedOrder }) {
  const steps: OrderStatus[] = o.fulfilment === 'delivery'
    ? ['new', 'accepted', 'preparing', 'out_for_delivery', 'completed']
    : ['new', 'accepted', 'preparing', 'ready_for_collection', 'completed']
  const current = steps.indexOf(o.status)
  const ended = o.status === 'cancelled' || o.status === 'refunded'
  return (
    <div className="space-y-6">
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-ink/60">Order number</p>
            <p className="font-display text-3xl font-semibold text-emerald-900">{o.order_number}</p>
          </div>
          <span className={`chip px-3 py-1 text-sm ${o.payment_status === 'paid' ? 'bg-emerald-100 text-emerald-800' : ['failed', 'expired'].includes(o.payment_status) ? 'bg-red-50 text-chilli' : 'bg-gold-300/40 text-ink'}`}>{PAYMENT_LABELS[o.payment_status]}</span>
        </div>
        <p className="mt-4 text-ink/80"><strong>{o.fulfilment === 'delivery' ? 'Delivery' : 'Collection'}:</strong> {formatDate(o.scheduled_date)}, {o.slot_start}–{o.slot_end}</p>
        {o.address && <p className="text-ink/80"><strong>Address:</strong> {o.address}</p>}

        {ended ? (
          <p className="mt-6 flex items-center gap-2 font-semibold text-chilli"><XCircle className="h-5 w-5" /> {STATUS_LABELS[o.status]}</p>
        ) : (
          <ol className="mt-6 grid grid-cols-5 gap-1">
            {steps.map((s, i) => (
              <li key={s} className="text-center">
                <div className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full ${i <= current ? 'bg-emerald-800 text-gold-300' : 'bg-emerald-900/10 text-ink/40'}`}>
                  {i < current ? <CheckCircle2 className="h-4 w-4" /> : i === current ? <Clock className="h-4 w-4" /> : <span className="text-xs">{i + 1}</span>}
                </div>
                <p className={`mt-1 text-[11px] leading-tight sm:text-xs ${i <= current ? 'font-semibold text-emerald-900' : 'text-ink/50'}`}>{STATUS_LABELS[s]}</p>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">Your items</h2>
        <ul className="mt-3 divide-y divide-emerald-900/10 text-sm">
          {o.items.map((i, idx) => (
            <li key={idx} className="py-3">
              <div className="flex justify-between gap-3"><span><strong>{i.quantity}×</strong> {i.name}{i.variant ? ` (${i.variant})` : ''}</span><span>{gbp(i.line_total_pence)}</span></div>
              {i.extras.length > 0 && <p className="text-ink/60">+ {i.extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', ')}</p>}
              {i.special_instructions && <p className="italic text-ink/55">“{i.special_instructions}”</p>}
              <p className="text-xs text-amber-800">Allergens: {i.allergens.length ? i.allergens.join(', ') : 'please ask us'}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-emerald-900/10 pt-3 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{gbp(o.subtotal_pence)}</dd></div>
          {o.discount_pence > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{gbp(o.discount_pence)}</dd></div>}
          {o.fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{gbp(o.delivery_fee_pence)}</dd></div>}
          <div className="flex justify-between text-lg font-semibold text-emerald-900"><dt>Total</dt><dd>{gbp(o.total_pence)}</dd></div>
        </dl>
      </div>

      {o.history.length > 0 && (
        <div className="card p-5 text-sm sm:p-6">
          <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">Updates</h2>
          <ul className="space-y-1 text-ink/70">{o.history.map((h, i) => <li key={i}>{formatDateTime(h.created_at)}: {STATUS_LABELS[h.status]}</li>)}</ul>
        </div>
      )}
    </div>
  )
}

export function OrderConfirmation() {
  useSeo('Order confirmation')
  const [params] = useSearchParams()
  const orderNumber = params.get('order') ?? ''
  const token = params.get('token') ?? ''
  const clear = useCart((s) => s.clear)
  const [order, setOrder] = useState<TrackedOrder | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempts, setAttempts] = useState(0)

  useEffect(() => { clear() }, [clear])

  useEffect(() => {
    let cancelled = false
    callFunction<TrackedOrder>('track-order', { order_number: orderNumber, token })
      .then((o) => {
        if (cancelled) return
        setOrder(o)
        // Card payments are confirmed by Stripe's webhook: poll briefly until it arrives.
        if (o.payment_status === 'awaiting_payment' && attempts < 20) setTimeout(() => setAttempts((a) => a + 1), 3000)
      })
      .catch((e) => !cancelled && setError(e.message))
    return () => { cancelled = true }
  }, [orderNumber, token, attempts])

  const waiting = order?.payment_status === 'awaiting_payment'
  return (
    <div className="container-x max-w-2xl py-12">
      {error && <div className="card p-6 text-center"><p className="text-chilli">{error}</p><Link to="/track" className="btn-outline mt-4">Track an order</Link></div>}
      {!order && !error && <p className="flex items-center justify-center gap-2 py-20 text-ink/60"><Loader2 className="h-5 w-5 animate-spin" /> Loading your order…</p>}
      {order && (
        <>
          <div className="mb-6 text-center">
            {waiting ? (
              <><Loader2 className="mx-auto h-12 w-12 animate-spin text-gold-600" /><h1 className="section-title mt-3">Confirming your payment…</h1><p className="mt-2 text-ink/70">This usually takes a few seconds. Please don't pay again.{attempts >= 20 && ' It is taking longer than usual. We will email you as soon as it is confirmed.'}</p></>
            ) : order.payment_status === 'paid' || order.payment_status === 'pay_on_collection' ? (
              <><CheckCircle2 className="mx-auto h-14 w-14 text-emerald-700" /><h1 className="section-title mt-3">Thank you, {order.customer_first_name}!</h1><p className="mt-2 text-ink/70">Your order has been received. A confirmation has been sent to your email.</p></>
            ) : (
              <><XCircle className="mx-auto h-14 w-14 text-chilli" /><h1 className="section-title mt-3">Payment not completed</h1><p className="mt-2 text-ink/70">You have not been charged. <Link to="/order" className="underline">Return to the menu</Link> to try again.</p></>
            )}
          </div>
          <OrderDetails o={order} />
          <p className="mt-6 text-center text-sm text-ink/60">Bookmark this page or use <Link to={`/track?order=${order.order_number}`} className="underline">order tracking</Link> with your email to check progress.</p>
        </>
      )}
    </div>
  )
}

export function TrackOrder() {
  useSeo('Track your order')
  const [params] = useSearchParams()
  const [num, setNum] = useState(params.get('order') ?? '')
  const [email, setEmail] = useState('')
  const [order, setOrder] = useState<TrackedOrder | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function lookup(e?: FormEvent) {
    e?.preventDefault()
    setBusy(true); setError(null)
    try { setOrder(await callFunction<TrackedOrder>('track-order', { order_number: num, email })) }
    catch (err) { setOrder(null); setError(err instanceof Error ? err.message : 'Not found') }
    setBusy(false)
  }

  return (
    <>
      <PageHero eyebrow="Order status" title="Track your order" />
      <div className="container-x max-w-2xl py-10">
        <form onSubmit={lookup} className="card grid gap-4 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end sm:p-6">
          <div><label htmlFor="on" className="label">Order number</label><input id="on" required value={num} onChange={(e) => setNum(e.target.value.toUpperCase())} className="input" placeholder="TOS-…" /></div>
          <div><label htmlFor="em" className="label">Email used for the order</label><input id="em" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input" /></div>
          <button className="btn-primary" disabled={busy}><Search className="h-4 w-4" />{busy ? 'Checking…' : 'Track'}</button>
        </form>
        {error && <p className="mt-4 text-center text-chilli" role="alert">{error}</p>}
        {order && <div className="mt-6"><OrderDetails o={order} /><button onClick={() => lookup()} className="btn-ghost mt-4 w-full">Refresh status</button></div>}
      </div>
    </>
  )
}
