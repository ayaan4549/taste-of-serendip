import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, CheckCircle2, CreditCard, Lock, MapPin, Store, Truck } from 'lucide-react'
import { useCart, toServerItems, lineTotal } from '@/store/cart'
import { callFunction, ApiError } from '@/lib/supabase'
import { formatDate, gbp } from '@/lib/format'
import { useMenu, useSettings } from '@/lib/data'
import { useSeo } from '@/components/Seo'
import type { Fulfilment } from '@/lib/types'

interface Status { ordering_open: boolean; message: string | null; collection_enabled: boolean; delivery_enabled: boolean; card_payments: boolean; pay_on_collection: boolean }
interface SlotDay { date: string; slots: { id: string; start: string; end: string; available: boolean }[] }
interface Quote { items_subtotal_pence: number; extras_total_pence: number; subtotal_pence: number; delivery_fee_pence: number; discount_pence: number; total_pence: number; discount_error: string | null }

const uuid = () => crypto.randomUUID()

export default function Checkout() {
  useSeo('Checkout')
  const lines = useCart((s) => s.lines)
  const { data: settings } = useSettings()
  const { data: menu } = useMenu()
  const [params] = useSearchParams()
  const cancelled = params.get('cancelled')

  const [status, setStatus] = useState<Status | null>(null)
  const [fulfilment, setFulfilment] = useState<Fulfilment>('collection')
  const [postcode, setPostcode] = useState('')
  const [postcodeState, setPostcodeState] = useState<{ ok: boolean; msg: string } | null>(null)
  const [address, setAddress] = useState({ line1: '', line2: '', city: 'Glasgow' })
  const [deliveryInstructions, setDeliveryInstructions] = useState('')
  const [days, setDays] = useState<SlotDay[] | null>(null)
  const [slotsError, setSlotsError] = useState<string | null>(null)
  const [limitedNote, setLimitedNote] = useState<string | null>(null)
  const [date, setDate] = useState('')
  const [slotId, setSlotId] = useState('')
  const [customer, setCustomer] = useState({ name: '', email: '', phone: '' })
  const [orderNotes, setOrderNotes] = useState('')
  const [discountInput, setDiscountInput] = useState('')
  const [discountCode, setDiscountCode] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'card' | 'pay_on_collection'>('card')
  const [agree, setAgree] = useState(false)
  const [marketing, setMarketing] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoteCode, setQuoteCode] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const idemKey = useRef(uuid())

  // Ordering status
  useEffect(() => {
    callFunction<Status>('checkout', { action: 'status' }).then((s) => {
      setStatus(s)
      if (!s.collection_enabled && s.delivery_enabled) setFulfilment('delivery')
      if (!s.card_payments && s.pay_on_collection) setPaymentMethod('pay_on_collection')
    }).catch(() => setStatus({ ordering_open: false, message: 'We could not connect. Please refresh the page.', collection_enabled: false, delivery_enabled: false, card_payments: false, pay_on_collection: false }))
  }, [])

  // Time slots for the chosen method (limited to certain days if the basket has e.g. weekend-only feasts)
  const itemIdsKey = [...new Set(lines.map((l) => l.menu_item_id))].sort().join(',')
  const qtyKey = JSON.stringify(Object.fromEntries([...lines.reduce((m, l) => m.set(l.menu_item_id, (m.get(l.menu_item_id) ?? 0) + l.quantity), new Map<string, number>())].sort()))
  useEffect(() => {
    if (!status?.ordering_open) return
    setDays(null); setSlotsError(null); setSlotId('')
    callFunction<{ days: SlotDay[]; limited_days: number[] | null; limited_items: string[] }>('checkout', { action: 'slots', fulfilment, item_ids: itemIdsKey ? itemIdsKey.split(',') : [], quantities: JSON.parse(qtyKey) })
      .then((r) => {
        setDays(r.days); setDate(r.days[0]?.date ?? '')
        const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        setLimitedNote(r.limited_days ? (r.limited_days.length ? `${r.limited_items.join(', ')} ${r.limited_items.length > 1 ? 'are' : 'is'} available on ${[1, 2, 3, 4, 5, 6, 0].filter((d) => r.limited_days!.includes(d)).map((d) => names[d]).join(' and ')} only, so only those days are shown.` : `${r.limited_items.join(' and ')} can't be ordered for the same day. Please order them separately.`) : null)
      })
      .catch((e) => setSlotsError(e.message))
  }, [fulfilment, status?.ordering_open, itemIdsKey, qtyKey])

  useEffect(() => { if (fulfilment === 'delivery' && paymentMethod === 'pay_on_collection') setPaymentMethod('card') }, [fulfilment, paymentMethod])

  const deliveryReady = fulfilment === 'collection' || postcodeState?.ok
  const items = useMemo(() => toServerItems(lines), [lines])

  // Server-side price quote (debounced)
  useEffect(() => {
    if (!lines.length || !status?.ordering_open || !deliveryReady) { setQuote(null); return }
    const t = setTimeout(() => {
      callFunction<Quote>('checkout', { action: 'quote', items, fulfilment, postcode, discount_code: discountCode })
        .then((q) => { setQuote(q); setQuoteError(null); setQuoteCode(null) })
        .catch((e: ApiError) => { setQuote(null); setQuoteError(e.message); setQuoteCode(e.code ?? null) })
    }, 250)
    return () => clearTimeout(t)
  }, [items, fulfilment, postcode, discountCode, deliveryReady, lines.length, status?.ordering_open])

  // Any change to the order gets a fresh idempotency key (double-clicks on the same order reuse it).
  useEffect(() => { idemKey.current = uuid() }, [items, fulfilment, postcode, date, slotId, discountCode, paymentMethod, customer, address])

  async function checkPostcode() {
    setPostcodeState(null)
    try {
      const r = await callFunction<{ delivers: boolean; postcode: string; fee_pence?: number; min_order_pence?: number; free_over_pence?: number | null }>('checkout', { action: 'check_postcode', postcode })
      setPostcode(r.postcode)
      if (r.delivers) {
        const parts = [`Great, we deliver to ${r.postcode}. Delivery: ${gbp(r.fee_pence ?? 0)}`]
        if (r.min_order_pence) parts.push(`minimum order ${gbp(r.min_order_pence)}`)
        if (r.free_over_pence) parts.push(`free over ${gbp(r.free_over_pence)}`)
        setPostcodeState({ ok: true, msg: parts.join(' · ') })
      } else {
        setPostcodeState({ ok: false, msg: `Sorry, we don't deliver to ${r.postcode} yet. You're welcome to collect your order instead.` })
      }
    } catch (e) {
      setPostcodeState({ ok: false, msg: e instanceof Error ? e.message : 'Please enter a valid postcode.' })
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSubmitError(null)
    if (!slotId) { setSubmitError('Please choose a time.'); return }
    if (!agree) { setSubmitError('Please confirm you have read the allergen information and terms.'); return }
    setSubmitting(true)
    try {
      const r = await callFunction<{ order_number: string; checkout_url?: string; confirmation_url?: string; already_placed?: boolean }>('checkout', {
        action: 'create', idempotency_key: idemKey.current, items, fulfilment, postcode, address, delivery_instructions: deliveryInstructions,
        scheduled_date: date, time_slot_id: slotId, customer, order_notes: orderNotes, discount_code: discountCode,
        payment_method: paymentMethod, marketing_consent: marketing,
      })
      if (r.checkout_url) { window.location.href = r.checkout_url; return }
      if (r.confirmation_url) { window.location.href = r.confirmation_url; return }
      if (r.already_placed) { window.location.href = `/track?order=${encodeURIComponent(r.order_number)}`; return }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Something went wrong.')
      if (err instanceof ApiError && err.code === 'SESSION_EXPIRED') idemKey.current = uuid()
      if (err instanceof ApiError && ['SLOT_FULL', 'BAD_SLOT', 'MENU_DATE_UNAVAILABLE'].includes(err.code ?? '')) {
        callFunction<{ days: SlotDay[] }>('checkout', { action: 'slots', fulfilment, item_ids: itemIdsKey ? itemIdsKey.split(',') : [], quantities: JSON.parse(qtyKey) }).then((r) => setDays(r.days)).catch(() => {})
      }
    }
    setSubmitting(false)
  }

  if (!lines.length) {
    return (
      <div className="container-x py-24 text-center">
        <h1 className="section-title">Your basket is empty</h1>
        {cancelled && <p className="mt-3 text-ink/70">Your payment was cancelled.</p>}
        <Link to="/order" className="btn-primary mt-6">Browse the menu</Link>
      </div>
    )
  }

  const day = days?.find((d) => d.date === date)
  const allergenFor = (id: string) => menu?.items.find((m) => m.id === id)

  return (
    <div className="container-x py-10">
      <h1 className="section-title">Checkout</h1>
      {cancelled && <p className="mt-4 rounded-xl bg-gold-300/30 p-4 text-sm">Payment for order {cancelled} was not completed, so you have not been charged. Your basket is still here: you can try again below.</p>}
      {status && !status.ordering_open && <p className="mt-4 rounded-xl bg-gold-300/30 p-4 text-sm font-medium">{status.message}</p>}

      <form onSubmit={submit} className="mt-8 grid gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {/* 1. Method */}
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">1. Collection or delivery?</h2>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {([['collection', 'Collection', Store, status?.collection_enabled], ['delivery', 'Delivery', Truck, status?.delivery_enabled]] as const).map(([v, label, Icon, enabled]) => (
                <button type="button" key={v} disabled={!enabled} onClick={() => setFulfilment(v)}
                  className={`flex flex-col items-center gap-2 rounded-xl border-2 p-4 font-semibold transition disabled:opacity-40 ${fulfilment === v ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-emerald-900/10 bg-white text-ink/70'}`}>
                  <Icon className="h-6 w-6" />{label}{!enabled && status && <span className="text-xs font-normal">Unavailable</span>}
                </button>
              ))}
            </div>

            {fulfilment === 'delivery' && (
              <div className="mt-5 space-y-4">
                <div>
                  <label htmlFor="postcode" className="label">Postcode</label>
                  <div className="flex gap-2">
                    <input id="postcode" value={postcode} onChange={(e) => { setPostcode(e.target.value.toUpperCase()); setPostcodeState(null) }} className="input" placeholder="e.g. G3 8AB" autoComplete="postal-code" required />
                    <button type="button" onClick={checkPostcode} className="btn-outline shrink-0">Check</button>
                  </div>
                  {postcodeState && (
                    <p className={`mt-2 flex items-start gap-2 text-sm ${postcodeState.ok ? 'text-emerald-800' : 'text-chilli'}`}>
                      {postcodeState.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                      <span>{postcodeState.msg}{!postcodeState.ok && status?.collection_enabled && <> <button type="button" onClick={() => setFulfilment('collection')} className="font-semibold underline">Switch to collection</button></>}</span>
                    </p>
                  )}
                </div>
                {postcodeState?.ok && (
                  <>
                    <div><label htmlFor="a1" className="label">Address line 1</label><input id="a1" required value={address.line1} onChange={(e) => setAddress({ ...address, line1: e.target.value })} className="input" autoComplete="address-line1" /></div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div><label htmlFor="a2" className="label">Address line 2 <span className="text-ink/40">(optional)</span></label><input id="a2" value={address.line2} onChange={(e) => setAddress({ ...address, line2: e.target.value })} className="input" autoComplete="address-line2" /></div>
                      <div><label htmlFor="city" className="label">Town / city</label><input id="city" value={address.city} onChange={(e) => setAddress({ ...address, city: e.target.value })} className="input" autoComplete="address-level2" /></div>
                    </div>
                    <div><label htmlFor="di" className="label">Delivery instructions <span className="text-ink/40">(optional)</span></label><input id="di" maxLength={300} value={deliveryInstructions} onChange={(e) => setDeliveryInstructions(e.target.value)} className="input" placeholder="e.g. flat number, buzzer, where to leave it" /></div>
                  </>
                )}
              </div>
            )}
          </section>

          {/* 2. Time */}
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">2. Choose a {fulfilment} time</h2>
            {limitedNote && <p className="mt-3 rounded-lg bg-gold-300/30 p-3 text-sm">{limitedNote}</p>}
            {slotsError && <p className="mt-3 text-sm text-chilli">{slotsError}</p>}
            {status?.ordering_open && !days && !slotsError && <p className="mt-3 text-sm text-ink/60">Loading available times…</p>}
            {days && days.length === 0 && <p className="mt-3 text-sm text-ink/70">There are no {fulfilment} times available in the next few days. Please check back later{fulfilment === 'delivery' && status?.collection_enabled ? ' or choose collection' : ''}.</p>}
            {days && days.length > 0 && (
              <>
                <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
                  {days.map((d) => (
                    <button type="button" key={d.date} onClick={() => { setDate(d.date); setSlotId('') }} className={`shrink-0 rounded-xl border-2 px-4 py-2 text-sm font-medium ${date === d.date ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-emerald-900/10 bg-white'}`}>{formatDate(d.date)}</button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {day?.slots.map((t) => (
                    <button type="button" key={t.id} disabled={!t.available} onClick={() => setSlotId(t.id)}
                      className={`rounded-xl border-2 px-2 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:line-through disabled:opacity-40 ${slotId === t.id ? 'border-emerald-700 bg-emerald-800 text-cream-50' : 'border-emerald-900/10 bg-white'}`}>
                      {t.start}–{t.end}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* 3. Details */}
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">3. Your details</h2>
            <p className="mt-1 text-sm text-ink/60">No account needed. We'll use these to send your confirmation and contact you about your order.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><label htmlFor="name" className="label">Full name</label><input id="name" required value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="input" autoComplete="name" /></div>
              <div><label htmlFor="email" className="label">Email</label><input id="email" type="email" required value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} className="input" autoComplete="email" /></div>
              <div><label htmlFor="phone" className="label">Phone number</label><input id="phone" type="tel" required value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="input" autoComplete="tel" placeholder="07…" /></div>
              <div className="sm:col-span-2"><label htmlFor="notes" className="label">Order notes <span className="text-ink/40">(optional)</span></label><textarea id="notes" rows={2} maxLength={500} value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} className="input" /></div>
            </div>
          </section>

          {/* 4. Payment */}
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">4. Payment</h2>
            <div className="mt-4 space-y-2">
              {status?.card_payments && (
                <label className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-4 ${paymentMethod === 'card' ? 'border-emerald-700 bg-emerald-50' : 'border-emerald-900/10 bg-white'}`}>
                  <input type="radio" name="pm" checked={paymentMethod === 'card'} onChange={() => setPaymentMethod('card')} className="accent-emerald-800" />
                  <CreditCard className="h-5 w-5 text-emerald-800" /><span><span className="font-semibold">Pay by card</span><span className="block text-xs text-ink/60">Secure Stripe checkout. Apple Pay and Google Pay where available.</span></span>
                </label>
              )}
              {status?.pay_on_collection && fulfilment === 'collection' && (
                <label className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 p-4 ${paymentMethod === 'pay_on_collection' ? 'border-emerald-700 bg-emerald-50' : 'border-emerald-900/10 bg-white'}`}>
                  <input type="radio" name="pm" checked={paymentMethod === 'pay_on_collection'} onChange={() => setPaymentMethod('pay_on_collection')} className="accent-emerald-800" />
                  <Store className="h-5 w-5 text-emerald-800" /><span className="font-semibold">Pay when you collect</span>
                </label>
              )}
              {status && !status.card_payments && !(status.pay_on_collection && fulfilment === 'collection') && (
                <p className="text-sm text-chilli">Online payment isn't available right now{status.pay_on_collection ? '. Pay on collection is available for collection orders' : ''}.</p>
              )}
            </div>
            <label className="mt-5 flex items-start gap-3 text-sm">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 accent-emerald-800" />
              <span>I have checked the <Link to="/allergens" target="_blank" className="underline">allergen information</Link> for my order and agree to the <Link to="/terms" target="_blank" className="underline">terms</Link> and <Link to="/refunds" target="_blank" className="underline">refund policy</Link>.</span>
            </label>
            <label className="mt-3 flex items-start gap-3 text-sm text-ink/70">
              <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-0.5 accent-emerald-800" />
              <span>Email me about new dishes and offers (optional).</span>
            </label>
          </section>
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-28 lg:self-start">
          <div className="card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">Order summary</h2>
            <ul className="mt-4 divide-y divide-emerald-900/10 text-sm">
              {lines.map((l) => {
                const m = allergenFor(l.menu_item_id)
                const allergens = m?.allergens_verified ? m.item_allergens.filter((a) => a.presence === 'contains').map((a) => a.allergens?.name).join(', ') : null
                return (
                  <li key={l.key} className="py-3">
                    <div className="flex justify-between gap-3"><span><strong>{l.quantity}×</strong> {l.name}{l.variant_name ? ` (${l.variant_name})` : ''}</span><span>{gbp(lineTotal(l))}</span></div>
                    {l.extras.length > 0 && <p className="text-ink/60">+ {l.extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', ')}</p>}
                    <p className="text-xs text-amber-800">Allergens: {m?.allergens_verified ? (allergens || 'none of the 14 major allergens') : 'being confirmed, please contact us'}</p>
                  </li>
                )
              })}
            </ul>
            <div className="mt-3 flex gap-2">
              <label htmlFor="dc" className="sr-only">Discount code</label>
              <input id="dc" value={discountInput} onChange={(e) => setDiscountInput(e.target.value.toUpperCase())} placeholder="Discount code" className="input py-2" />
              <button type="button" onClick={() => setDiscountCode(discountInput.trim())} className="btn-outline shrink-0 py-2">Apply</button>
            </div>
            {quote?.discount_error && <p className="mt-2 text-sm text-chilli">{quote.discount_error}</p>}
            {discountCode && quote && !quote.discount_error && quote.discount_pence > 0 && <p className="mt-2 text-sm text-emerald-800">Code {discountCode} applied.</p>}

            <dl className="mt-4 space-y-1.5 border-t border-emerald-900/10 pt-4 text-sm">
              {quote ? (
                <>
                  <div className="flex justify-between"><dt>Items</dt><dd>{gbp(quote.items_subtotal_pence)}</dd></div>
                  {quote.extras_total_pence > 0 && <div className="flex justify-between"><dt>Extras</dt><dd>{gbp(quote.extras_total_pence)}</dd></div>}
                  {quote.discount_pence > 0 && <div className="flex justify-between text-emerald-800"><dt>Discount</dt><dd>−{gbp(quote.discount_pence)}</dd></div>}
                  {fulfilment === 'delivery' && <div className="flex justify-between"><dt>Delivery</dt><dd>{quote.delivery_fee_pence ? gbp(quote.delivery_fee_pence) : 'Free'}</dd></div>}
                  <div className="flex justify-between border-t border-emerald-900/10 pt-2 text-lg font-semibold text-emerald-900"><dt>Total</dt><dd>{gbp(quote.total_pence)}</dd></div>
                </>
              ) : (
                <p className="text-ink/60">{quoteError ?? (fulfilment === 'delivery' && !postcodeState?.ok ? 'Check your postcode to see the delivery charge.' : 'Calculating…')}</p>
              )}
            </dl>
            {quoteError && quoteCode === 'ITEM_UNAVAILABLE' && <button type="button" onClick={() => useCart.getState().open()} className="mt-2 text-sm font-semibold text-emerald-800 underline">Edit basket</button>}

            {submitError && <p className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-chilli" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{submitError}</p>}
            <button type="submit" disabled={submitting || !quote || !status?.ordering_open || !slotId} className="btn-primary mt-5 w-full py-4 text-base">
              <Lock className="h-4 w-4" />
              {submitting ? 'Please wait…' : paymentMethod === 'card' ? `Pay securely${quote ? ` · ${gbp(quote.total_pence)}` : ''}` : 'Place order'}
            </button>
            <p className="mt-3 flex items-center justify-center gap-1 text-xs text-ink/50"><MapPin className="h-3 w-3" /> Prices are confirmed on our secure server before payment.</p>
          </div>
          <p className="mt-3 text-center text-xs text-ink/50">{settings?.allergen_notice}</p>
        </aside>
      </form>
    </div>
  )
}
