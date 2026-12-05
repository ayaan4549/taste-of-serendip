import { supabase } from '@/lib/supabase'
import { analysePrice, costForSale, suggestPrices, type PriceAnalysis } from '@/lib/costing'
import type { Costing, PriceLinkRow } from './data'

export interface CostLineIn { description: string; quantity: number; unit_price_pence: number; menu_item_id?: string | null; variant_id?: string | null; bulk_option_id?: string | null; manual_cost_each_pence?: number | null }
export interface CostLineOut extends CostLineIn { link: PriceLinkRow | null; source: 'recipe' | 'manual' | 'none'; cost: number | null; food: number | null; suggestedEach: number | null; minimumEach: number | null; analysis: PriceAnalysis | null }

export function findLink(c: Costing, l: Pick<CostLineIn, 'menu_item_id' | 'variant_id' | 'bulk_option_id'>): PriceLinkRow | null {
  return (l.bulk_option_id && c.links.find((x) => x.target_type === 'bulk_option' && x.target_id === l.bulk_option_id))
    || (l.variant_id && c.links.find((x) => x.target_type === 'variant' && x.target_id === l.variant_id))
    || (l.menu_item_id && c.links.find((x) => x.target_type === 'menu_item' && x.target_id === l.menu_item_id))
    || null
}

/** Cost every line with the same engine as the costing screens. */
export function costLines(c: Costing, lines: CostLineIn[]) {
  const out: CostLineOut[] = lines.map((l) => {
    const link = findLink(c, l)
    const qty = Math.max(0, l.quantity || 0)
    const price = l.unit_price_pence * qty
    let cost: number | null = null, food: number | null = null, source: CostLineOut['source'] = 'none', suggestedEach: number | null = null, minimumEach: number | null = null
    if (link && qty > 0) {
      try {
        const cs = costForSale(link, qty, c.data, c.settings)
        cost = cs.cost; food = cs.food; source = 'recipe'
        const sg = suggestPrices(cs.cost / qty, cs.food / qty, c.settings, link.pricing_method === 'food_cost' ? { foodCostPct: link.target_pct ?? undefined } : { marginPct: link.target_pct ?? undefined })
        suggestedEach = (link.pricing_method === 'food_cost' ? sg.byFoodCost?.rounded : sg.byMargin?.rounded) ?? null
        minimumEach = Number.isFinite(sg.minimum) ? sg.minimum : null
      } catch { cost = null }
    }
    if (cost === null && l.manual_cost_each_pence != null && qty > 0) { cost = l.manual_cost_each_pence * qty; food = null; source = 'manual'; const sg = suggestPrices(l.manual_cost_each_pence, l.manual_cost_each_pence, c.settings); suggestedEach = sg.byMargin?.rounded ?? null; minimumEach = Number.isFinite(sg.minimum) ? sg.minimum : null }
    const analysis = cost !== null ? analysePrice(price, cost, food ?? 0, c.settings) : null
    return { ...l, link, source, cost, food, suggestedEach, minimumEach, analysis }
  })
  const priced = out.filter((l) => l.cost !== null)
  const totalPrice = out.reduce((a, l) => a + l.unit_price_pence * l.quantity, 0)
  const costedPrice = priced.reduce((a, l) => a + l.unit_price_pence * l.quantity, 0)
  const totalCost = priced.reduce((a, l) => a + (l.cost ?? 0), 0)
  const totals = priced.length ? analysePrice(costedPrice, totalCost, 0, c.settings) : null
  return { lines: out, totalPrice, totalCost, uncosted: out.length - priced.length, totals }
}

/** Freeze an order's costs and expected profit. Never edited afterwards. */
/** Totals cover the food lines only; delivery charges and discounts are not included. */
export async function snapshotOrderCosts(c: Costing, orderId: string, event: 'accepted' | 'quote_sent' | 'quote_saved', lines: CostLineIn[]) {
  const r = costLines(c, lines)
  const totalPrice = r.totalPrice
  const profit = r.uncosted === 0 ? Math.round(totalPrice / (c.settings.vat_registered && c.settings.prices_include_vat ? 1 + c.settings.vat_rate_pct / 100 : 1) - r.totalCost) : null
  const net = totalPrice / (c.settings.vat_registered && c.settings.prices_include_vat ? 1 + c.settings.vat_rate_pct / 100 : 1)
  return supabase.from('order_cost_snapshots').insert({
    order_id: orderId, event,
    lines: r.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price_pence: l.unit_price_pence, menu_item_id: l.menu_item_id ?? null, bulk_option_id: l.bulk_option_id ?? null, link_id: l.link?.id ?? null, recipe_id: l.link?.recipe_id ?? null, source: l.source, manual_cost_each_pence: l.manual_cost_each_pence ?? null, cost_pence: l.cost === null ? null : Math.round(l.cost * 100) / 100, margin_pct: l.analysis?.marginPct ?? null })),
    total_price_pence: totalPrice,
    total_cost_pence: r.uncosted === 0 ? Math.round(r.totalCost) : null,
    profit_pence: profit,
    margin_pct: profit !== null && net > 0 ? Math.round((profit / net) * 10000) / 100 : null,
    uncosted_lines: r.uncosted,
    settings: c.settings,
  })
}
