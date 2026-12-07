import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Briefcase, Clock, Minus, Plus, ShoppingBag, Truck, Store, Info } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { loadPublic, useOlLoad } from '@/lib/officeLunch/api'
import { formatDeadline, londonToday, mondayOf } from '@/lib/officeLunch/logic'
import { DISH_ROLES, type PublicDay, type PublicMeal } from '@/lib/officeLunch/types'
import { formatDate, gbp } from '@/lib/format'
import { useSeo } from '@/components/Seo'
import { useOlBasket } from '@/store/officeLunchBasket'

const STATUS_TEXT: Record<PublicDay['status'], string> = {
  open: '', closed: 'Closed', unavailable: 'No menu this day', ordering_closed: 'Ordering closed', too_far_ahead: 'Opens for ordering later',
}

/** Office Lunch. Not linked from the site's navigation until launch; shows "coming soon" while ordering is off. */
export default function OfficeLunchPage() {
  useSeo('Office Lunch', 'Weekday office lunches from Taste of Serendip, Glasgow.')
  useEffect(() => {
    let robots = document.querySelector('meta[name="robots"]')
    const had = robots?.getAttribute('content') ?? null
    if (!robots) { robots = document.createElement('meta'); robots.setAttribute('name', 'robots'); document.head.appendChild(robots) }
    robots.setAttribute('content', 'noindex, nofollow')
    return () => { if (had === null) robots?.remove(); else robots?.setAttribute('content', had) }
  }, [])
  const today = londonToday()
  const { data, notInstalled, error, loading } = useOlLoad(() => loadPublic(today), [today])

  if (loading) return <div className="container-x py-20 text-center text-ink/50">Loading…</div>
  if (notInstalled || !data?.settings?.available) return <ComingSoon />
  if (error) return <div className="container-x py-20 text-center text-chilli">{error}</div>
  return <OfficeLunchMenu days={data.menu.days} preview={!!data.menu.preview} settings={data.settings} />
}

function ComingSoon() {
  return (
    <section className="container-x py-16 sm:py-24">
      <div className="mx-auto max-w-xl text-center">
        <Briefcase className="mx-auto mb-4 h-10 w-10 text-gold-600" />
        <p className="eyebrow">Office Lunch</p>
        <h1 className="section-title mb-4">Coming soon</h1>
        <p className="text-ink/70">Weekday Sri Lankan lunches for offices are on their way. Please check back soon.</p>
        <Link to="/menu" className="btn-primary mt-8">See our menu</Link>
      </div>
    </section>
  )
}

