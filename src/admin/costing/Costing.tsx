import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Route, Routes, useOutletContext } from 'react-router-dom'
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Lock, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { analysePrice, costForSale, costPerBase, latestBySupplier, pounds, pct, suggestPrices } from '@/lib/costing'
import { formatDate } from '@/lib/format'
import { PageHeader } from '../shared'
import { useCosting, safeCost, perUnitFmt, unitWord, StatusBadge, type Costing } from './data'
import { IngredientsPage, SuppliersPage } from './Ingredients'
import { RecipesPage } from './Recipes'
import { SellingPricesPage, BulkPricingPage } from './Pricing'
import { ProductionPage, ReportsPage, HistoryPage, CostingSettingsPage } from './Reports'

const TABS = [
  ['', 'Profitability'], ['ingredients', 'Ingredients'], ['suppliers', 'Suppliers'], ['recipes', 'Recipes'], ['prices', 'Selling prices'],
  ['bulk', 'Bulk & event pricing'], ['production', 'Estimated vs actual'], ['reports', 'Reports'], ['history', 'Cost history'], ['settings', 'Costing settings'],
]

export default function CostingSection() {
  const { role } = useOutletContext<{ role: string }>()
  const { c, error, reload } = useCosting()
  if (role !== 'admin') return <p className="card p-6"><Lock className="mr-2 inline h-4 w-4" />Food costing is for administrators only.</p>
  return (
    <div>
      <PageHeader title="Food Costing"><button onClick={reload} className="btn-outline"><RefreshCw className="h-4 w-4" />Refresh</button></PageHeader>
      <p className="mb-4 flex items-center gap-2 text-xs text-ink/55"><Lock className="h-3.5 w-3.5" />Private to administrators. Customers and staff accounts never see ingredient costs, suppliers, labour or profit.</p>
      <nav className="mb-5 flex gap-2 overflow-x-auto pb-1 no-print" aria-label="Food costing">
        {TABS.map(([to, label]) => <NavLink key={to} to={`/admin/costing${to ? `/${to}` : ''}`} end className={({ isActive }) => `chip shrink-0 px-4 py-2 ${isActive ? 'bg-emerald-800 text-white' : 'bg-cream-200'}`}>{label}</NavLink>)}
      </nav>
      {c && !c.settings.values_confirmed && (
        <p className="mb-4 flex items-start gap-2 rounded-xl bg-gold-300/30 p-3 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>Your costing settings are still the <strong>starting examples</strong> (target food cost {c.settings.target_food_cost_pct}%, target margin {c.settings.target_margin_pct}%, labour rate {c.settings.labour_rate_pence === null ? 'not set' : pounds(c.settings.labour_rate_pence) + '/h'}). They aren't rules. <Link to="/admin/costing/settings" className="underline">Review and confirm your own values</Link>.</span></p>
      )}
      {error && <p className="card mb-4 p-4 text-chilli">{error}</p>}
      {!c ? <p className="text-ink/60">Loading…</p> : (
        <Routes>
          <Route index element={<Profitability c={c} />} />
          <Route path="ingredients" element={<IngredientsPage c={c} reload={reload} />} />
          <Route path="suppliers" element={<SuppliersPage c={c} reload={reload} />} />
          <Route path="recipes/*" element={<RecipesPage c={c} reload={reload} />} />
          <Route path="prices" element={<SellingPricesPage c={c} reload={reload} />} />
          <Route path="bulk" element={<BulkPricingPage c={c} reload={reload} />} />
          <Route path="production" element={<ProductionPage c={c} reload={reload} />} />
          <Route path="reports" element={<ReportsPage c={c} />} />
          <Route path="history" element={<HistoryPage c={c} />} />
          <Route path="settings" element={<CostingSettingsPage c={c} reload={reload} />} />
        </Routes>
      )}
    </div>
  )
}

