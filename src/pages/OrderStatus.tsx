import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, CheckCircle2, Clock, CreditCard, MessageSquare, RotateCcw, Search, Send, XCircle } from 'lucide-react'
import { callFunction } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp } from '@/lib/format'
import { useSeo } from '@/components/Seo'
import { useSettings } from '@/lib/data'
import { useCart } from '@/store/cart'
import { OCCASION_LABEL, ORDER_TYPE_LABELS, STATUS_HELP, STATUS_LABELS, UNIT_LABELS, type OrderStatus, type OrderType } from '@/lib/types'

export interface OrderView {
  order_number: string; order_type: OrderType; status: OrderStatus; payment_status: string; is_test: boolean
  fulfilment: 'collection' | 'delivery'; scheduled_date: string; slot_start: string; slot_end: string; customer_first_name: string; address: string | null
  items: { menu_item_id: string | null; variant_id: string | null; name: string; variant: string | null; unit: string | null; quantity: number; line_total_pence: number; special_instructions: string | null; extras: { name: string; quantity: number }[]; choices?: { group_id: string | null; option_id: string | null; group: string; name: string; quantity: number; premium_pence: number }[]; allergens: string[] }[]
  request: null | { occasion: string; occasion_other: string | null; guests: number | null; budget_pence: number | null; dietary: string | null; allergies: string | null; instructions: string | null; packaging: string | null; requested_items: { name: string; quantity: number; unit?: string; label?: string | null; notes?: string | null; custom?: boolean; unit_price_pence?: number | null }[]; estimated_total_pence: number | null; has_photo: boolean }
  quote: null | { lines: { description: string; quantity: number; unit: string | null; unit_price_pence: number }[]; notes: string | null; sent_at: string }
  subtotal_pence: number; delivery_fee_pence: number; discount_pence: number; total_pence: number; suggested_deposit_pence: number | null
  deposit_pence: number | null; deposit_due_at: string | null; balance_due_at: string | null; amount_paid_pence: number; balance_pence: number
  can_pay_deposit: boolean; can_pay_balance: boolean; deposit_due_pence: number; balance_due_pence: number; deposit_overdue: boolean; online_payment_available: boolean
  can_reply: boolean; can_cancel: boolean; decline_reason: string | null
  messages: { direction: 'to_customer' | 'from_customer'; kind: string; subject: string | null; body: string; created_at: string }[]
  history: { status: OrderStatus; created_at: string }[]
  payments: { kind: string; amount_pence: number; when: string; verification: string; method: string }[]
}

type Access = { order_number: string; token?: string; email?: string }

const STEPS: { key: OrderStatus[]; label: string }[] = [
  { key: ['pending_approval', 'info_requested'], label: 'Request sent' },
  { key: ['awaiting_deposit'], label: 'Accepted' },
  { key: ['confirmed'], label: 'Confirmed' },
  { key: ['preparing'], label: 'Preparing' },
  { key: ['ready_for_collection', 'out_for_delivery'], label: 'Ready' },
  { key: ['completed'], label: 'Completed' },
]

