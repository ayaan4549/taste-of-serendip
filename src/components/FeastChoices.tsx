import { Check, Minus, Plus } from 'lucide-react'
import { gbp } from '@/lib/format'
import { FEAST_KIND_LABEL, type FeastGroup } from '@/lib/types'
import { offered, pickedCount, ruleText, type Selection } from '@/lib/feast'

export function HalalBadge() {
  return <span className="chip bg-emerald-100 text-emerald-900" title="All our feasts are pork-free, and meat and poultry come from halal-verified suppliers.">Halal · no pork</span>
}

/** Customer choice groups for a weekend feast. */
export function FeastChoiceGroups({ groups, sel, onChange, perPerson, allergens }: { groups: FeastGroup[]; sel: Selection; onChange: (s: Selection) => void; perPerson?: boolean; allergens?: Record<string, string> }) {
  function setPick(g: FeastGroup, optionId: string, n: number) {
    const picks = { ...(sel[g.id] ?? {}) }
    if (g.max_choices === 1 && n > 0) {
      onChange({ ...sel, [g.id]: { [optionId]: 1 } }) // single choice behaves like a radio button
      return
    }
    const others = pickedCount(picks) - (picks[optionId] ?? 0)
    const allowed = Math.max(0, Math.min(n, g.allow_repeats ? g.max_choices - others : 1, g.max_choices - others))
    if (allowed > 0) picks[optionId] = allowed
    else delete picks[optionId]
    onChange({ ...sel, [g.id]: picks })
  }

  return (
    <div className="space-y-6">
      {groups.map((g) => {
        const opts = offered(g)
        const n = pickedCount(sel[g.id])
        const done = n >= g.min_choices && n <= g.max_choices
        const full = n >= g.max_choices
        return (
          <fieldset key={g.id}>
            <legend className="mb-1 flex w-full items-center justify-between gap-2">
              <span className="font-semibold text-emerald-900">{g.heading}</span>
              <span className={`chip ${done && n > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-cream-200 text-ink/70'}`}>
                {done && n > 0 && <Check className="mr-1 h-3 w-3" />}{n} of {g.max_choices}
              </span>
            </legend>
            <p className="mb-2 text-xs text-ink/55">{ruleText(g)}{g.help_text ? ` · ${g.help_text}` : ''}</p>
            {!opts.length ? <p className="rounded-xl bg-cream-100 p-3 text-sm text-ink/60">Options for this course are being finalised.</p> : (
              <div className="space-y-2">
                {opts.map((o) => {
                  const k = sel[g.id]?.[o.id] ?? 0
                  const soldOut = !o.is_available
                  const blocked = soldOut || (!k && full && g.max_choices > 1)
                  const tag = <>
                    <span className="text-xs text-ink/55">{FEAST_KIND_LABEL[o.kind]}{['meat', 'poultry'].includes(o.kind) ? ' · Halal' : ''}{soldOut ? ' · Sold out' : ''}</span>
                    {o.premium_pence > 0 && <span className="ml-2 text-xs font-semibold text-emerald-800">+{gbp(o.premium_pence)}{perPerson ? ' pp' : ''}</span>}
                    {o.linked_menu_item_id && allergens?.[o.linked_menu_item_id] !== undefined && <span className="block text-[11px] text-amber-800">Allergens: {allergens[o.linked_menu_item_id] || 'none listed'}</span>}
                  </>
                  if (g.allow_repeats && g.max_choices > 1) {
                    return (
                      <div key={o.id} className={`flex items-center justify-between rounded-xl border p-3 ${k ? 'border-emerald-700 bg-emerald-50' : 'border-emerald-900/15 bg-white'} ${soldOut ? 'opacity-50' : ''}`}>
                        <div><p>{o.name}</p>{o.description && <p className="text-xs text-ink/60">{o.description}</p>}<p>{tag}</p></div>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => setPick(g, o.id, k - 1)} disabled={!k} className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-900/20 disabled:opacity-30" aria-label={`Remove ${o.name}`}><Minus className="h-4 w-4" /></button>
                          <span className="w-5 text-center font-medium">{k}</span>
                          <button type="button" onClick={() => setPick(g, o.id, k + 1)} disabled={soldOut || full} className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-900/20 disabled:opacity-30" aria-label={`Add ${o.name}`}><Plus className="h-4 w-4" /></button>
                        </div>
                      </div>
                    )
                  }
                  const single = g.max_choices === 1
                  return (
                    <label key={o.id} className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${k ? 'border-emerald-700 bg-emerald-50' : 'border-emerald-900/15 bg-white'} ${blocked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
                      <span className="flex items-start gap-3">
                        <input type={single ? 'radio' : 'checkbox'} name={`g-${g.id}`} className="mt-1 accent-emerald-800" checked={k > 0} disabled={blocked}
                          onChange={(e) => setPick(g, o.id, e.target.checked ? 1 : 0)} />
                        <span><span className="block">{o.name}</span>{o.description && <span className="block text-xs text-ink/60">{o.description}</span>}<span className="block">{tag}</span></span>
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
          </fieldset>
        )
      })}
    </div>
  )
}
