import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Clock, CreditCard, FlaskConical, Lock, Store, Truck } from 'lucide-react'
import { ApiError } from '@/lib/supabase'
import { loadPublic, officeLunchCall, useOlLoad } from '@/lib/officeLunch/api'
import { basketSignature, buildRequest, checkoutProblems, checkoutTotals, emptyForm, newKey, priceBasket, windowsFor, type CheckoutForm, type WindowOption, type ZoneQuote } from '@/lib/officeLunch/checkout'
import { formatDeadline, londonToday } from '@/lib/officeLunch/logic'
import { formatDate, gbp } from '@/lib/format'
import { useSeo } from '@/components/Seo'
import { useOlBasket } from '@/store/officeLunchBasket'

interface Options { delivery: boolean; collection: boolean; ordering_enabled: boolean; is_admin: boolean; windows: WindowOption[] }
interface Placed { reference: string; total_pence: number; already_submitted: boolean; test: boolean; days: { date: string; order_number: string; total_pence: number; view_url: string | null }[] }

const KEYS = 'tos-ol-checkout-keys'
function keyFor(signature: string): string {
  let map: Record<string, string> = {}
  try { map = JSON.parse(sessionStorage.getItem(KEYS) ?? '{}') } catch { /* ignore */ }
  if (!map[signature]) { map = { [signature]: newKey() }; try { sessionStorage.setItem(KEYS, JSON.stringify(map)) } catch { /* ignore */ } }
  return map[signature]
}