function OfficeLunchMenu({ days, preview, settings }: { days: PublicDay[]; preview: boolean; settings: { ordering_enabled: boolean; deadline_time: string; delivery: boolean; collection: boolean; collection_address: string | null; collection_instructions: string | null } }) {
  const weeks = useMemo(() => {
    const m = new Map<string, PublicDay[]>()
    for (const d of days) { const k = mondayOf(d.date); m.set(k, [...(m.get(k) ?? []), d]) }
    return [...m.entries()]
  }, [days])
  const [week, setWeek] = useState(0)
  const basket = useOlBasket()
  const openDates = useMemo(() => days.filter((d) => d.status === 'open').map((d) => d.date), [days])
  useEffect(() => { basket.keepOnly(openDates) }, [openDates.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const [admin, setAdmin] = useState(false)
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setAdmin(!!data.session)) }, [])

  const basketDays = Object.entries(basket.days).sort(([a], [b]) => a.localeCompare(b))
  const meals = basketDays.reduce((a, [, d]) => a + Object.values(d).reduce((x, m) => x + (m?.quantity ?? 0), 0), 0)
  const food = basketDays.reduce((a, [, d]) => a + Object.values(d).reduce((x, m) => x + (m ? m.quantity * m.unit_price_pence : 0), 0), 0)
  const prices = days.flatMap((d) => d.menu?.meals.map((m) => m.price_pence) ?? [])
  const from = prices.length ? Math.min(...prices) : null

  return (
    <div className="pb-32">
      {preview && <div className="bg-gold-500 px-4 py-2 text-center text-sm font-semibold text-emerald-950">Preview for administrators: Office Lunch is not open to customers and ordering is switched off.</div>}
      <section className="pattern-bg py-12 text-cream-50">
        <div className="container-x">
          <p className="eyebrow text-gold-400">Office Lunch</p>
          <h1 className="mb-3 font-display text-4xl font-semibold sm:text-5xl">Weekday lunches for your office</h1>
          <p className="max-w-2xl text-cream-100/85">{from !== null && <>From {gbp(from)} a meal. </>}Order for several days at once, with a name on each meal. Order by {settings.deadline_time} the working day before (Friday for Monday).</p>
        </div>
      </section>

      <div className="container-x mt-6">
        <div className="mb-4 flex gap-2 overflow-x-auto" role="tablist">
          {weeks.map(([mon, ds], i) => (
            <button key={mon} role="tab" aria-selected={week === i} onClick={() => setWeek(i)} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold ${week === i ? 'bg-emerald-800 text-cream-50' : 'bg-cream-50 text-emerald-900 ring-1 ring-emerald-900/10'}`}>
              {i === 0 ? 'This week' : i === 1 ? 'Next week' : `w/c ${formatDate(mon)}`}{ds[0]?.rotation_week ? ` · Week ${ds[0].rotation_week}` : ''}
            </button>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {(weeks[week]?.[1] ?? []).map((d) => <DayCard key={d.date} day={d} />)}
        </div>
        {weeks.length === 0 && <p className="py-12 text-center text-ink/60">No Office Lunch days to show yet.</p>}
      </div>

      <aside className="fixed inset-x-0 bottom-0 z-30 border-t border-emerald-900/10 bg-cream-50/95 backdrop-blur">
        <div className="container-x flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="flex items-center gap-3">
            <ShoppingBag className="h-5 w-5 text-emerald-800" />
            <div className="text-sm">
              <p className="font-semibold">{meals === 0 ? 'Your Office Lunch basket is empty' : `${meals} meal${meals === 1 ? '' : 's'} over ${basketDays.length} day${basketDays.length === 1 ? '' : 's'} · ${gbp(food)}`}</p>
              {meals > 0 && <p className="text-ink/60">{basketDays.map(([d]) => formatDate(d)).join(', ')}{settings.delivery ? ' · delivery charge per day added at checkout' : ''}</p>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {settings.delivery && <button onClick={() => basket.setFulfilment('delivery')} className={`chip px-3 py-1.5 text-sm ${basket.fulfilment === 'delivery' ? 'bg-emerald-800 text-cream-50' : 'bg-white ring-1 ring-emerald-900/15'}`}><Truck className="mr-1 h-4 w-4" />Delivery · pay on delivery</button>}
            {settings.collection && <button onClick={() => basket.setFulfilment('collection')} className={`chip px-3 py-1.5 text-sm ${basket.fulfilment === 'collection' ? 'bg-emerald-800 text-cream-50' : 'bg-white ring-1 ring-emerald-900/15'}`}><Store className="mr-1 h-4 w-4" />Collection · pay on collection</button>}
            {meals > 0 && <button onClick={basket.clear} className="btn-ghost text-sm">Empty basket</button>}
            {meals > 0 ? <Link to="/office-lunch/checkout" className="btn-primary">{settings.ordering_enabled ? 'Checkout' : 'Review basket'}</Link> : <button disabled className="btn-primary">Checkout</button>}
          </div>
          {basket.fulfilment === 'collection' && settings.collection_address && <p className="w-full text-xs text-ink/60">Collect from {settings.collection_address}{settings.collection_instructions ? ` · ${settings.collection_instructions}` : ''}</p>}
          {admin && preview && <p className="w-full text-xs text-ink/50"><Info className="mr-1 inline h-3 w-3" />Ordering is switched off; checkout shows the order but can't place it. <Link to="/admin/office-lunch" className="underline">Office Lunch admin</Link></p>}
        </div>
      </aside>
    </div>
  )
}

const imageUrl = (path: string | null | undefined) => (path ? supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl : null)

/** One day's card. `preview` (admin "Preview as customer") shows exactly the same card with ordering controls inert. */
export function DayCard({ day, preview = false }: { day: PublicDay; preview?: boolean }) {
  const basket = useOlBasket()
  const open = day.status === 'open'
  const photo = imageUrl(day.menu?.photo_path)
  const sides = day.menu ? DISH_ROLES.map((r) => day.menu!.dishes.find((d) => d.role === r)).filter(Boolean) : []
  const available = sides.filter((d) => !d!.unavailable)
  const missing = sides.filter((d) => d!.unavailable)
  const allergens = day.menu ? [...new Set([...day.menu.meals.flatMap((m) => m.allergens), ...available.flatMap((d) => d!.allergens)])] : []
  return (
    <article className={`card flex flex-col overflow-hidden ${open ? '' : 'opacity-75'} ${day.menu ? '' : 'self-start'}`}>
      {photo && <img src={photo} alt="" className="aspect-[16/9] w-full object-cover" loading="lazy" />}
      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div><p className="text-sm font-semibold text-gold-600">{formatDate(day.date)}</p><h2 className="font-display text-xl font-semibold text-emerald-900">{day.menu?.title ?? STATUS_TEXT[day.status]}</h2></div>
          {(open || day.menu) && <span className={`chip shrink-0 ${open ? 'bg-emerald-800/10 text-emerald-900' : 'bg-ink/10 text-ink/70'}`}>{open ? <><Clock className="mr-1 h-3 w-3" />Order by {formatDeadline(new Date(day.deadline))}</> : STATUS_TEXT[day.status]}</span>}
        </div>
        {day.menu?.description && <p className="text-sm text-ink/70">{day.menu.description}</p>}
        {day.menu && (
          <ul className="space-y-3">
            {day.menu.meals.map((m) => <MealRow key={m.meal_type} date={day.date} meal={m} canOrder={open && !preview} preview={preview && open} qty={preview ? 0 : basket.days[day.date]?.[m.meal_type]?.quantity ?? 0} names={preview ? [] : basket.days[day.date]?.[m.meal_type]?.names ?? []} />)}
          </ul>
        )}
        {available.length > 0 && <p className="text-sm text-ink/70">Every meal comes with {available.map((s) => s!.name).join(', ')}.</p>}
        {missing.length > 0 && <p className="rounded-lg bg-gold-500/15 px-2 py-1 text-xs">{missing.map((s) => `${s!.name} isn't available this day${s!.note ? ` (${s!.note})` : ''}.`).join(' ')}</p>}
        {day.menu && <p className="mt-auto text-xs text-ink/55">Allergens: {allergens.length ? allergens.join(', ') : 'none listed'}. Please tell us about any allergy before ordering.</p>}
      </div>
    </article>
  )
}

function MealRow({ date, meal, canOrder, preview = false, qty, names }: { date: string; meal: PublicMeal; canOrder: boolean; preview?: boolean; qty: number; names: string[] }) {
  const { setQuantity, setName } = useOlBasket()
  const can = canOrder && !meal.sold_out
  const set = (q: number) => setQuantity(date, meal.meal_type, meal.name, meal.price_pence, q)
  return (
    <li className="rounded-xl bg-white p-3 ring-1 ring-emerald-900/10">
      <div className="flex items-start justify-between gap-3">
        {meal.photo_path && <img src={imageUrl(meal.photo_path)!} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" loading="lazy" />}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{meal.name} <span className="font-normal text-ink/70">· {meal.main_dish}</span></p>
          {meal.description && <p className="text-xs text-ink/60">{meal.description}</p>}
          {meal.halal_note && <p className="text-xs text-emerald-800">{meal.halal_note}</p>}
          {meal.allergens.length > 0 && <p className="text-xs text-ink/55">Contains: {meal.allergens.join(', ')}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-semibold">{gbp(meal.price_pence)}</p>
          {meal.sold_out ? <p className="text-xs font-semibold text-chilli">Sold out</p> : preview ? (
            <div className="mt-1 flex items-center gap-1 opacity-60" aria-hidden><span className="rounded-full p-1.5 ring-1 ring-emerald-900/20"><Minus className="h-3.5 w-3.5" /></span><span className="w-10 rounded-lg border border-emerald-900/15 py-1 text-center text-sm">0</span><span className="rounded-full p-1.5 ring-1 ring-emerald-900/20"><Plus className="h-3.5 w-3.5" /></span></div>
          ) : can && (
            <div className="mt-1 flex items-center gap-1">
              <button onClick={() => set(qty - 1)} disabled={qty === 0} className="rounded-full p-1.5 ring-1 ring-emerald-900/20 disabled:opacity-30" aria-label={`Fewer ${meal.name}`}><Minus className="h-3.5 w-3.5" /></button>
              <input className="w-10 rounded-lg border border-emerald-900/15 py-1 text-center text-sm" inputMode="numeric" value={qty} onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')) || 0)} aria-label={`${meal.name} quantity`} />
              <button onClick={() => set(qty + 1)} className="rounded-full p-1.5 ring-1 ring-emerald-900/20" aria-label={`More ${meal.name}`}><Plus className="h-3.5 w-3.5" /></button>
            </div>
          )}
        </div>
      </div>
      {qty > 0 && (
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {Array.from({ length: qty }, (_, i) => (
            <input key={i} className="input py-1.5 text-sm" placeholder={`Name for meal ${i + 1} (optional)`} value={names[i] ?? ''} maxLength={60} onChange={(e) => setName(date, meal.meal_type, i, e.target.value)} aria-label={`${meal.name} meal ${i + 1} name`} />
          ))}
        </div>
      )}
    </li>
  )
}
