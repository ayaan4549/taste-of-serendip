import { useState } from 'react'
import { Plus, Share2, AlertTriangle, Flame, CalendarDays, Check } from 'lucide-react'
import { daysLabel, type MenuItem } from '@/lib/types'
import { fromPrice, setMenuAvailability, useFeastConfigs, useWeekendDates } from '@/lib/data'
import { priceLabel } from '@/lib/format'
import { DishPlaceholder } from './Logo'
import { DishOptionsModal } from './DishOptionsModal'
import { HalalBadge } from './FeastChoices'

export function AllergenList({ item, compact = false }: { item: MenuItem; compact?: boolean }) {
  if (!item.allergens_verified) {
    return (
      <p className={`flex items-start gap-1.5 text-amber-800 ${compact ? 'text-xs' : 'text-sm'}`}>
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Allergen information is being confirmed. Please contact us before ordering if you have an allergy.</span>
      </p>
    )
  }
  const contains = item.item_allergens.filter((a) => a.presence === 'contains').map((a) => a.allergens?.name).filter(Boolean)
  const may = item.item_allergens.filter((a) => a.presence === 'may_contain').map((a) => a.allergens?.name).filter(Boolean)
  return (
    <div className={compact ? 'text-xs' : 'text-sm'}>
      <p className="text-ink/75"><span className="font-semibold text-emerald-900">Allergens:</span> {contains.length ? contains.join(', ') : 'None of the 14 major allergens'}</p>
      {may.length > 0 && <p className="text-ink/60">May contain: {may.join(', ')}</p>}
      {item.allergen_notes && !compact && <p className="mt-1 text-ink/60">{item.allergen_notes}</p>}
    </div>
  )
}

export function DietaryChips({ item }: { item: MenuItem }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {item.dietary_verified && item.dietary_labels.map((l) => (
        <span key={l} className="chip bg-emerald-100 text-emerald-800">{l}</span>
      ))}
      {item.spice_level ? (
        <span className="chip bg-red-50 text-chilli" title={`Spice level ${item.spice_level} of 3`}>
          {Array.from({ length: item.spice_level }).map((_, i) => <Flame key={i} className="h-3 w-3" />)}
        </span>
      ) : null}
    </div>
  )
}

export function DaysBadge({ item }: { item: MenuItem }) {
  const label = daysLabel(item.available_days)
  if (!label) return null
  return <span className="chip gap-1 bg-gold-300/50 text-gold-700"><CalendarDays className="h-3 w-3" />{label}</span>
}

const fmtDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const fmtCutoff = (ts: string) => new Date(ts).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Next available date, order cut-off and remaining places for a weekend set menu. */
export function SetMenuStatus({ item }: { item: MenuItem }) {
  const { data } = useWeekendDates()
  const a = setMenuAvailability(item, data)
  if (!a.isSetMenu) return null
  const sides = data?.sides[item.id] ?? []
  const sidesNode = sides.length ? <p className="mt-2 text-xs text-ink/70"><span className="font-semibold uppercase tracking-wide text-gold-700">Sides:</span> {sides.join(', ')}</p> : null
  if (a.soldOut) return <>{sidesNode}<p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-chilli">{a.reason}</p></>
  const n = a.next!
  return (
    <>{sidesNode}<div className="mt-3 rounded-lg bg-gold-300/25 px-3 py-2 text-xs text-ink/80">
      <p><span className="font-semibold text-emerald-900">Next available:</span> {fmtDay(n.service_date)}</p>
      {n.cutoff_at && <p>Order by {fmtCutoff(n.cutoff_at)}</p>}
      {n.remaining !== null && n.remaining <= 10 && <p className="font-semibold text-chilli">Only {n.remaining} left for that day</p>}
    </div></>
  )
}