export default function OfficeLunchCheckout() {
  useSeo('Office Lunch checkout')
  const today = londonToday()
  const pub = useOlLoad(() => loadPublic(today), [today])
  const opts = useOlLoad(() => officeLunchCall<Options>({ action: 'options' }), [])
  const basket = useOlBasket()
  const navigate = useNavigate()
  const [f, setF] = useState<CheckoutForm>(() => ({ ...emptyForm(), fulfilment: basket.fulfilment }))
  const [zone, setZone] = useState<ZoneQuote | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [duplicate, setDuplicate] = useState<string | null>(null)
  const [testMode, setTestMode] = useState(false)
  const [showProblems, setShowProblems] = useState(false)
  const set = (p: Partial<CheckoutForm>) => setF((x) => ({ ...x, ...p }))

  const input = useMemo(() => Object.fromEntries(Object.entries(basket.days).map(([d, m]) => [d, Object.fromEntries(Object.entries(m).map(([t, v]) => [t, { quantity: v!.quantity, names: v!.names }]))])), [basket.days])
  const { priced, problems: basketProblems } = useMemo(() => priceBasket(input, pub.data?.menu.days ?? []), [input, pub.data])
  const o = opts.data
  const windows = o?.windows ?? []
  const totals = checkoutTotals(priced, f.fulfilment, zone)
  const problems = o ? checkoutProblems(f, priced, windows, zone, o) : []
  const canOrder = !!o && (o.ordering_enabled || (o.is_admin && testMode))
  useEffect(() => { if (f.fulfilment !== basket.fulfilment) basket.setFulfilment(f.fulfilment) }, [f.fulfilment]) // eslint-disable-line react-hooks/exhaustive-deps

  if (pub.loading || opts.loading) return <div className="container-x py-20 text-center text-ink/50">Loading…</div>
  const unavailable = pub.notInstalled || !pub.data?.settings.available || (opts.error && /isn't available|not available/i.test(opts.error))
  if (unavailable) return <Notice title="Office Lunch is coming soon" text="Online ordering for Office Lunch isn't open yet." />
  if (Object.keys(basket.days).length === 0) return <Notice title="Your Office Lunch basket is empty" text="Choose your meals first." />
  if (opts.error || !o) return <Notice title="Something went wrong" text="We couldn't load Office Lunch checkout. Your basket is still saved." retry />

  async function checkPostcode() {
    setChecking(true); setError(null)
    try { setZone(await officeLunchCall<ZoneQuote>({ action: 'check_postcode', postcode: f.postcode })) } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    setChecking(false)
  }

  async function place(confirmDuplicate = false) {
    setShowProblems(true)
    if (problems.length || !canOrder) return
    setBusy(true); setError(null); setDuplicate(null)
    const form = testMode && !f.email.endsWith('@example.invalid') ? { ...f, email: `test-${Date.now().toString(36)}@example.invalid` } : f
    const key = keyFor(basketSignature(form, priced) + (testMode ? ':test' : ''))
    try {
      const r = await officeLunchCall<Placed>(buildRequest(form, priced, totals.total, key, { test: testMode, confirmDuplicate }))
      try { sessionStorage.setItem('tos-ol-confirmation', JSON.stringify(r)); sessionStorage.removeItem(KEYS) } catch { /* ignore */ }
      basket.clear()
      navigate('/office-lunch/confirmation')
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'POSSIBLE_DUPLICATE') setDuplicate((e as Error).message)
      else if (code === 'PRICE_CHANGED' || code === 'SOLD_OUT' || code === 'MEAL') { setError(`${(e as Error).message} Your basket has been refreshed: please check it and try again.`); await pub.reload() }
      else setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const fulfilmentChoices = [o.delivery && 'delivery', o.collection && 'collection'].filter(Boolean) as ('delivery' | 'collection')[]
  return (
    <div className="container-x max-w-4xl py-8">
      <Link to="/office-lunch" className="inline-flex items-center gap-1 text-sm text-emerald-800 hover:underline"><ArrowLeft className="h-4 w-4" /> Back to Office Lunch</Link>
      <h1 className="section-title mb-2 mt-3">Office Lunch checkout</h1>
      {!o.ordering_enabled && <p className="mb-4 flex items-start gap-2 rounded-xl bg-gold-500/15 p-3 text-sm"><Lock className="mt-0.5 h-4 w-4 shrink-0" />Office Lunch ordering isn't open yet, so orders can't be placed.{o.is_admin ? ' As an administrator you can place a clearly marked test order (only once the database allows test orders).' : ''}</p>}
      {basketProblems.length > 0 && <ul className="mb-4 rounded-xl bg-chilli/10 p-3 text-sm text-chilli">{basketProblems.map((p) => <li key={p}>{p}</li>)}</ul>}

      <section className="card mb-5 p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">1 · Delivery or collection</h2>
        {fulfilmentChoices.length === 0 ? <p className="text-sm text-ink/60">Neither delivery nor collection is available right now.</p> : (
          <div className="flex flex-wrap gap-2">
            {fulfilmentChoices.map((k) => (
              <button key={k} onClick={() => set({ fulfilment: k, windows: {} })} aria-pressed={f.fulfilment === k}
                className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-left ring-1 ${f.fulfilment === k ? 'bg-emerald-800 text-cream-50 ring-emerald-800' : 'bg-white ring-emerald-900/15'}`}>
                {k === 'delivery' ? <Truck className="h-5 w-5" /> : <Store className="h-5 w-5" />}
                <span><span className="block font-semibold">{k === 'delivery' ? 'Delivery to your office' : 'Collection'}</span><span className="text-xs opacity-80">{k === 'delivery' ? 'Pay on delivery · charge per delivery day' : 'Pay on collection · no charge'}</span></span>
              </button>
            ))}
          </div>
        )}
        {f.fulfilment === 'collection' && pub.data?.settings.collection_address && <p className="mt-3 text-sm">Collect from <strong>{pub.data.settings.collection_address}</strong>{pub.data.settings.collection_instructions && <span className="block text-ink/60">{pub.data.settings.collection_instructions}</span>}</p>}
      </section>

      {f.fulfilment === 'delivery' && (
        <section className="card mb-5 grid gap-3 p-5 sm:grid-cols-2">
          <h2 className="font-display text-xl font-semibold text-emerald-900 sm:col-span-2">Delivery address</h2>
          <label className="sm:col-span-2"><span className="label">Business name</span><input className="input" value={f.business} onChange={(e) => set({ business: e.target.value })} maxLength={120} autoComplete="organization" /></label>
          <label className="sm:col-span-2"><span className="label">Address</span><input className="input" value={f.line1} onChange={(e) => set({ line1: e.target.value })} maxLength={200} autoComplete="address-line1" /></label>
          <label><span className="label">Address line 2 (optional)</span><input className="input" value={f.line2} onChange={(e) => set({ line2: e.target.value })} maxLength={200} autoComplete="address-line2" /></label>
          <label><span className="label">Town or city</span><input className="input" value={f.city} onChange={(e) => set({ city: e.target.value })} maxLength={100} autoComplete="address-level2" /></label>
          <label><span className="label">Postcode</span>
            <span className="flex gap-2"><input className="input" value={f.postcode} onChange={(e) => { set({ postcode: e.target.value }); setZone(null) }} maxLength={10} autoComplete="postal-code" /><button onClick={checkPostcode} disabled={checking || f.postcode.trim().length < 5} className="btn-outline whitespace-nowrap">Check</button></span>
          </label>
          <div className="self-end text-sm">
            {zone && (zone.deliverable
              ? <p className="text-emerald-800">We deliver to {zone.postcode}: {gbp(zone.fee_pence ?? 0)} per delivery day{zone.minimum_type === 'meals' ? `, at least ${zone.minimum_amount} meals each day` : zone.minimum_type === 'value' ? `, at least ${gbp(zone.minimum_amount ?? 0)} of food each day` : ''}.</p>
              : <p className="text-chilli">{zone.message}</p>)}
          </div>
          <label className="sm:col-span-2"><span className="label">Delivery instructions (optional)</span><textarea className="input min-h-[60px]" value={f.instructions} onChange={(e) => set({ instructions: e.target.value })} maxLength={500} placeholder="Floor, reception, who to ask for" /></label>
        </section>
      )}

      <section className="mb-5 space-y-3">
        <h2 className="font-display text-xl font-semibold text-emerald-900">2 · Your days</h2>
        {priced.map((d) => {
          const t = totals.perDay.find((x) => x.date === d.date)!
          const choices = f.fulfilment ? windowsFor(d.date, f.fulfilment, windows) : []
          return (
            <div key={d.date} className="card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-display text-lg font-semibold text-emerald-900">{formatDate(d.date)} · {d.title}</p><p className="flex items-center gap-1 text-xs text-ink/60"><Clock className="h-3 w-3" />Order by {formatDeadline(new Date(d.deadline))}</p></div>
                <p className="text-right text-sm">{t.meals} meal{t.meals === 1 ? '' : 's'} · {gbp(t.food)}{t.fee > 0 && <span className="block text-ink/60">+ delivery {gbp(t.fee)}</span>}<strong className="block">{gbp(t.total)}</strong></p>
              </div>
              <ul className="mt-2 space-y-2 text-sm">
                {d.meals.map((m) => (
                  <li key={m.meal_type} className="rounded-xl bg-white p-2 ring-1 ring-emerald-900/10">
                    <p className="flex justify-between"><span><strong>{m.quantity} × {basket.days[d.date]?.[m.meal_type]?.label ?? m.meal_type}</strong> at {gbp(m.unit_price_pence)}</span><span>{gbp(m.quantity * m.unit_price_pence)}</span></p>
                    <div className="mt-1 grid gap-1 sm:grid-cols-2">
                      {Array.from({ length: m.quantity }, (_, i) => <input key={i} className="input py-1 text-sm" placeholder={`Name for meal ${i + 1} (optional)`} maxLength={60} value={m.names[i] ?? ''} onChange={(e) => basket.setName(d.date, m.meal_type, i, e.target.value)} />)}
                    </div>
                  </li>
                ))}
              </ul>
              {f.fulfilment && (
                <label className="mt-2 block text-sm"><span className="label">{f.fulfilment === 'delivery' ? 'Delivery time' : 'Collection time'}</span>
                  {choices.length === 0 ? <span className="text-chilli">No {f.fulfilment} times available on this day.</span> : (
                    <select className="input" value={f.windows[d.date] ?? ''} onChange={(e) => set({ windows: { ...f.windows, [d.date]: e.target.value } })}>
                      <option value="">Choose a time</option>
                      {choices.map((w) => <option key={w.id} value={w.id}>{w.start}–{w.end}</option>)}
                    </select>
                  )}
                </label>
              )}
            </div>
          )
        })}
      </section>

      <section className="card mb-5 grid gap-3 p-5 sm:grid-cols-3">
        <h2 className="font-display text-xl font-semibold text-emerald-900 sm:col-span-3">3 · Your details</h2>
        <label><span className="label">Name</span><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} autoComplete="name" /></label>
        <label><span className="label">Email</span><input className="input" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} maxLength={254} autoComplete="email" /></label>
        <label><span className="label">Phone</span><input className="input" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={30} autoComplete="tel" /></label>
        {f.fulfilment === 'collection' && <label className="sm:col-span-3"><span className="label">Collection notes (optional)</span><input className="input" value={f.collectionNotes} onChange={(e) => set({ collectionNotes: e.target.value })} maxLength={500} /></label>}
      </section>

      <section className="card mb-5 p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">4 · Payment</h2>
        <div className="space-y-2 text-sm">
          {f.fulfilment === 'collection' && <p className="flex items-center gap-2 rounded-xl bg-emerald-800/10 p-3"><Store className="h-4 w-4" /><strong>Pay on Collection</strong> · pay when you collect each day's order.</p>}
          {f.fulfilment === 'delivery' && <p className="flex items-center gap-2 rounded-xl bg-emerald-800/10 p-3"><Truck className="h-4 w-4" /><strong>Pay on Delivery</strong> · pay when each day's order is delivered.</p>}
          {!f.fulfilment && <p className="text-ink/60">Choose delivery or collection first.</p>}
          <p className="flex items-center gap-2 rounded-xl p-3 text-ink/50 ring-1 ring-emerald-900/10"><CreditCard className="h-4 w-4" />Card payment · not available yet</p>
        </div>
      </section>

      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-sm text-ink/60">{totals.meals} meals over {priced.length} day{priced.length === 1 ? '' : 's'}{f.fulfilment === 'delivery' && zone?.deliverable ? `, including ${gbp((zone.fee_pence ?? 0) * priced.length)} delivery` : ''}</p><p className="font-display text-3xl font-semibold text-emerald-900">{gbp(totals.total)}</p><p className="text-xs text-ink/55">Nothing is charged now. Each day is a separate order.</p></div>
          <button onClick={() => place()} disabled={busy || !canOrder} className="btn-primary px-8">{busy ? 'Placing order…' : canOrder ? (testMode ? 'Place TEST order' : 'Place order') : 'Ordering opens soon'}</button>
        </div>
        {o.is_admin && (
          <label className="mt-3 flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-sm ring-1 ring-sky-200">
            <input type="checkbox" checked={testMode} onChange={(e) => setTestMode(e.target.checked)} className="mt-0.5" />
            <span><FlaskConical className="mr-1 inline h-4 w-4 text-sky-700" /><strong>Administrator test order.</strong> Marked TEST, kept out of kitchen and sales figures, never takes payment. Uses a pretend @example.invalid email.</span>
          </label>
        )}
        {showProblems && problems.length > 0 && <ul className="mt-3 list-disc space-y-0.5 pl-5 text-sm text-chilli">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        {error && <p className="mt-3 rounded-xl bg-chilli/10 p-3 text-sm text-chilli" role="alert">{error}</p>}
        {duplicate && (
          <div className="mt-3 rounded-xl bg-gold-500/15 p-3 text-sm" role="alert">
            <p className="font-semibold">{duplicate}</p><p>Did you mean to place another order for the same days?</p>
            <div className="mt-2 flex gap-2"><button onClick={() => place(true)} className="btn-primary py-2">Yes, place another order</button><Link to="/office-lunch" className="btn-ghost py-2">No, go back</Link></div>
          </div>
        )}
      </section>
    </div>
  )
}

function Notice({ title, text, retry }: { title: string; text: string; retry?: boolean }) {
  return <div className="container-x py-20 text-center"><h1 className="section-title mb-3">{title}</h1><p className="text-ink/70">{text}</p><div className="mt-6 flex justify-center gap-2">{retry && <button onClick={() => window.location.reload()} className="btn-primary">Try again</button>}<Link to="/office-lunch" className={retry ? 'btn-outline' : 'btn-primary'}>Back to Office Lunch</Link></div></div>
}

export function OfficeLunchConfirmation() {
  useSeo('Office Lunch order placed')
  let r: Placed | null = null
  try { r = JSON.parse(sessionStorage.getItem('tos-ol-confirmation') ?? 'null') } catch { /* ignore */ }
  if (!r) return <Notice title="No recent Office Lunch order" text="If you've just ordered, check your order links or contact us." />
  return (
    <div className="container-x max-w-2xl py-12">
      {r.test && <p className="mb-4 rounded-xl border-2 border-dashed border-sky-400 bg-sky-50 p-3 text-center font-bold text-sky-700">TEST ORDER: not a real order</p>}
      <p className="eyebrow">Office Lunch</p>
      <h1 className="section-title mb-2">{r.already_submitted ? 'Your order was already placed' : 'Thank you, your order is placed'}</h1>
      <p className="mb-6 text-ink/70">Reference <strong>{r.reference}</strong> · total {gbp(r.total_pence)}. Nothing has been charged: you pay on collection or on delivery. Each day is its own order; keep these links to view or cancel a day before its ordering deadline.</p>
      <ul className="space-y-2">
        {r.days.map((d) => <li key={d.order_number} className="card flex items-center justify-between p-4"><span><strong>{formatDate(d.date)}</strong> · {d.order_number} · {gbp(d.total_pence)}</span>{d.view_url && <a href={d.view_url} className="btn-outline shrink-0 whitespace-nowrap py-2">View order</a>}</li>)}
      </ul>
      <Link to="/office-lunch" className="btn-ghost mt-6">Back to Office Lunch</Link>
    </div>
  )
}
