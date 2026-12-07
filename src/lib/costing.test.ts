import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analysePrice, bulkTiers, costForSale, unitSaleCost, costPerBase, costRecipe, chosenPrice, latestBySupplier, roundP, suggestPrices, toBase, type CostingData, type Ingredient, type PriceRow, type Recipe, type RecipeLine, type Settings } from './costing.ts'

const S: Settings = { labour_rate_pence: 1250, overhead_pct: 5, target_food_cost_pct: 30, target_margin_pct: 60, min_margin_pct: 20, round_to_pence: 10, alert_threshold_pct: 5, vat_registered: false, vat_rate_pct: 20, prices_include_vat: true }
const ing = (id: string, base: 'g' | 'ml' | 'each' = 'g', extra: Partial<Ingredient> = {}): Ingredient => ({ id, name: id, base_unit: base, density_g_per_ml: null, costing_basis: 'latest', preferred_supplier_id: null, ...extra })
let n = 0
const price = (ingredient_id: string, p: number, base_qty: number, supplier_id: string | null = null, date = '2026-12-01'): PriceRow => ({ id: `p${n++}`, ingredient_id, supplier_id, purchase_price_pence: p, purchase_qty: 1, purchase_unit: 'x', pack_contents: null, base_qty, effective_date: date, created_at: `2026-12-01T00:00:0${n % 10}Z` })
const recipe = (id: string, o: Partial<Recipe>): Recipe => ({ id, name: id, kind: 'dish', yield_qty: 1, yield_unit: 'piece', wastage_pct: 0, labour_minutes: 0, labour_staff: 1, labour_rate_pence: null, packaging_per_unit_pence: 0, energy_per_batch_pence: 0, water_per_batch_pence: 0, other_fixed_per_batch_pence: 0, overhead_mode: 'none', overhead_pct: null, overhead_fixed_pence: 0, scale_mode: 'proportional', ...o })
const line = (recipe_id: string, i: string | null, sub: string | null, quantity: number, unit: string, sort = 0): RecipeLine => ({ id: `${recipe_id}-${i ?? sub}`, recipe_id, ingredient_id: i, sub_recipe_id: sub, quantity, unit, sort_order: sort })

const data: CostingData = {
  ingredients: [ing('rice'), ing('mackerel'), ing('potatoes'), ing('onions'), ing('crumbs'), ing('eggs', 'each'), ing('oil', 'ml'), ing('curry'), ing('chillies')],
  prices: [price('rice', 800, 5000), price('mackerel', 150, 425), price('potatoes', 180, 2500), price('onions', 120, 1000), price('crumbs', 250, 1000), price('eggs', 240, 12), price('oil', 900, 5000), price('curry', 300, 400), price('chillies', 100, 100)],
  recipes: [
    recipe('base', { kind: 'sub_recipe', yield_qty: 500, yield_unit: 'g' }),
    recipe('cutlets', { yield_qty: 50, yield_unit: 'piece', wastage_pct: 5, labour_minutes: 90, packaging_per_unit_pence: 6, energy_per_batch_pence: 120, overhead_mode: 'percent', overhead_pct: 5, scale_mode: 'whole_batches' }),
  ],
  lines: [
    line('base', 'onions', null, 600, 'g', 1), line('base', 'chillies', null, 60, 'g', 2), line('base', 'curry', null, 40, 'g', 3), line('base', 'oil', null, 100, 'ml', 4),
    line('cutlets', 'mackerel', null, 1700, 'g', 1), line('cutlets', 'potatoes', null, 1.5, 'kg', 2), line('cutlets', 'eggs', null, 4, 'each', 3), line('cutlets', 'crumbs', null, 400, 'g', 4), line('cutlets', 'oil', null, 1, 'l', 5), line('cutlets', null, 'base', 250, 'g', 6),
  ],
}

test('unit conversion: 5 kg rice for £8 = 0.16p/g = £1.60/kg', () => {
  assert.equal(costPerBase(data.prices[0]), 0.16)
  assert.equal(costPerBase(data.prices[0]) * 1000, 160)
  assert.equal(toBase(1.5, 'kg', 'g'), 1500)
  assert.equal(toBase(2, 'packet', 'g', { packContents: 400 }), 800)
  assert.equal(toBase(1, 'l', 'g', { density: 0.92 }), 920)
  assert.throws(() => toBase(1, 'l', 'g'))
})

test('sub-recipe: onion-chilli base = £1.80 for 500 g', () => {
  const b = costRecipe('base', data, S)
  assert.deepEqual(b.lines.map((l) => l.cost), [72, 60, 30, 18])
  assert.equal(b.foodCost, 180)
  assert.equal(b.subPerUnit.food, 0.36)
})

test('fish cutlets reconcile exactly', () => {
  const b = costRecipe('cutlets', data, S)
  assert.deepEqual(b.lines.map((l) => l.cost), [600, 108, 80, 100, 180, 90])
  assert.equal(b.ingredientSubtotal, 1158)
  assert.equal(b.foodCost, 1219)
  assert.equal(b.wastage, 61)
  assert.equal(b.labour, 1875)
  assert.equal(b.packaging, 300)
  assert.equal(b.energy, 120)
  assert.equal(b.productionSubtotal, 3514)
  assert.equal(b.overhead, 176) // 5% × £35.14 = £1.757 → £1.76
  assert.equal(b.total, 3690)
  assert.equal(b.productionSubtotal, b.foodCost + b.labour + b.packaging + b.energy + b.water + b.otherFixed)
  assert.equal(b.total, b.productionSubtotal + b.overhead)
  assert.equal(b.perUnit, 73.8)
  assert.equal(b.foodPerUnit, 24.38)
})