export interface DishRow { linkId: string; name: string; recipe: string; price: number | null; cost: number; food: number; profit: number | null; margin: number | null; status: ReturnType<typeof analysePrice>['status'] | 'no_price'; suggested: number | null; minimum: number }
export function dishRows(c: Costing): DishRow[] {
  const out: DishRow[] = []
  for (const l of c.links) {
    const t = c.targets.find((x) => x.type === l.target_type && x.id === l.target_id)
    const r = c.recipes.find((x) => x.id === l.recipe_id)
    if (!t || !r) continue
    let cs: ReturnType<typeof costForSale>
    try { cs = costForSale(l, 1, c.data, c.settings) } catch { continue }
    const sg = suggestPrices(cs.cost, cs.food, c.settings, l.pricing_method === 'food_cost' ? { foodCostPct: l.target_pct ?? undefined } : { marginPct: l.target_pct ?? undefined })
    const a = t.price !== null ? analysePrice(t.price, cs.cost, cs.food, c.settings, l.target_pct ?? undefined) : null
    out.push({ linkId: l.id, name: t.name, recipe: r.name, price: t.price, cost: cs.cost, food: cs.food, profit: a ? a.profit : null, margin: a ? a.marginPct : null, status: a ? a.status : 'no_price', suggested: (l.pricing_method === 'food_cost' ? sg.byFoodCost?.rounded : sg.byMargin?.rounded) ?? null, minimum: sg.minimum })
  }
  return out
}

interface Change { ingredient: string; supplier: string; from: number; to: number; changePct: number; date: string; unit: string }
function recentChanges(c: Costing): Change[] {
  const out: Change[] = []
  for (const ing of c.ingredients) {
    const rows = c.prices.filter((p) => p.ingredient_id === ing.id)
    const bySup = new Map<string, typeof rows>()
    for (const r of rows) bySup.set(r.supplier_id ?? '', [...(bySup.get(r.supplier_id ?? '') ?? []), r])
    for (const [sup, list] of bySup) {
      const sorted = [...list].sort((a, b) => (b.effective_date + b.created_at).localeCompare(a.effective_date + a.created_at))
      if (sorted.length < 2) continue
      const to = costPerBase(sorted[0]), from = costPerBase(sorted[1])
      out.push({ ingredient: ing.name, supplier: c.supplierName[sup] ?? 'No supplier', from, to, changePct: from ? ((to - from) / from) * 100 : 0, date: sorted[0].effective_date, unit: ing.base_unit })
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date))
}

