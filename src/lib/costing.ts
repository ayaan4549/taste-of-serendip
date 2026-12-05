/**
 * Food costing engine: one set of rules used by every costing screen and by quotes.
 *
 * CALCULATION RULES (all money in pence)
 * 1. Ingredient cost per base unit = purchase price ÷ purchase quantity in base units (g, ml or each).
 *    Kept unrounded (e.g. 0.16p per gram).
 * 2. Each recipe line cost = quantity (in base units) × cost per base unit, rounded to the nearest penny.
 * 3. Ingredient subtotal = sum of the rounded line costs.
 * 4. Wastage % is the share of purchased food that is lost, so
 *    direct food cost = ingredient subtotal ÷ (1 − wastage %), rounded to the penny.
 *    Wastage allowance = direct food cost − ingredient subtotal.
 * 5. Labour = minutes ÷ 60 × number of staff × hourly rate × batches, rounded.
 *    Packaging = packaging per item × items produced, rounded.
 *    Gas/electricity, water and other fixed costs = amount per batch × batches, rounded.
 * 6. Production subtotal = direct food cost + labour + packaging + energy + water + other fixed.
 * 7. Overheads are EITHER a percentage of the production subtotal (rule 6), rounded,
 *    OR a fixed amount per batch × batches, rounded.
 * 8. Total production cost = production subtotal + overheads.
 * 9. Cost per portion/piece/tray = total ÷ quantity produced (shown to a tenth of a penny).
 *
 * Every displayed component is the rounded figure that is actually added, so totals always reconcile.
 *
 * SCALING: ingredient quantities and packaging scale in proportion to the quantity wanted.
 * Batch costs (labour, energy, water, other fixed, fixed overheads) scale either in proportion
 * ("proportional") or by whole batches rounded up ("whole_batches", e.g. 75 rolls from a
 * 50-roll recipe = 2 batches of work).
 *
 * SUB-RECIPES: a sub-recipe (curry sauce, sambol…) contributes its own direct food cost per unit
 * of output to the parent's ingredient subtotal, and its own labour/energy/water/other per unit to
 * the parent's matching lines. Its ingredients are never listed or counted again.
 *
 * PRICES & VAT: margin and food-cost % are always worked out on the price excluding any VAT.
 * If VAT-registered and menu prices include VAT, net price = menu price ÷ (1 + VAT rate).
 * Margin = profit ÷ net price. Markup = profit ÷ cost. They are different and both are shown.
 */

export type BaseUnit = 'g' | 'ml' | 'each'
export type YieldUnit = 'portion' | 'piece' | 'tray' | 'platter' | 'g' | 'ml' | 'each'

export const UNIT_FACTORS: Record<string, { base: BaseUnit; factor: number; label: string }> = {
  g: { base: 'g', factor: 1, label: 'g' }, kg: { base: 'g', factor: 1000, label: 'kg' },
  oz: { base: 'g', factor: 28.349523125, label: 'oz' }, lb: { base: 'g', factor: 453.59237, label: 'lb' },
  ml: { base: 'ml', factor: 1, label: 'ml' }, cl: { base: 'ml', factor: 10, label: 'cl' }, l: { base: 'ml', factor: 1000, label: 'litre' },
  tsp: { base: 'ml', factor: 5, label: 'tsp (5 ml)' }, tbsp: { base: 'ml', factor: 15, label: 'tbsp (15 ml)' },
  each: { base: 'each', factor: 1, label: 'each' }, dozen: { base: 'each', factor: 12, label: 'dozen' },
}
/** Units that need "what's inside" (pack contents in base units). */
export const PACK_UNITS = ['packet', 'bag', 'box', 'tin', 'jar', 'bottle', 'bunch', 'case', 'tray'] as const
export const PURCHASE_UNITS = [...Object.keys(UNIT_FACTORS), ...PACK_UNITS]

