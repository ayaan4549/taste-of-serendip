// Weekend feast choice rules. The server (order-request) applies the same rules
// and re-prices everything; this copy only drives the customer screen.
import type { FeastConfig, FeastGroup, FeastOption, MenuItem, Variant } from './types'

/** option id -> how many times it was picked */
export type Picks = Record<string, number>
/** group id -> picks */
export type Selection = Record<string, Picks>

export const PORK_WORDS = /\b(pork|pig|bacon|ham|hams|lard|gammon|prosciutto|pancetta|chorizo|salami|pepperoni|porchetta|crackling)\b/i

/** Groups that apply to the chosen size, in screen order. */
export function groupsFor(cfg: FeastConfig | undefined, variantId: string | null): FeastGroup[] {
  if (!cfg) return []
  return cfg.groups
    .filter((g) => g.is_active && (!g.variant_ids || !g.variant_ids.length || (variantId !== null && g.variant_ids.includes(variantId))))
    .sort((a, b) => a.sort_order - b.sort_order)
}

/** Options shown to customers: switched on by the admin, and meat/poultry only when halal supply is confirmed. */
export function offered(g: FeastGroup): FeastOption[] {
  return g.feast_choice_options
    .filter((o) => o.is_available && !(['meat', 'poultry'].includes(o.kind) && !o.halal_verified))
    .sort((a, b) => a.sort_order - b.sort_order)
}

/** Extras that duplicate a choice in this feast's active groups (e.g. a free "Beef Curry" extra
 *  when "Choose 1 Curry" offers Beef curry). Hidden while choices are active, so a customer
 *  can't end up with a second curry. Matching is by name, ignoring case and spacing. */
export const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
export function duplicateExtraNames(cfg: FeastConfig | undefined): Set<string> {
  const out = new Set<string>()
  for (const g of cfg?.groups ?? []) if (g.is_active) for (const o of g.feast_choice_options) out.add(norm(o.name))
  return out
}

export const pickedCount = (p: Picks | undefined) => Object.values(p ?? {}).reduce((a, n) => a + n, 0)

export function ruleText(g: FeastGroup): string {
  if (g.min_choices === g.max_choices) return `Choose ${g.max_choices}`
  if (g.min_choices === 0) return `Choose up to ${g.max_choices} (optional)`
  return `Choose ${g.min_choices} to ${g.max_choices}`
}

/** Plain-English list of what is still missing; empty when the selection is complete. */
export function missing(groups: FeastGroup[], sel: Selection): string[] {
  const out: string[] = []
  for (const g of groups) {
    const n = pickedCount(sel[g.id])
    if (n < g.min_choices) out.push(`${g.min_choices - n} more for "${g.heading}"`)
    if (n > g.max_choices) out.push(`${n - g.max_choices} too many for "${g.heading}"`)
  }
  return out
}

/** Premium charges per feast (or per person, in per-person mode). */
export function premiumTotal(groups: FeastGroup[], sel: Selection): number {
  let t = 0
  for (const g of groups) for (const o of g.feast_choice_options) t += (sel[g.id]?.[o.id] ?? 0) * o.premium_pence
  return t
}

/** Price of one unit (one feast, or one person). null = not yet priced by the kitchen. */
export function feastUnitPrice(item: MenuItem, cfg: FeastConfig | undefined, variant: Variant | null): number | null {
  if (cfg?.pricing_mode === 'per_person') return cfg.price_per_person_pence ?? null
  return variant ? variant.price_pence ?? item.base_price_pence : item.base_price_pence
}

export function quantityLimits(cfg: FeastConfig | undefined): { min: number; max: number } {
  if (cfg?.pricing_mode === 'per_person') {
    const min = cfg.min_people ?? 1
    return { min, max: Math.max(min, cfg.max_people ?? 50) }
  }
  return { min: 1, max: Math.min(50, cfg?.max_per_order ?? 50) }
}

/** The cart/server form of a selection. */
export function toChoices(groups: FeastGroup[], sel: Selection) {
  const out: { group_id: string; option_id: string; group_heading: string; option_name: string; premium_pence: number; quantity: number }[] = []
  for (const g of groups) for (const o of g.feast_choice_options) {
    const n = sel[g.id]?.[o.id] ?? 0
    if (n > 0) out.push({ group_id: g.id, option_id: o.id, group_heading: g.heading, option_name: o.name, premium_pence: o.premium_pence, quantity: n })
  }
  return out
}
