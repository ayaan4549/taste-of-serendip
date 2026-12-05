import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { costRecipe, pounds, pct, type Breakdown, type CostingData, type Ingredient, type PriceLink, type PriceRow, type Recipe, type RecipeLine, type Settings } from '@/lib/costing'

export interface Supplier { id: string; name: string; contact_name: string | null; phone: string | null; email: string | null; notes: string | null; is_active: boolean; is_sample: boolean }
export interface IngredientRow extends Ingredient { category: string | null; notes: string | null; is_active: boolean; is_sample: boolean }
export interface PriceRowFull extends PriceRow { product_code: string | null; notes: string | null; recorded_by_email: string | null }
export interface RecipeRow extends Recipe { batch_label: string | null; instructions: string | null; notes: string | null; version: number; is_active: boolean; is_sample: boolean; updated_at: string }
export interface SettingsRow extends Settings { vat_effective_from: string | null; vat_number: string | null; values_confirmed: boolean; updated_at: string }
export interface PriceLinkRow extends PriceLink { bulk_tiers: { qty: number; discountPct: number }[]; notes: string | null }
export interface SaleTarget { type: PriceLink['target_type']; id: string; name: string; price: number | null; menuItemId: string; available: boolean }

export interface Costing {
  suppliers: Supplier[]; ingredients: IngredientRow[]; prices: PriceRowFull[]; recipes: RecipeRow[]; lines: RecipeLine[]
  settings: SettingsRow; links: PriceLinkRow[]; targets: SaleTarget[]
  data: CostingData; supplierName: Record<string, string>
}

const num = (v: unknown) => (v === null || v === undefined ? v : Number(v))
const numify = <T extends object>(rows: T[], keys: (keyof T)[]): T[] => rows.map((r) => { const o = { ...r }; for (const k of keys) (o as Record<string, unknown>)[k as string] = num(o[k]); return o })

export function useCosting(enabled = true) {
  const [c, setC] = useState<Costing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!enabled) return
    const [sup, ing, pr, rec, ln, st, lk, mi, va, bo] = await Promise.all([
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('ingredients').select('*').order('name'),
      supabase.from('ingredient_prices').select('*').order('effective_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('recipes').select('*').order('name'),
      supabase.from('recipe_lines').select('*').order('sort_order'),
      supabase.from('costing_settings').select('*').eq('id', 1).single(),
      supabase.from('price_links').select('*'),
      supabase.from('menu_items').select('id, name, base_price_pence, is_available').order('name'),
      supabase.from('item_variants').select('id, name, price_pence, menu_item_id, is_available, menu_items(name)'),
      supabase.from('bulk_options').select('id, label, price_pence, menu_item_id, is_active, menu_items(name)'),
    ])
    const err = [sup, ing, pr, rec, ln, st, lk].find((r) => r.error)?.error
    if (err) { setError(err.message); return }
    const suppliers = (sup.data ?? []) as Supplier[]
    const ingredients = numify((ing.data ?? []) as IngredientRow[], ['density_g_per_ml'])
    const prices = numify((pr.data ?? []) as PriceRowFull[], ['purchase_qty', 'pack_contents', 'base_qty'])
    const recipes = numify((rec.data ?? []) as RecipeRow[], ['yield_qty', 'wastage_pct', 'labour_minutes', 'labour_staff', 'packaging_per_unit_pence', 'overhead_pct'])
    const lines = numify((ln.data ?? []) as RecipeLine[], ['quantity'])
    const settings = numify([st.data as SettingsRow], ['overhead_pct', 'target_food_cost_pct', 'target_margin_pct', 'min_margin_pct', 'alert_threshold_pct', 'vat_rate_pct'])[0]
    const links = numify((lk.data ?? []) as PriceLinkRow[], ['units_per_sale', 'extra_packaging_pence', 'target_pct'])
    const targets: SaleTarget[] = [
      ...((mi.data ?? []) as { id: string; name: string; base_price_pence: number | null; is_available: boolean }[]).map((m) => ({ type: 'menu_item' as const, id: m.id, name: m.name, price: m.base_price_pence, menuItemId: m.id, available: m.is_available })),
      ...((va.data ?? []) as unknown as { id: string; name: string; price_pence: number | null; menu_item_id: string; is_available: boolean; menu_items: { name: string } | null }[]).map((v) => ({ type: 'variant' as const, id: v.id, name: `${v.menu_items?.name ?? 'Dish'} – ${v.name}`, price: v.price_pence, menuItemId: v.menu_item_id, available: v.is_available })),
      ...((bo.data ?? []) as unknown as { id: string; label: string; price_pence: number | null; menu_item_id: string; is_active: boolean; menu_items: { name: string } | null }[]).map((b) => ({ type: 'bulk_option' as const, id: b.id, name: `${b.menu_items?.name ?? 'Dish'} – ${b.label} (catering)`, price: b.price_pence, menuItemId: b.menu_item_id, available: b.is_active })),
    ]
    const supplierName = Object.fromEntries(suppliers.map((s) => [s.id, s.name]))
    setC({ suppliers, ingredients, prices, recipes, lines, settings, links, targets, supplierName, data: { recipes, lines, ingredients, prices, supplierNames: supplierName } })
    setError(null)
  }, [enabled])
  useEffect(() => { void load() }, [load])
  return { c, error, reload: load }
}

export function safeCost(id: string, c: Costing, qty?: number): Breakdown | null {
  try { return costRecipe(id, c.data, c.settings, qty) } catch { return null }
}