export function IncludesList({ item, compact = false, list, label = 'Includes' }: { item: MenuItem; compact?: boolean; list?: string[] | null; label?: string }) {
  const items = list ?? item.includes
  if (!items?.length) return null
  return (
    <div className={compact ? 'mt-3' : ''}>
      <p className="text-xs font-semibold uppercase tracking-wide text-gold-700">{label}</p>
      <ul className={`mt-1.5 grid gap-1 ${compact ? 'text-[13px]' : 'text-sm sm:grid-cols-2'}`}>
        {items.map((x) => <li key={x} className="flex items-start gap-1.5 text-ink/75"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />{x}</li>)}
      </ul>
    </div>
  )
}

export function DishCard({ item, orderingOpen }: { item: MenuItem; orderingOpen: boolean }) {
  const [open, setOpen] = useState(false)
  const { data: weekend } = useWeekendDates()
  const setMenu = setMenuAvailability(item, weekend)
  const { data: feasts } = useFeastConfigs()
  const feast = feasts?.[item.id]
  const perPerson = feast?.pricing_mode === 'per_person'
  const price = perPerson ? feast?.price_per_person_pence ?? null : fromPrice(item)
  const orderable = orderingOpen && item.is_available && price !== null && !setMenu.soldOut
  const hasOptions = item.item_variants.some((v) => v.is_available) || item.item_extras.some((e) => e.is_available) || !!feast?.groups.length

  async function share() {
    const url = `${window.location.origin}/menu#${item.slug}`
    const data = { title: `${item.name} | Taste of Serendip`, text: `${item.name} from Taste of Serendip, Glasgow`, url }
    if (navigator.share) { try { await navigator.share(data) } catch { /* cancelled */ } }
    else { await navigator.clipboard.writeText(url); alert('Link copied') }
  }

  return (
    <article id={item.slug} className="card group flex flex-col overflow-hidden scroll-mt-28">
      <div className="relative aspect-[4/3] overflow-hidden">
        {item.image_url
          ? <img src={item.image_url} alt={item.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
          : <DishPlaceholder name={item.name} className="h-full w-full" />}
        {!item.is_available && <span className="absolute left-3 top-3 chip bg-ink/80 text-white">Currently unavailable</span>}
        <button onClick={share} className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/85 text-emerald-900 opacity-90 hover:opacity-100" aria-label={`Share ${item.name}`}>
          <Share2 className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-display text-xl font-semibold leading-tight text-emerald-900">{item.name}</h3>
          <p className={`shrink-0 text-right font-semibold ${price === null ? 'text-xs italic text-ink/50' : 'text-emerald-800'}`}>
            {price !== null && !perPerson && item.item_variants.length > 1 ? 'from ' : ''}{priceLabel(price)}{price !== null && perPerson ? <span className="block text-xs font-normal text-ink/55">per person</span> : null}
          </p>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-ink/70">{item.description || <span className="italic text-ink/45">Description coming soon.</span>}</p>
        <IncludesList item={item} compact list={feast?.fixed_includes} label={feast?.groups.length ? 'Included with every feast' : 'Includes'} />
        <SetMenuStatus item={item} />
        <div className="mt-3 flex flex-wrap gap-1.5"><DaysBadge item={item} /><DietaryChips item={item} />{feast?.halal_confirmed && <HalalBadge />}</div>
        <div className="mt-3 border-t border-emerald-900/10 pt-3"><AllergenList item={item} compact /></div>
        <div className="mt-auto pt-4">
          <button disabled={!orderable} onClick={() => setOpen(true)} className="btn-primary w-full">
            <Plus className="h-4 w-4" />
            {!orderingOpen ? 'Ordering opens soon' : !item.is_available ? 'Unavailable' : setMenu.soldOut ? 'Not available' : price === null ? 'Coming soon' : feast?.groups.length ? 'Choose your dishes' : hasOptions ? 'Choose options' : 'Add to Basket'}
          </button>
        </div>
      </div>
      {open && <DishOptionsModal item={item} onClose={() => setOpen(false)} />}
    </article>
  )
}