/** Round half-up to whole pence, tolerant of floating-point noise. */
export function roundP(x: number): number {
  const clean = Math.round(x * 1e6) / 1e6
  return clean >= 0 ? Math.floor(clean + 0.5) : -Math.floor(-clean + 0.5)
}
/** Round UP to a step (e.g. 10p). */
export function roundUpTo(x: number, step: number): number {
  const s = Math.max(1, Math.round(step))
  return Math.ceil(Math.round(x * 1e6) / 1e6 / s) * s
}
export const pounds = (p: number, dp = 2) => `${p < 0 ? '−' : ''}£${(Math.abs(p) / 100).toFixed(dp)}`
export const pct = (x: number | null, dp = 1) => (x === null || !Number.isFinite(x) ? '–' : `${x.toFixed(dp)}%`)

export class CostingError extends Error {}

/** Convert a quantity in any unit to the ingredient's base unit. */
export function toBase(qty: number, unit: string, base: BaseUnit, opts: { packContents?: number | null; density?: number | null } = {}): number {
  if (!(qty >= 0)) throw new CostingError('Quantity must be zero or more.')
  if ((PACK_UNITS as readonly string[]).includes(unit)) {
    if (!opts.packContents || opts.packContents <= 0) throw new CostingError(`Enter what one ${unit} contains (in ${base}).`)
    return qty * opts.packContents
  }
  const u = UNIT_FACTORS[unit]
  if (!u) throw new CostingError(`Unknown unit "${unit}".`)
  const inUnitBase = qty * u.factor
  if (u.base === base) return inUnitBase
  if (u.base === 'ml' && base === 'g' && opts.density) return inUnitBase * opts.density
  if (u.base === 'g' && base === 'ml' && opts.density) return inUnitBase / opts.density
  throw new CostingError(`Can't convert ${u.label} to ${base}${u.base !== 'each' && base !== 'each' ? ' without a density (g per ml)' : ''}.`)
}

// ---------------------------------------------------------------- ingredient prices
export interface PriceRow { id: string; ingredient_id: string; supplier_id: string | null; purchase_price_pence: number; purchase_qty: number; purchase_unit: string; pack_contents: number | null; base_qty: number; effective_date: string; created_at: string }
export interface Ingredient { id: string; name: string; base_unit: BaseUnit; density_g_per_ml: number | null; costing_basis: 'preferred' | 'cheapest' | 'latest'; preferred_supplier_id: string | null }

export const costPerBase = (r: Pick<PriceRow, 'purchase_price_pence' | 'base_qty'>) => r.purchase_price_pence / r.base_qty

/** Newest price per supplier for one ingredient (for comparison). */
export function latestBySupplier(rows: PriceRow[]): PriceRow[] {
  const m = new Map<string, PriceRow>()
  for (const r of [...rows].sort((a, b) => (a.effective_date + a.created_at).localeCompare(b.effective_date + b.created_at))) m.set(r.supplier_id ?? 'none', r)
  return [...m.values()].sort((a, b) => costPerBase(a) - costPerBase(b))
}

/** The price row used for costing, following the ingredient's rule. */
export function chosenPrice(ing: Ingredient, rows: PriceRow[]): PriceRow | null {
  const mine = rows.filter((r) => r.ingredient_id === ing.id)
  if (!mine.length) return null
  const latest = latestBySupplier(mine)
  if (ing.costing_basis === 'cheapest') return latest[0]
  if (ing.costing_basis === 'preferred' && ing.preferred_supplier_id) {
    const p = latest.find((r) => r.supplier_id === ing.preferred_supplier_id)
    if (p) return p
  }
  return [...mine].sort((a, b) => (b.effective_date + b.created_at).localeCompare(a.effective_date + a.created_at))[0]
}

// ---------------------------------------------------------------- recipes
export interface Settings {
  labour_rate_pence: number | null; overhead_pct: number; target_food_cost_pct: number; target_margin_pct: number; min_margin_pct: number
  round_to_pence: number; alert_threshold_pct: number; vat_registered: boolean; vat_rate_pct: number; prices_include_vat: boolean
}
export interface Recipe {
  id: string; name: string; kind: 'dish' | 'sub_recipe'; yield_qty: number; yield_unit: YieldUnit; wastage_pct: number
  labour_minutes: number; labour_staff: number; labour_rate_pence: number | null; packaging_per_unit_pence: number
  energy_per_batch_pence: number; water_per_batch_pence: number; other_fixed_per_batch_pence: number
  overhead_mode: 'percent' | 'fixed' | 'none'; overhead_pct: number | null; overhead_fixed_pence: number; scale_mode: 'proportional' | 'whole_batches'
}
export interface RecipeLine { id: string; recipe_id: string; ingredient_id: string | null; sub_recipe_id: string | null; quantity: number; unit: string; notes?: string | null; sort_order?: number }