function Progress({ status }: { status: OrderStatus }) {
  const idx = STEPS.findIndex((s) => s.key.includes(status))
  if (idx < 0) return null
  return (
    <ol className="mt-6 grid grid-cols-6 gap-1 text-center text-[11px] sm:text-xs">
      {STEPS.map((s, i) => (
        <li key={s.label} className="flex flex-col items-center gap-1">
          <span className={`h-2 w-full rounded-full ${i <= idx ? 'bg-emerald-600' : 'bg-emerald-900/10'}`} />
          <span className={i <= idx ? 'font-semibold text-emerald-900' : 'text-ink/45'}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}

export function OrderPanel({ o, access, onChange }: { o: OrderView; access: Access; onChange: (o: OrderView) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const navigate = useNavigate()
  const addLine = useCart((s) => s.add)
  const special = o.order_type === 'special' || o.order_type === 'event'
  const terminal = ['declined', 'cancelled', 'refunded'].includes(o.status)

  async function act(action: string, extra: Record<string, unknown> = {}) {
    setBusy(action); setError(null)
    try {
      if (action === 'pay') {
        const r = await callFunction<{ checkout_url: string }>('customer-order', { action, ...access, ...extra }, true)
        window.location.href = r.checkout_url
        return
      }
      const r = await callFunction<OrderView>('customer-order', { action, ...access, ...extra }, true)
      onChange(r)
      if (action === 'reply') setReply('')
      if (action === 'cancel') setCancelOpen(false)
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong') }
    setBusy(null)
  }

  function reorder() {
    let added = 0
    for (const i of o.items) {
      if (!i.menu_item_id || o.order_type === 'special' || o.order_type === 'event') continue
      addLine({ menu_item_id: i.menu_item_id, name: i.name, image_url: null, variant_id: i.variant_id, variant_name: i.variant, unit_price_pence: Math.round(i.line_total_pence / i.quantity) - (i.choices ?? []).reduce((a, c) => a + c.premium_pence * c.quantity, 0), extras: [], choices: (i.choices ?? []).filter((c) => c.group_id && c.option_id).map((c) => ({ group_id: c.group_id!, option_id: c.option_id!, group_heading: c.group, option_name: c.name, premium_pence: c.premium_pence, quantity: c.quantity })), quantity: i.quantity, special_instructions: i.special_instructions ?? '' })
      added++
    }
    if (added) navigate('/order')
  }

  const lines = special ? (o.quote ? o.quote.lines.map((l) => ({ name: l.description, qty: l.quantity, unit: l.unit, total: l.unit_price_pence * l.quantity, choices: '', extras: '', note: null as string | null, allergens: [] as string[] })) : [])
    : o.items.map((i) => ({ name: i.name + (i.variant ? ` (${i.variant})` : ''), qty: i.quantity, unit: i.unit, total: i.line_total_pence, choices: (i.choices ?? []).map((c) => `${c.name}${c.quantity > 1 ? ` ×${c.quantity}` : ''}`).join(' · '), extras: i.extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', '), note: i.special_instructions, allergens: i.allergens }))

  return (
    <div className="space-y-6">
      {o.is_test && <p className="rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 p-3 text-sm font-semibold text-sky-800">TEST ORDER: created by an administrator for testing.</p>}
      <div className="card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">{ORDER_TYPE_LABELS[o.order_type]} · {o.order_number}</p>
            <h1 className="mt-1 font-display text-3xl font-semibold text-emerald-900">{STATUS_LABELS[o.status]}</h1>
          </div>
          <span className="chip bg-cream-200">{o.fulfilment === 'delivery' ? 'Delivery' : 'Collection'} · {formatDate(o.scheduled_date)} · {o.slot_start}</span>
        </div>
        <p className="mt-3 text-ink/75">{STATUS_HELP[o.status] ?? ''}</p>
        {o.status === 'declined' && o.decline_reason && <p className="mt-2 text-sm text-ink/70"><strong>Reason:</strong> {o.decline_reason}</p>}
        {!terminal && <Progress status={o.status} />}
      </div>

      {/* Payment card */}
      {o.deposit_pence !== null && !terminal && (
        <div className="card p-6">
          <h2 className="font-display text-2xl font-semibold text-emerald-900">{special ? 'Your quote and payment' : 'Payment'}</h2>
          <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div className="flex justify-between rounded-lg bg-cream-100 p-3"><dt>Order total</dt><dd className="font-semibold">{gbp(o.total_pence)}</dd></div>
            <div className="flex justify-between rounded-lg bg-cream-100 p-3"><dt>Deposit required</dt><dd className="font-semibold">{gbp(o.deposit_pence)}</dd></div>
            <div className="flex justify-between rounded-lg bg-cream-100 p-3"><dt>Paid so far</dt><dd className="font-semibold">{gbp(o.amount_paid_pence)}</dd></div>
            <div className="flex justify-between rounded-lg bg-cream-100 p-3"><dt>Remaining balance</dt><dd className="font-semibold">{gbp(o.balance_pence)}</dd></div>
          </dl>
          {o.deposit_due_at && o.status === 'awaiting_deposit' && <p className={`mt-3 flex items-center gap-2 text-sm ${o.deposit_overdue ? 'text-chilli' : 'text-ink/70'}`}><Clock className="h-4 w-4" />Deposit due by {formatDateTime(o.deposit_due_at)}{o.deposit_overdue ? ' (deadline passed: please contact us)' : ''}</p>}
          {o.balance_due_at && <p className="mt-1 flex items-center gap-2 text-sm text-ink/70"><Clock className="h-4 w-4" />Balance due by {formatDateTime(o.balance_due_at)}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {o.can_pay_deposit && <button disabled={!!busy || o.deposit_overdue || !o.online_payment_available} onClick={() => act('pay', { kind: 'deposit' })} className="btn-primary"><CreditCard className="h-4 w-4" />{busy === 'pay' ? 'Opening secure payment…' : `Pay deposit · ${gbp(o.deposit_due_pence)}`}</button>}
            {o.can_pay_balance && <button disabled={!!busy || !o.online_payment_available} onClick={() => act('pay', { kind: 'balance' })} className="btn-outline"><CreditCard className="h-4 w-4" />Pay remaining balance · {gbp(o.balance_due_pence)}</button>}
          </div>
          {(o.can_pay_deposit || o.can_pay_balance) && !o.online_payment_available && <p className="mt-3 rounded-lg bg-gold-300/25 p-3 text-sm">Online card payment isn't available yet. We'll contact you about paying by cash or bank transfer, or you can message us below.</p>}
          {o.can_pay_deposit && o.online_payment_available && <p className="mt-2 text-xs text-ink/55">You'll pay on Stripe's secure page. Your order is confirmed once Stripe confirms the deposit.</p>}
          {o.payments.length > 0 && (
            <ul className="mt-4 space-y-1 border-t border-emerald-900/10 pt-3 text-sm">
              {o.payments.map((p, i) => <li key={i} className="flex justify-between"><span>{p.kind === 'refund' ? 'Refund' : p.kind === 'deposit' ? 'Deposit' : 'Payment'} · {formatDateTime(p.when)} · {p.verification === 'manual_admin' ? `recorded by us (${p.method.replace('_', ' ')})` : 'card'}</span><span>{p.amount_pence < 0 ? `−${gbp(-p.amount_pence)}` : gbp(p.amount_pence)}</span></li>)}
            </ul>
          )}
        </div>
      )}

      {/* Items / quote */}
      <div className="card p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">{special ? (o.quote ? 'Quote' : 'Your request') : 'Your order'}</h2>
        {special && !o.quote && o.request && (
          <>
            <p className="mt-2 text-sm text-ink/65">We'll send you a quote once we've reviewed your request.</p>
            <ul className="mt-3 divide-y divide-emerald-900/10 text-sm">
              {o.request.requested_items.map((r, i) => <li key={i} className="py-2"><strong>{r.quantity} {r.unit ? UNIT_LABELS[r.unit] ?? r.unit : ''}</strong> · {r.name}{r.label ? ` (${r.label})` : ''}{r.custom ? ' · custom dish' : ''}{r.notes && <span className="block text-ink/60">{r.notes}</span>}</li>)}
            </ul>
            {o.request.estimated_total_pence !== null && <p className="mt-3 text-sm">Estimated price from our catering list: <strong>{gbp(o.request.estimated_total_pence)}</strong> (your final quote may differ).</p>}
          </>
        )}
        {lines.length > 0 && (
          <ul className="mt-4 divide-y divide-emerald-900/10 text-sm">
            {lines.map((l, i) => (
              <li key={i} className="py-3">
                <div className="flex justify-between gap-3"><span><strong>{l.qty}{l.unit ? ` ${UNIT_LABELS[l.unit] ?? l.unit}` : '×'}</strong> {l.name}</span><span>{gbp(l.total)}</span></div>
                {l.choices && <p className="text-emerald-900/80">{l.choices}</p>}
                {l.extras && <p className="text-ink/60">+ {l.extras}</p>}
                {l.note && <p className="text-ink/60">“{l.note}”</p>}
                {l.allergens.length > 0 && <p className="text-xs text-amber-800">Allergens: {l.allergens.join(', ')}</p>}
              </li>
            ))}
          </ul>
        )}
        {(lines.length > 0) && (
          <dl className="mt-3 space-y-1 border-t border-emerald-900/10 pt-3 text-sm">
            <div className="flex justify-between"><dt>Subtotal</dt><dd>{gbp(o.subtotal_pence)}</dd></div>
            {o.discount_pence > 0 && <div className="flex justify-between text-emerald-800"><dt>Discount</dt><dd>−{gbp(o.discount_pence)}</dd></div>}
            {o.fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{o.delivery_fee_pence ? gbp(o.delivery_fee_pence) : 'Free'}</dd></div>}
            <div className="flex justify-between text-base font-semibold text-emerald-900"><dt>Total</dt><dd>{gbp(o.total_pence)}</dd></div>
            {o.deposit_pence === null && o.suggested_deposit_pence !== null && o.suggested_deposit_pence > 0 && !terminal && <p className="pt-1 text-xs text-ink/55">Estimated deposit if accepted: {gbp(o.suggested_deposit_pence)}. Nothing has been charged.</p>}
          </dl>
        )}
        {o.quote?.notes && <p className="mt-3 whitespace-pre-line rounded-lg bg-cream-100 p-3 text-sm">{o.quote.notes}</p>}
        {o.request && (
          <dl className="mt-4 grid gap-x-6 gap-y-1 border-t border-emerald-900/10 pt-3 text-sm sm:grid-cols-2">
            <div><dt className="inline text-ink/55">Occasion: </dt><dd className="inline">{o.request.occasion === 'other' && o.request.occasion_other ? o.request.occasion_other : OCCASION_LABEL[o.request.occasion]}</dd></div>
            {o.request.guests && <div><dt className="inline text-ink/55">Guests: </dt><dd className="inline">{o.request.guests}</dd></div>}
            {o.request.dietary && <div className="sm:col-span-2"><dt className="inline text-ink/55">Dietary: </dt><dd className="inline">{o.request.dietary}</dd></div>}
            {o.request.allergies && <div className="sm:col-span-2"><dt className="inline text-ink/55">Allergies: </dt><dd className="inline">{o.request.allergies}</dd></div>}
            {o.request.instructions && <div className="sm:col-span-2"><dt className="inline text-ink/55">Instructions: </dt><dd className="inline whitespace-pre-line">{o.request.instructions}</dd></div>}
            {o.request.packaging && <div className="sm:col-span-2"><dt className="inline text-ink/55">Packaging: </dt><dd className="inline">{o.request.packaging}</dd></div>}
          </dl>
        )}
        {o.address && <p className="mt-3 text-sm text-ink/70"><strong>Delivery to:</strong> {o.address}</p>}
        {!special && o.items.some((i) => i.menu_item_id) && <button onClick={reorder} className="btn-ghost mt-3 !px-3 !py-1.5 text-sm"><RotateCcw className="h-4 w-4" /> Order these again</button>}
      </div>

      {/* Messages */}
      <div className="card p-6">
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-emerald-900"><MessageSquare className="h-6 w-6" /> Messages</h2>
        <ul className="mt-4 space-y-3">
          {o.messages.map((m, i) => (
            <li key={i} className={`rounded-xl p-3 text-sm ${m.direction === 'from_customer' ? 'ml-8 bg-emerald-50' : 'mr-8 bg-cream-100'}`}>
              <p className="mb-1 text-xs text-ink/50">{m.direction === 'from_customer' ? 'You' : 'Taste of Serendip'} · {formatDateTime(m.created_at)}</p>
              <p className="whitespace-pre-line">{m.body.replace(/\n\nView your order: \S+/, '')}</p>
            </li>
          ))}
          {!o.messages.length && <li className="text-sm text-ink/55">No messages yet.</li>}
        </ul>
        {o.can_reply && (
          <form onSubmit={(e: FormEvent) => { e.preventDefault(); void act('reply', { message: reply }) }} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <label htmlFor="reply" className="sr-only">Your message</label>
            <textarea id="reply" rows={2} value={reply} onChange={(e) => setReply(e.target.value)} maxLength={2000} placeholder={o.status === 'info_requested' ? 'Type your answer here…' : 'Send us a message about this order…'} className="input flex-1" />
            <button disabled={!!busy || reply.trim().length < 2} className="btn-primary self-end"><Send className="h-4 w-4" />Send</button>
          </form>
        )}
      </div>

      {error && <p className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-chilli" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}

      {o.can_cancel && (
        <div className="text-center">
          {!cancelOpen ? <button onClick={() => setCancelOpen(true)} className="text-sm text-ink/60 underline">{o.amount_paid_pence > 0 ? 'Request cancellation' : 'Cancel this request'}</button> : (
            <div className="card mx-auto max-w-lg p-5 text-left">
              <p className="font-semibold">{o.amount_paid_pence > 0 ? 'Request cancellation' : 'Cancel this request?'}</p>
              <p className="mt-1 text-sm text-ink/65">{o.amount_paid_pence > 0 ? "You've paid a deposit, so we'll review your request and confirm any refund under our refund policy." : 'Nothing has been charged, so this cancels straight away.'}</p>
              <textarea value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={2} className="input mt-3" placeholder="Reason (optional)" />
              <div className="mt-3 flex justify-end gap-2"><button onClick={() => setCancelOpen(false)} className="btn-ghost">Keep my order</button><button disabled={!!busy} onClick={() => act('cancel', { reason: cancelReason })} className="btn-primary !bg-chilli"><XCircle className="h-4 w-4" />{o.amount_paid_pence > 0 ? 'Send request' : 'Cancel request'}</button></div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function OrderViewPage() {
  useSeo('Your order')
  const [params] = useSearchParams()
  const access: Access = { order_number: params.get('order') ?? '', token: params.get('token') ?? undefined }
  const [o, setO] = useState<OrderView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isNew = params.get('new') === '1'
  const paid = params.get('paid') === '1'

  const load = useCallback(() => {
    callFunction<OrderView>('customer-order', { action: 'get', ...access }, true).then(setO).catch((e) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.order_number, access.token])
  useEffect(() => { load() }, [load])
  // After returning from Stripe, the webhook may take a few seconds: refresh until it lands
  useEffect(() => {
    if (!paid || !o || o.status !== 'awaiting_deposit') return
    const t = setTimeout(load, 3000)
    return () => clearTimeout(t)
  }, [paid, o, load])

  return (
    <div className="container-x max-w-3xl py-10">
      {isNew && o && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl bg-emerald-50 p-5 ring-1 ring-emerald-700/20">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
          <div><p className="font-semibold text-emerald-900">Request sent: {o.order_number}</p><p className="text-sm text-ink/75">This is a request, not a confirmed booking. Nothing has been charged. Keep this page (bookmark it) to see our reply, pay your deposit and send messages.</p></div>
        </div>
      )}
      {paid && o?.status === 'awaiting_deposit' && <p className="mb-6 rounded-xl bg-gold-300/30 p-4 text-sm">Thank you. We're waiting for Stripe to confirm your payment; this page will update automatically.</p>}
      {error && <div className="card p-6 text-center"><p className="text-chilli">{error}</p><Link to="/track" className="btn-outline mt-4">Find an order</Link></div>}
      {!o && !error && <p className="text-ink/60">Loading your order…</p>}
      {o && <OrderPanel o={o} access={access} onChange={setO} />}
    </div>
  )
}

/** Old confirmation links (before the approval model) still work. */
export function OrderConfirmation() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  useEffect(() => { navigate(`/order/view?${params.toString()}`, { replace: true }) }, [navigate, params])
  return null
}

export function TrackOrder() {
  useSeo('Track your order')
  const [params] = useSearchParams()
  const { data: s } = useSettings()
  const [num, setNum] = useState(params.get('order') ?? '')
  const [email, setEmail] = useState('')
  const [o, setO] = useState<OrderView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function find(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError(null)
    try { setO(await callFunction<OrderView>('customer-order', { action: 'get', order_number: num, email }, true)) } catch (err) { setError(err instanceof Error ? err.message : 'Not found'); setO(null) }
    setBusy(false)
  }
  return (
    <div className="container-x max-w-3xl py-10">
      {!o ? (
        <div className="card mx-auto max-w-md p-6">
          <h1 className="font-display text-3xl font-semibold text-emerald-900">Track your order</h1>
          <p className="mt-2 text-sm text-ink/65">Enter your order number and the email you used.</p>
          <form onSubmit={find} className="mt-5 space-y-3">
            <div><label htmlFor="num" className="label">Order number</label><input id="num" value={num} onChange={(e) => setNum(e.target.value.toUpperCase())} className="input" placeholder="TOS-261205-1001" required /></div>
            <div><label htmlFor="em" className="label">Email</label><input id="em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" required /></div>
            {error && <p className="text-sm text-chilli">{error}</p>}
            <button disabled={busy} className="btn-primary w-full"><Search className="h-4 w-4" />{busy ? 'Searching…' : 'Find my order'}</button>
          </form>
          <p className="mt-4 text-center text-sm text-ink/60">Have an account? <Link to="/account" className="underline">Sign in</Link> to see all your orders.</p>
          {s?.contact_phone && <p className="mt-2 text-center text-xs text-ink/50">Need help? Call {s.contact_phone}</p>}
        </div>
      ) : <OrderPanel o={o} access={{ order_number: num, email }} onChange={setO} />}
    </div>
  )
}
