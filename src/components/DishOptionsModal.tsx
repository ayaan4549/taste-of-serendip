import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus, X } from 'lucide-react'
import type { MenuItem } from '@/lib/types'
import { gbp } from '@/lib/format'
import { useCart } from '@/store/cart'
import { useFeastConfigs, useMenu } from '@/lib/data'
import { duplicateExtraNames, feastUnitPrice, groupsFor, missing, norm, premiumTotal, quantityLimits, toChoices, type Selection } from '@/lib/feast'
import { AllergenList, DaysBadge, DietaryChips, IncludesList } from './DishCard'
import { FeastChoiceGroups, HalalBadge } from './FeastChoices'

export function DishOptionsModal({ item, onClose }: { item: MenuItem; onClose: () => void }) {
  const add = useCart((s) => s.add)
  const { data: feasts } = useFeastConfigs()
  const cfg = feasts?.[item.id]
  const { data: menu } = useMenu()
  const allergens = useMemo(() => Object.fromEntries((menu?.items ?? []).filter((m) => m.allergens_verified).map((m) => [m.id,
    m.item_allergens.map((a) => (a.presence === 'may_contain' ? `may contain ${a.allergens?.name ?? ''}` : a.allergens?.name ?? '')).filter(Boolean).join(', ')])), [menu])
  const perPerson = cfg?.pricing_mode === 'per_person'
  const variants = item.item_variants.filter((v) => v.is_available && (perPerson || (v.price_pence ?? item.base_price_pence) !== null))
  const dupes = duplicateExtraNames(cfg)
  const extras = item.item_extras.filter((e) => e.is_available && e.price_pence !== null && !dupes.has(norm(e.name)))
  const [variantId, setVariantId] = useState<string | null>(variants.find((v) => v.is_default)?.id ?? variants[0]?.id ?? null)
  const [extraQty, setExtraQty] = useState<Record<string, number>>({})
  const limits = quantityLimits(cfg)
  const [qty, setQty] = useState(limits.min)
  const [notes, setNotes] = useState('')
  const [sel, setSel] = useState<Selection>({})
  useEffect(() => { setQty((q) => Math.max(limits.min, Math.min(limits.max, q))) }, [limits.min, limits.max])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose])

  const variant = variants.find((v) => v.id === variantId) ?? null
  const unitOrNull = feastUnitPrice(item, cfg, variant)
  const unit = unitOrNull ?? 0
  const groups = useMemo(() => groupsFor(cfg, variant?.id ?? null), [cfg, variant?.id])
  const todo = missing(groups, sel)
  const premiums = premiumTotal(groups, sel)
  const extrasPerUnit = useMemo(() => extras.reduce((a, e) => a + (extraQty[e.id] ?? 0) * (e.price_pence ?? 0), 0), [extras, extraQty])
  const total = (unit + premiums + extrasPerUnit) * qty
  const canAdd = unitOrNull !== null && !(variants.length > 0 && !variant) && todo.length === 0

  function setExtra(id: string, n: number, max: number) {
    setExtraQty((s) => ({ ...s, [id]: Math.max(0, Math.min(max, n)) }))
  }

  function addToBasket() {
    add({
      menu_item_id: item.id,
      name: item.name,
      image_url: item.image_url,
      variant_id: variant?.id ?? null,
      variant_name: variant?.name ?? null,
      unit_price_pence: unit,
      choices: toChoices(groups, sel),
      quantity_unit: perPerson ? 'people' : null,
      extras: extras.filter((e) => (extraQty[e.id] ?? 0) > 0).map((e) => ({ extra_id: e.id, name: e.name, unit_price_pence: e.price_pence ?? 0, quantity: extraQty[e.id] })),
      quantity: qty,
      special_instructions: notes.trim(),
    })
    onClose()
  }

  const extraGroups: { title: string; list: typeof extras }[] = [
    { title: 'Accompaniments', list: extras.filter((e) => e.kind === 'accompaniment') },
    { title: 'Extras', list: extras.filter((e) => e.kind === 'extra') },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="dish-title">
      <div className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-cream-50 sm:rounded-3xl animate-fade-up" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b border-emerald-900/10 p-5">
          <div>
            <h2 id="dish-title" className="font-display text-2xl font-semibold text-emerald-900">{item.name}</h2>
            {item.description && <p className="mt-1 text-sm text-ink/70">{item.description}</p>}
            <div className="mt-2 flex flex-wrap gap-1.5"><DaysBadge item={item} /><DietaryChips item={item} />{cfg?.halal_confirmed && <HalalBadge />}</div>
          </div>
          <button onClick={onClose} className="rounded-full p-2 hover:bg-emerald-800/5" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {groups.length > 0
            ? (cfg?.fixed_includes ? <IncludesList item={item} list={cfg.fixed_includes} label="Included with every feast" /> : null)
            : <IncludesList item={item} list={cfg?.fixed_includes} />}
          {variants.length > 0 && (
            <fieldset>
              <legend className="mb-2 font-semibold text-emerald-900">{cfg ? 'Choose a size' : 'Choose an option'}</legend>
              <div className="space-y-2">
                {variants.map((v) => (
                  <label key={v.id} className={`flex cursor-pointer items-center justify-between rounded-xl border p-3 ${variantId === v.id ? 'border-emerald-700 bg-emerald-50' : 'border-emerald-900/15 bg-white'}`}>
                    <span className="flex items-center gap-3">
                      <input type="radio" name="variant" checked={variantId === v.id} onChange={() => setVariantId(v.id)} className="accent-emerald-800" />
                      <span>{v.name}{v.serves ? <span className="block text-xs text-ink/55">Serves {v.serves}</span> : null}</span>
                    </span>
                    {!perPerson && <span className="font-medium">{gbp(v.price_pence ?? item.base_price_pence ?? 0)}</span>}
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {perPerson && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{unitOrNull === null ? 'Price to be confirmed' : <><strong>{gbp(unit)}</strong> per person</>}{cfg?.min_people ? ` · minimum ${cfg.min_people} people` : ''}{cfg?.max_people ? ` · up to ${cfg.max_people}` : ''}</p>}

          {groups.length > 0 && <FeastChoiceGroups groups={groups} sel={sel} onChange={setSel} perPerson={perPerson} allergens={allergens} />}

          {extraGroups.filter((g) => g.list.length).map((g) => (
            <fieldset key={g.title}>
              <legend className="mb-2 font-semibold text-emerald-900">{g.title} <span className="text-sm font-normal text-ink/50">(optional)</span></legend>
              <div className="space-y-2">
                {g.list.map((e) => {
                  const n = extraQty[e.id] ?? 0
                  return (
                    <div key={e.id} className="flex items-center justify-between rounded-xl border border-emerald-900/15 bg-white p-3">
                      <div>
                        <p>{e.name}</p>
                        <p className="text-sm text-ink/60">{e.price_pence ? `+${gbp(e.price_pence)}` : 'Free'}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => setExtra(e.id, n - 1, e.max_quantity)} disabled={n === 0} className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-900/20 disabled:opacity-30" aria-label={`Remove ${e.name}`}><Minus className="h-4 w-4" /></button>
                        <span className="w-5 text-center font-medium">{n}</span>
                        <button type="button" onClick={() => setExtra(e.id, n + 1, e.max_quantity)} disabled={n >= e.max_quantity} className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-900/20 disabled:opacity-30" aria-label={`Add ${e.name}`}><Plus className="h-4 w-4" /></button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </fieldset>
          ))}

          <div>
            <label htmlFor="notes" className="mb-2 block font-semibold text-emerald-900">Special instructions <span className="text-sm font-normal text-ink/50">(optional)</span></label>
            <textarea id="notes" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="E.g. less spicy, no onions" />
            <p className="mt-1 text-xs text-ink/50">For allergies, please contact us before ordering. Instructions are not a guarantee against allergens.</p>
          </div>

          <div className="rounded-xl bg-cream-200/60 p-3"><AllergenList item={item} /></div>
        </div>

        {todo.length > 0 && <p className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900" role="status">Please choose {todo.join(', ')}.</p>}
        {unitOrNull === null && <p className="border-t border-emerald-900/10 bg-cream-100 px-4 py-2 text-sm text-ink/70">This feast's price hasn't been confirmed yet, so it can't be ordered.</p>}
        <div className="flex items-center gap-3 border-t border-emerald-900/10 p-4">
          <div className="flex items-center gap-2">
            {perPerson && <span className="text-xs text-ink/60">People</span>}
            <button onClick={() => setQty(Math.max(limits.min, qty - 1))} disabled={qty <= limits.min} className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-900/20" aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
            <span className="w-6 text-center text-lg font-semibold" aria-live="polite">{qty}</span>
            <button onClick={() => setQty(Math.min(limits.max, qty + 1))} disabled={qty >= limits.max} className="flex h-11 w-11 items-center justify-center rounded-full border border-emerald-900/20" aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
          </div>
          <button onClick={addToBasket} disabled={!canAdd} className="btn-primary flex-1">Add · {gbp(total)}</button>
        </div>
      </div>
    </div>
  )
}