export interface LineResult { id: string; name: string; kind: 'ingredient' | 'sub_recipe'; quantity: number; unit: string; baseQty: number; baseUnit: string; unitCost: number; cost: number; error?: string; supplier?: string | null }
export interface Breakdown {
  recipeId: string; name: string; quantity: number; unit: YieldUnit; batches: number; scale: number
  lines: LineResult[]
  ingredientSubtotal: number; wastagePct: number; wastage: number; foodCost: number
  labour: number; labourOwn: number; labourFromSub: number; labourRate: number | null; labourMinutes: number; labourStaff: number
  packaging: number; energy: number; water: number; otherFixed: number
  productionSubtotal: number; overheadMode: Recipe['overhead_mode']; overheadPct: number | null; overhead: number
  total: number; perUnit: number; foodPerUnit: number
  /** per-output-unit non-food costs passed to parents when used as a sub-recipe */
  subPerUnit: { food: number; labour: number; energy: number; water: number; other: number }
  warnings: string[]
}

export interface CostingData { recipes: Recipe[]; lines: RecipeLine[]; ingredients: Ingredient[]; prices: PriceRow[]; supplierNames?: Record<string, string> }

export function costRecipe(recipeId: string, data: CostingData, settings: Settings, quantity?: number, seen: string[] = []): Breakdown {
  const r = data.recipes.find((x) => x.id === recipeId)
  if (!r) throw new CostingError('Recipe not found.')
  if (seen.includes(recipeId)) throw new CostingError(`"${r.name}" uses itself as a sub-recipe.`)
  const qty = quantity ?? r.yield_qty
  if (!(qty > 0)) throw new CostingError('Quantity must be more than zero.')
  if (!(r.yield_qty > 0)) throw new CostingError(`"${r.name}" needs a batch yield.`)
  const scale = qty / r.yield_qty
  const batches = r.scale_mode === 'whole_batches' ? Math.ceil(Math.round(scale * 1e9) / 1e9) : scale
  const warnings: string[] = []
  const lines: LineResult[] = []
  let subLabour = 0, subEnergy = 0, subWater = 0, subOther = 0

  for (const l of data.lines.filter((x) => x.recipe_id === r.id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const q = l.quantity * scale
    if (l.ingredient_id) {
      const ing = data.ingredients.find((i) => i.id === l.ingredient_id)
      if (!ing) { lines.push({ id: l.id, name: 'Missing ingredient', kind: 'ingredient', quantity: q, unit: l.unit, baseQty: 0, baseUnit: '', unitCost: 0, cost: 0, error: 'Ingredient not found' }); continue }
      const price = chosenPrice(ing, data.prices)
      let baseQty = 0, unitCost = 0, cost = 0, error: string | undefined
      try {
        baseQty = toBase(q, l.unit, ing.base_unit, { density: ing.density_g_per_ml })
        if (!price) error = 'No price recorded yet'
        else { unitCost = costPerBase(price); cost = roundP(baseQty * unitCost) }
      } catch (e) { error = (e as Error).message }
      if (error) warnings.push(`${ing.name}: ${error}`)
      lines.push({ id: l.id, name: ing.name, kind: 'ingredient', quantity: q, unit: l.unit, baseQty, baseUnit: ing.base_unit, unitCost, cost, error, supplier: price?.supplier_id ? data.supplierNames?.[price.supplier_id] ?? null : null })
    } else if (l.sub_recipe_id) {
      const sub = data.recipes.find((x) => x.id === l.sub_recipe_id)
      let error: string | undefined, baseQty = 0, cost = 0, unitCost = 0
      if (!sub) error = 'Sub-recipe not found'
      else {
        try {
          const sb = costRecipe(sub.id, data, settings, undefined, [...seen, recipeId])
          baseQty = subQtyInYieldUnits(q, l.unit, sub.yield_unit)
          unitCost = sb.subPerUnit.food
          cost = roundP(baseQty * unitCost)
          subLabour += roundP(baseQty * sb.subPerUnit.labour)
          subEnergy += roundP(baseQty * sb.subPerUnit.energy)
          subWater += roundP(baseQty * sb.subPerUnit.water)
          subOther += roundP(baseQty * sb.subPerUnit.other)
          warnings.push(...sb.warnings.map((w) => `${sub.name} › ${w}`))
        } catch (e) { error = (e as Error).message }
      }
      if (error) warnings.push(`${sub?.name ?? 'Sub-recipe'}: ${error}`)
      lines.push({ id: l.id, name: sub?.name ?? 'Missing sub-recipe', kind: 'sub_recipe', quantity: q, unit: l.unit, baseQty, baseUnit: sub?.yield_unit ?? '', unitCost, cost, error })
    }
  }

  const ingredientSubtotal = lines.reduce((a, l) => a + l.cost, 0)
  const w = Math.min(Math.max(r.wastage_pct || 0, 0), 90)
  const foodCost = roundP(ingredientSubtotal / (1 - w / 100))
  const rate = r.labour_rate_pence ?? settings.labour_rate_pence
  if (r.labour_minutes > 0 && rate === null) warnings.push('Set an hourly labour rate in Costing settings to include labour.')
  const labourOwn = rate === null ? 0 : roundP((r.labour_minutes / 60) * (r.labour_staff || 1) * rate * batches)
  const labour = labourOwn + subLabour
  const packaging = roundP(r.packaging_per_unit_pence * qty)
  const energy = roundP(r.energy_per_batch_pence * batches) + subEnergy
  const water = roundP(r.water_per_batch_pence * batches) + subWater
  const otherFixed = roundP(r.other_fixed_per_batch_pence * batches) + subOther
  const productionSubtotal = foodCost + labour + packaging + energy + water + otherFixed
  const ohPct = r.overhead_mode === 'percent' ? (r.overhead_pct ?? settings.overhead_pct) : null
  const overhead = r.overhead_mode === 'percent' ? roundP(productionSubtotal * (ohPct! / 100)) : r.overhead_mode === 'fixed' ? roundP(r.overhead_fixed_pence * batches) : 0
  const total = productionSubtotal + overhead

  return {
    recipeId: r.id, name: r.name, quantity: qty, unit: r.yield_unit, batches, scale, lines,
    ingredientSubtotal, wastagePct: w, wastage: foodCost - ingredientSubtotal, foodCost,
    labour, labourOwn, labourFromSub: subLabour, labourRate: rate, labourMinutes: r.labour_minutes, labourStaff: r.labour_staff || 1, packaging, energy, water, otherFixed,
    productionSubtotal, overheadMode: r.overhead_mode, overheadPct: ohPct, overhead, total,
    perUnit: total / qty, foodPerUnit: foodCost / qty,
    subPerUnit: { food: foodCost / qty, labour: labour / qty, energy: energy / qty, water: water / qty, other: otherFixed / qty },
    warnings,
  }
}

/** Quantity of a sub-recipe in its own yield units (g/ml/each or portions). */
function subQtyInYieldUnits(q: number, unit: string, yieldUnit: YieldUnit): number {
  if (yieldUnit === 'g' || yieldUnit === 'ml' || yieldUnit === 'each') return toBase(q, unit, yieldUnit)
  if (unit === yieldUnit) return q
  throw new CostingError(`Use "${yieldUnit}" as the unit for this sub-recipe.`)
}

// ---------------------------------------------------------------- pricing
export interface PriceAnalysis { price: number; net: number; cost: number; food: number; profit: number; marginPct: number | null; markupPct: number | null; foodCostPct: number | null; status: 'ok' | 'below_target' | 'below_min' | 'below_cost' }
export const vatFactor = (s: Settings) => (s.vat_registered && s.prices_include_vat ? 1 + s.vat_rate_pct / 100 : 1)

/** Analyse a selling price (as shown to customers) against cost per sale. */
export function analysePrice(price: number, cost: number, food: number, s: Settings, targetMargin?: number): PriceAnalysis {
  const net = price / vatFactor(s)
  const profit = net - cost
  const marginPct = net > 0 ? (profit / net) * 100 : null
  const markupPct = cost > 0 ? (profit / cost) * 100 : null
  const foodCostPct = net > 0 ? (food / net) * 100 : null
  const target = targetMargin ?? s.target_margin_pct
  const status = profit < -1e-9 ? 'below_cost' : marginPct !== null && marginPct < s.min_margin_pct - 1e-9 ? 'below_min' : marginPct !== null && marginPct < target - 1e-9 ? 'below_target' : 'ok'
  return { price, net, cost, food, profit, marginPct, markupPct, foodCostPct, status }
}

export interface Suggestions { byFoodCost: { raw: number; rounded: number } | null; byMargin: { raw: number; rounded: number } | null; breakEven: number; minimum: number }
/** Suggested prices (customer-facing, incl. VAT where applicable). */
export function suggestPrices(cost: number, food: number, s: Settings, opts: { foodCostPct?: number; marginPct?: number } = {}): Suggestions {
  const f = vatFactor(s)
  const fc = opts.foodCostPct ?? s.target_food_cost_pct
  const m = opts.marginPct ?? s.target_margin_pct
  const byFoodCost = fc > 0 && fc < 100 ? (food / (fc / 100)) * f : null
  const byMargin = m >= 0 && m < 100 ? (cost / (1 - m / 100)) * f : null
  return {
    byFoodCost: byFoodCost === null ? null : { raw: byFoodCost, rounded: roundUpTo(byFoodCost, s.round_to_pence) },
    byMargin: byMargin === null ? null : { raw: byMargin, rounded: roundUpTo(byMargin, s.round_to_pence) },
    breakEven: roundUpTo(cost * f, 1),
    minimum: s.min_margin_pct < 100 ? roundUpTo((cost / (1 - s.min_margin_pct / 100)) * f, 1) : Infinity,
  }
}

export interface PriceLink { id: string; target_type: 'menu_item' | 'variant' | 'bulk_option'; target_id: string; recipe_id: string; units_per_sale: number; extra_packaging_pence: number; pricing_method: 'food_cost' | 'margin' | 'manual'; target_pct: number | null; manual_price_pence: number | null }

/**
 * Average cost of ONE sale unit, from a standard batch (cost per unit × units per sale + extra packaging).
 * Used for menu prices: one portion never carries a whole batch's labour.
 */
export function unitSaleCost(link: Pick<PriceLink, 'recipe_id' | 'units_per_sale' | 'extra_packaging_pence'>, data: CostingData, s: Settings) {
  const b = costRecipe(link.recipe_id, data, s)
  return { breakdown: b, cost: b.perUnit * link.units_per_sale + link.extra_packaging_pence, food: b.foodPerUnit * link.units_per_sale, extraPackaging: link.extra_packaging_pence }
}

/** Cost of an actual order quantity (e.g. 3 trays, 75 rolls), scaling the recipe (whole batches if the recipe says so). */
export function costForSale(link: Pick<PriceLink, 'recipe_id' | 'units_per_sale' | 'extra_packaging_pence'>, saleQty: number, data: CostingData, s: Settings) {
  const b = costRecipe(link.recipe_id, data, s, link.units_per_sale * saleQty)
  const extra = roundP(link.extra_packaging_pence * saleQty)
  return { breakdown: b, cost: b.total + extra, food: b.foodCost, extraPackaging: extra }
}

export interface Tier { qty: number; discountPct: number; listPrice: number; price: number; cost: number; food: number; batches: number; analysis: PriceAnalysis; minimum: number }
/** Quantity tiers for bulk/event pricing with optional discounts. `unitPrice` is per sale unit. */
export function bulkTiers(link: PriceLink, unitPrice: number, tiers: { qty: number; discountPct: number }[], data: CostingData, s: Settings): Tier[] {
  return tiers.map(({ qty, discountPct }) => {
    const listPrice = unitPrice * qty
    const price = roundP(listPrice * (1 - discountPct / 100))
    const { cost, food, breakdown } = costForSale(link, qty, data, s)
    return { qty, discountPct, listPrice, price, cost, food, batches: breakdown.batches, analysis: analysePrice(price, cost, food, s), minimum: suggestPrices(cost, food, s).minimum }
  })
}

/** Ingredient list for a scaled quantity (for the kitchen and for checking). */
export function scaledIngredients(b: Breakdown) {
  return b.lines.map((l) => ({ name: l.name, quantity: l.quantity, unit: l.unit, cost: l.cost }))
}