test('pricing methods, margin vs markup, minimum price', () => {
  const sg = suggestPrices(73.8, 24.38, S)
  assert.equal(roundP(sg.byFoodCost!.raw), 81) // 24.38 ÷ 0.30 = 81.27p
  assert.equal(sg.byFoodCost!.rounded, 90)
  assert.equal(sg.byMargin!.raw.toFixed(3), '184.500') // 73.8 ÷ 0.40
  assert.equal(sg.byMargin!.rounded, 190)
  assert.equal(sg.breakEven, 74)
  assert.equal(sg.minimum, 93) // 73.8 ÷ 0.80 = 92.25 → 93p
  const a = analysePrice(120, 73.8, 24.38, S)
  assert.equal(roundP(a.profit * 10) / 10, 46.2)
  assert.equal(a.marginPct!.toFixed(1), '38.5')
  assert.equal(a.markupPct!.toFixed(1), '62.6')
  assert.equal(a.status, 'below_target')
  assert.equal(analysePrice(60, 73.8, 24.38, S).status, 'below_cost')
  assert.equal(analysePrice(90, 73.8, 24.38, S).status, 'below_min')
})

test('scaling: whole batches and proportional', () => {
  const b100 = costRecipe('cutlets', data, S, 100)
  assert.equal(b100.batches, 2)
  assert.equal(b100.lines[0].quantity, 3400)
  // 100 pieces: subtotal £70.28, overhead 5% = £3.514 → £3.51, total £73.79 (worked from scratch, not 2 × £36.90)
  assert.equal(b100.productionSubtotal, 7028)
  assert.equal(b100.overhead, 351)
  assert.equal(b100.total, 7379)
  const b75 = costRecipe('cutlets', data, S, 75)
  assert.equal(b75.batches, 2) // 75 pieces = 2 batches of work
  assert.equal(b75.labour, 3750)
  const prop = { ...data, recipes: data.recipes.map((r) => (r.id === 'cutlets' ? { ...r, scale_mode: 'proportional' as const } : r)) }
  assert.equal(costRecipe('cutlets', prop, S, 75).labour, 2813) // 1.5 batches × £18.75 = £28.125 → £28.13
})

test('bulk tiers reconcile and warn', () => {
  const link = { id: 'l', target_type: 'bulk_option' as const, target_id: 'x', recipe_id: 'cutlets', units_per_sale: 1, extra_packaging_pence: 0, pricing_method: 'manual' as const, target_pct: null, manual_price_pence: 120 }
  const t = bulkTiers(link, 120, [{ qty: 50, discountPct: 5 }, { qty: 100, discountPct: 10 }, { qty: 200, discountPct: 15 }], data, S)
  assert.deepEqual(t.map((x) => [x.price, x.cost]), [[5700, 3690], [10800, 7379], [20400, 14759]])
  assert.equal(t[2].analysis.marginPct!.toFixed(1), '27.7')
  assert.equal(t[0].analysis.marginPct!.toFixed(1), '35.3')
  assert.equal(costForSale({ ...link, extra_packaging_pence: 80 }, 2, data, S).extraPackaging, 160)
  // A menu price for ONE piece uses the average from a standard batch, not a whole batch of labour
  assert.equal(unitSaleCost(link, data, S).cost, 73.8)
  assert.equal(unitSaleCost({ ...link, units_per_sale: 10, extra_packaging_pence: 25 }, data, S).cost, 763)
  // An actual order of 10 pieces from a whole-batch recipe carries one batch of work
  assert.equal(costForSale(link, 10, data, S).breakdown.batches, 1)
})

test('VAT: margin uses net price when registered and prices include VAT', () => {
  const v = { ...S, vat_registered: true }
  const a = analysePrice(120, 73.8, 24.38, v)
  assert.equal(a.net, 100)
  assert.equal(a.marginPct!.toFixed(1), '26.2')
  assert.equal(suggestPrices(73.8, 24.38, v).byMargin!.raw.toFixed(2), '221.40') // 184.5 × 1.2
})

test('supplier comparison and costing basis', () => {
  const rows = [price('oil', 900, 5000, 'A', '2026-11-01'), price('oil', 950, 5000, 'A', '2026-12-01'), price('oil', 850, 5000, 'B', '2026-11-15')]
  const latest = latestBySupplier(rows)
  assert.deepEqual(latest.map((r) => [r.supplier_id, r.purchase_price_pence]), [['B', 850], ['A', 950]])
  assert.equal(chosenPrice(ing('oil', 'ml', { costing_basis: 'cheapest' }), rows)!.purchase_price_pence, 850)
  assert.equal(chosenPrice(ing('oil', 'ml', { costing_basis: 'preferred', preferred_supplier_id: 'A' }), rows)!.purchase_price_pence, 950)
  assert.equal(chosenPrice(ing('oil', 'ml', { costing_basis: 'latest' }), rows)!.purchase_price_pence, 950)
})

test('sub-recipe loops are refused', () => {
  const loop = { ...data, lines: [...data.lines, line('base', null, 'cutlets', 1, 'piece')] }
  const b = costRecipe('cutlets', loop, S)
  assert.ok(b.warnings.some((w) => /uses itself/.test(w)))
})