function Profitability({ c }: { c: Costing }) {
  const rows = useMemo(() => dishRows(c), [c])
  const priced = rows.filter((r) => r.margin !== null).sort((a, b) => b.margin! - a.margin!)
  const changes = useMemo(() => recentChanges(c), [c])
  const [alerts, setAlerts] = useState<{ id: string; message: string; created_at: string }[]>([])
  useEffect(() => { void supabase.from('cost_alerts').select('id, message, created_at').is('resolved_at', null).order('created_at', { ascending: false }).limit(20).then(({ data }) => setAlerts(data ?? [])) }, [c])
  const savings = useMemo(() => c.ingredients.map((ing) => {
    const latest = latestBySupplier(c.prices.filter((p) => p.ingredient_id === ing.id))
    if (latest.length < 2) return null
    const used = latest.find((p) => p.supplier_id === ing.preferred_supplier_id) ?? latest[latest.length - 1]
    const cheapest = latest[0]
    if (cheapest.id === used.id) return null
    return { name: ing.name, cheaper: c.supplierName[cheapest.supplier_id ?? ''] ?? '–', diffPct: ((costPerBase(used) - costPerBase(cheapest)) / costPerBase(used)) * 100 }
  }).filter(Boolean) as { name: string; cheaper: string; diffPct: number }[], [c])
  const recipeCosts = c.recipes.filter((r) => r.kind === 'dish').map((r) => ({ r, b: safeCost(r.id, c) })).filter((x) => x.b)
  const recs = rows.filter((r) => r.status === 'below_cost' || r.status === 'below_min' || r.status === 'below_target' || r.status === 'no_price')

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[['Recipes costed', String(recipeCosts.length)], ['Dishes linked to a recipe', `${rows.length} of ${c.targets.filter((t) => t.type !== 'bulk_option').length}`], ['Priced below cost', String(rows.filter((r) => r.status === 'below_cost').length)], ['Open alerts', String(alerts.length)]].map(([l, v]) => <div key={l} className="card p-4"><p className="text-xs text-ink/60">{l}</p><p className="mt-1 font-display text-3xl font-semibold text-emerald-900">{v}</p></div>)}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Most profitable dishes</h2>
          {priced.length ? <MarginList rows={priced.slice(0, 5)} /> : <Empty text="Link dishes to recipes under Selling prices to see their profit." />}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Lowest-margin dishes</h2>
          {priced.length ? <MarginList rows={[...priced].reverse().slice(0, 5)} /> : <Empty text="Nothing to show yet." />}
        </section>
      </div>

      <section className="card p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Selling-price recommendations</h2>
        {!recs.length ? <Empty text={rows.length ? 'All linked dishes are on target.' : 'Recommendations appear once dishes are linked to recipes.'} /> : (
          <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Dish</th><th>Cost</th><th>Now</th><th>Suggested</th><th>Minimum</th><th>Status</th></tr></thead>
            <tbody>{recs.map((r) => <tr key={r.linkId} className="border-t border-emerald-900/5"><td className="py-2">{r.name}</td><td>{perUnitFmt(r.cost)}</td><td>{r.price === null ? 'No price' : pounds(r.price)}</td><td className="font-semibold">{r.suggested !== null ? pounds(r.suggested) : '–'}</td><td>{Number.isFinite(r.minimum) ? pounds(r.minimum) : '–'}</td><td>{r.status === 'no_price' ? <span className="chip bg-ink/10">No price</span> : <StatusBadge s={r.status} />}</td></tr>)}</tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-ink/50">Suggestions never change your menu. Open <Link to="/admin/costing/prices" className="underline">Selling prices</Link> to review and apply.</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Ingredient cost changes</h2>
          {!changes.length ? <Empty text="No price changes recorded yet." /> : (
            <ul className="divide-y divide-emerald-900/5 text-sm">{changes.slice(0, 8).map((x, i) => (
              <li key={i} className="flex items-center justify-between gap-2 py-2"><span>{x.ingredient}<span className="block text-xs text-ink/50">{x.supplier} · {formatDate(x.date)}</span></span>
                <span className={`flex items-center gap-1 font-semibold ${x.changePct > 0 ? 'text-chilli' : 'text-emerald-700'}`}>{x.changePct > 0 ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}{x.changePct > 0 ? '+' : ''}{x.changePct.toFixed(1)}%<span className="text-xs font-normal text-ink/50">{(x.from * (x.unit === 'each' ? 1 : 1000) / 100).toFixed(2)} → {(x.to * (x.unit === 'each' ? 1 : 1000) / 100).toFixed(2)} £/{x.unit === 'each' ? 'item' : x.unit === 'g' ? 'kg' : 'litre'}</span></span></li>
            ))}</ul>
          )}
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Alerts &amp; supplier savings</h2>
          <ul className="space-y-2 text-sm">
            {alerts.map((a) => <li key={a.id} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />{a.message}</li>)}
            {savings.map((s) => <li key={s.name} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /><span><strong>{s.name}</strong> is {s.diffPct.toFixed(1)}% cheaper at {s.cheaper}.</span></li>)}
            {!alerts.length && !savings.length && <li className="text-ink/55">No alerts.</li>}
          </ul>
        </section>
      </div>

      <section className="card p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Recipe costs at a glance</h2>
        <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Recipe</th><th>Batch</th><th>Food cost</th><th>Total cost</th><th>Per unit</th></tr></thead>
          <tbody>{recipeCosts.map(({ r, b }) => <tr key={r.id} className="border-t border-emerald-900/5"><td className="py-2"><Link to={`/admin/costing/recipes/${r.id}`} className="text-emerald-800 underline">{r.name}</Link></td><td>{r.yield_qty} {unitWord(r.yield_unit, r.yield_qty)}</td><td>{pounds(b!.foodCost)}</td><td>{pounds(b!.total)}</td><td className="font-semibold">{perUnitFmt(b!.perUnit)} / {unitWord(r.yield_unit, 1)}</td></tr>)}</tbody>
        </table>
      </section>
    </div>
  )
}

function MarginList({ rows }: { rows: DishRow[] }) {
  return <ul className="divide-y divide-emerald-900/5 text-sm">{rows.map((r) => <li key={r.linkId} className="flex justify-between gap-2 py-2"><span>{r.name}<span className="block text-xs text-ink/50">cost {perUnitFmt(r.cost)} · price {r.price !== null ? pounds(r.price) : '–'}</span></span><span className="text-right font-semibold">{pct(r.margin)}<span className="block text-xs font-normal text-ink/50">{r.profit !== null ? `${pounds(r.profit, 3)} profit` : ''}</span></span></li>)}</ul>
}
const Empty = ({ text }: { text: string }) => <p className="text-sm text-ink/55">{text}</p>