export const UNIT_WORD: Record<string, [string, string]> = { portion: ['portion', 'portions'], piece: ['piece', 'pieces'], tray: ['tray', 'trays'], platter: ['platter', 'platters'], g: ['g', 'g'], ml: ['ml', 'ml'], each: ['item', 'items'] }
export const unitWord = (u: string, n = 2) => (UNIT_WORD[u] ? UNIT_WORD[u][n === 1 ? 0 : 1] : u)
export const qtyFmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(n < 10 ? 3 : 1).replace(/\.?0+$/, ''))
export const perUnitFmt = (p: number) => `£${(p / 100).toFixed(p < 100 ? 4 : 3)}`

export function StatusBadge({ s }: { s: 'ok' | 'below_target' | 'below_min' | 'below_cost' }) {
  const m = { ok: ['On target', 'bg-emerald-50 text-emerald-800'], below_target: ['Below target margin', 'bg-gold-300/40 text-emerald-950'], below_min: ['Below minimum margin', 'bg-amber-100 text-amber-900'], below_cost: ['Below cost: loss', 'bg-red-100 text-chilli'] }[s]
  return <span className={`chip ${m[1]}`}>{m[0]}</span>
}

/** Every step of the sum, so the admin can see where each figure comes from. */
export function CalcPanel({ b, compact = false }: { b: Breakdown; compact?: boolean }) {
  const row = (label: string, value: number, how?: string, strong = false) => (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? 'border-t border-emerald-900/15 font-semibold text-emerald-900' : ''}`}>
      <span>{label}{how && <span className="block text-xs font-normal text-ink/50">{how}</span>}</span><span className="tabular-nums">{pounds(value)}</span>
    </div>
  )
  const batchText = b.batches === 1 ? '1 batch' : `${qtyFmt(b.batches)} batches`
  return (
    <div className="text-sm">
      {!compact && (
        <table className="mb-3 w-full text-xs">
          <thead className="text-left text-ink/50"><tr><th className="py-1">Line</th><th>Used</th><th>Cost per unit</th><th className="text-right">Cost</th></tr></thead>
          <tbody>
            {b.lines.map((l) => (
              <tr key={l.id} className="border-t border-emerald-900/5 align-top">
                <td className="py-1">{l.name}{l.kind === 'sub_recipe' && <span className="chip ml-1 bg-violet-100 text-violet-800">sub-recipe</span>}{l.supplier && <span className="block text-ink/45">{l.supplier}</span>}{l.error && <span className="block text-chilli">{l.error}</span>}</td>
                <td>{qtyFmt(l.quantity)} {l.unit}{l.baseUnit && l.unit !== l.baseUnit && !l.error ? <span className="block text-ink/45">= {qtyFmt(l.baseQty)} {l.baseUnit}</span> : null}</td>
                <td className="tabular-nums">{l.error ? '–' : `${l.unitCost < 1 ? l.unitCost.toFixed(4) : l.unitCost.toFixed(2)}p/${l.baseUnit}`}</td>
                <td className="text-right tabular-nums">{pounds(l.cost)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {row('Ingredient subtotal', b.ingredientSubtotal, 'Sum of the line costs above')}
      {row(`Wastage allowance (${b.wastagePct}%)`, b.wastage, `${pounds(b.ingredientSubtotal)} ÷ (1 − ${b.wastagePct}%) = ${pounds(b.foodCost)}`)}
      {row('Direct food cost', b.foodCost, undefined, true)}
      {row('Labour', b.labour, b.labourRate === null ? 'No labour rate set' : `${b.labourOwn ? `${qtyFmt(b.labourMinutes)} min ÷ 60 × ${qtyFmt(b.labourStaff)} staff × ${pounds(b.labourRate)}/h × ${batchText}` : ''}${b.labourFromSub ? ` + ${pounds(b.labourFromSub)} from sub-recipes` : ''}`)}
      {row('Packaging', b.packaging, `${pounds(b.quantity ? b.packaging / b.quantity : 0, 2)} per ${unitWord(b.unit, 1)} × ${qtyFmt(b.quantity)}`)}
      {row('Gas & electricity', b.energy, `per batch × ${batchText}`)}
      {b.water > 0 && row('Water', b.water, `per batch × ${batchText}`)}
      {b.otherFixed > 0 && row('Other production costs', b.otherFixed, `per batch × ${batchText}`)}
      {row('Production subtotal', b.productionSubtotal, 'Food + labour + packaging + energy + water + other', true)}
      {row(b.overheadMode === 'percent' ? `Overheads (${b.overheadPct}% of production subtotal)` : b.overheadMode === 'fixed' ? 'Overheads (fixed per batch)' : 'Overheads (none)', b.overhead, b.overheadMode === 'percent' ? `${pounds(b.productionSubtotal)} × ${b.overheadPct}% = £${(b.productionSubtotal * (b.overheadPct ?? 0) / 100 / 100).toFixed(4)} → ${pounds(b.overhead)}` : undefined)}
      {row('Total production cost', b.total, undefined, true)}
      <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-cream-100 p-2 text-xs">
        <div><p className="text-ink/55">Cost per {unitWord(b.unit, 1)}</p><p className="text-base font-semibold text-emerald-900">{perUnitFmt(b.perUnit)}</p><p className="text-ink/45">{pounds(b.total)} ÷ {qtyFmt(b.quantity)}</p></div>
        <div><p className="text-ink/55">Food cost per {unitWord(b.unit, 1)}</p><p className="text-base font-semibold text-emerald-900">{perUnitFmt(b.foodPerUnit)}</p><p className="text-ink/45">{pounds(b.foodCost)} ÷ {qtyFmt(b.quantity)}</p></div>
      </div>
      {b.warnings.length > 0 && <ul className="mt-2 space-y-1 text-xs text-amber-800">{b.warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}</ul>}
    </div>
  )
}

export const marginText = (m: number | null) => pct(m)
