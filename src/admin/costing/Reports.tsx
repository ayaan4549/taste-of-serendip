import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Download, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { costPerBase, costRecipe, pounds, pct, roundP, type Breakdown } from '@/lib/costing'
import { formatDate, formatDateTime, londonToday, toPence, toPounds } from '@/lib/format'
import { Field, Modal, Toggle, useToast } from '../shared'
import { perUnitFmt, qtyFmt, StatusBadge, unitWord, type Costing, type SettingsRow } from './data'
import { dishRows } from './Costing'

const csv = (name: string, rows: (string | number | null)[][]) => {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' }))
  a.download = name; a.click()
}

// ------------------------------------------------------------- estimated vs actual
interface Run { id: string; recipe_id: string; produced_on: string; planned_qty: number; actual_qty: number | null; estimated: Breakdown; estimated_total_pence: number; estimated_food_pence: number; actual_ingredient_cost_pence: number | null; actual_labour_minutes: number | null; actual_other_cost_pence: number | null; notes: string | null }

export function ProductionPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const [params] = useSearchParams()
  const toast = useToast()
  const [runs, setRuns] = useState<Run[]>([])
  const [f, setF] = useState({ recipe_id: params.get('recipe') ?? c.recipes.find((r) => r.kind === 'dish')?.id ?? '', date: londonToday(), qty: '' })
  const [edit, setEdit] = useState<Run | null>(null)
  const load = () => void supabase.from('production_runs').select('*').order('produced_on', { ascending: false }).limit(100).then(({ data }) => setRuns(((data ?? []) as Run[]).map((r) => ({ ...r, planned_qty: Number(r.planned_qty), actual_qty: r.actual_qty === null ? null : Number(r.actual_qty), actual_labour_minutes: r.actual_labour_minutes === null ? null : Number(r.actual_labour_minutes) }))))
  useEffect(load, [])
  const r = c.recipes.find((x) => x.id === f.recipe_id)
  async function plan(e: FormEvent) {
    e.preventDefault()
    const qty = Number(f.qty || r?.yield_qty)
    let b: Breakdown
    try { b = costRecipe(f.recipe_id, c.data, c.settings, qty) } catch (err) { return toast.fail(err) }
    const { error } = await supabase.from('production_runs').insert({ recipe_id: f.recipe_id, produced_on: f.date, planned_qty: qty, estimated: b, estimated_total_pence: b.total, estimated_food_pence: b.foodCost })
    if (error) return toast.fail(error)
    toast.ok('Production run planned with today\'s estimated cost frozen'); setF({ ...f, qty: '' }); load(); void reload()
  }
  const rate = (rid: string) => c.recipes.find((x) => x.id === rid)?.labour_rate_pence ?? c.settings.labour_rate_pence
  const actualOf = (run: Run) => {
    if (run.actual_ingredient_cost_pence === null) return null
    const est = run.estimated
    const labour = run.actual_labour_minutes !== null && rate(run.recipe_id) !== null ? roundP((run.actual_labour_minutes / 60) * rate(run.recipe_id)!) : est.labour
    const other = run.actual_other_cost_pence ?? (est.packaging + est.energy + est.water + est.otherFixed + est.overhead)
    const total = run.actual_ingredient_cost_pence + labour + other
    const qty = run.actual_qty ?? run.planned_qty
    return { food: run.actual_ingredient_cost_pence, labour, other, total, qty, perUnit: qty > 0 ? total / qty : null }
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink/65">Plan a cook to freeze the estimated cost, then record what you actually spent and produced. The comparison shows where your recipe costs need adjusting.</p>
      <form onSubmit={plan} className="card grid gap-3 p-4 sm:grid-cols-4">
        <div className="sm:col-span-2"><Field label="Recipe"><select className="input" value={f.recipe_id} onChange={(e) => setF({ ...f, recipe_id: e.target.value })}>{c.recipes.filter((x) => x.kind === 'dish').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field></div>
        <Field label="Date"><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={`Planned quantity (${r ? unitWord(r.yield_unit) : ''})`}><input className="input" type="number" min={0} step="any" value={f.qty} placeholder={r ? String(r.yield_qty) : ''} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <div className="sm:col-span-4"><button className="btn-primary"><Plus className="h-4 w-4" />Plan production run</button></div>
      </form>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Run</th><th className="p-3">Quantity</th><th className="p-3">Food: est / actual</th><th className="p-3">Labour: est / actual</th><th className="p-3">Total: est / actual</th><th className="p-3">Per unit: est / actual</th><th className="p-3">Variance</th><th /></tr></thead>
          <tbody>
            {runs.map((run) => {
              const rec = c.recipes.find((x) => x.id === run.recipe_id)
              const a = actualOf(run)
              const estPer = run.estimated_total_pence / run.planned_qty
              const varPct = a?.perUnit != null ? ((a.perUnit - estPer) / estPer) * 100 : null
              return (
                <tr key={run.id} className="border-b border-emerald-900/5 align-top">
                  <td className="p-3 font-medium">{rec?.name}<span className="block text-xs text-ink/50">{formatDate(run.produced_on)}</span></td>
                  <td className="p-3">{qtyFmt(run.planned_qty)} planned{a && <span className="block text-xs">{qtyFmt(a.qty)} made</span>}</td>
                  <td className="p-3">{pounds(run.estimated_food_pence)} / {a ? pounds(a.food) : '–'}</td>
                  <td className="p-3">{pounds(run.estimated.labour)} / {a ? pounds(a.labour) : '–'}</td>
                  <td className="p-3">{pounds(run.estimated_total_pence)} / {a ? pounds(a.total) : '–'}</td>
                  <td className="p-3">{perUnitFmt(estPer)} / {a?.perUnit != null ? perUnitFmt(a.perUnit) : '–'}</td>
                  <td className={`p-3 font-semibold ${varPct === null ? '' : varPct > 0 ? 'text-chilli' : 'text-emerald-700'}`}>{varPct === null ? 'Add actuals' : `${varPct > 0 ? '+' : ''}${varPct.toFixed(1)}%`}</td>
                  <td className="p-3"><button onClick={() => setEdit(run)} className="btn-ghost !px-2 !py-1 text-xs">Record actuals</button></td>
                </tr>
              )
            })}
            {!runs.length && <tr><td colSpan={8} className="p-6 text-center text-ink/55">No production runs yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink/55">Actual labour uses the recipe's hourly rate. If you leave "other costs" empty, the estimated packaging, energy, water and overheads are used for the comparison.</p>
      {edit && <ActualsModal run={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); toast.ok('Actual costs saved') }} />}
      {toast.node}
    </div>
  )
}

function ActualsModal({ run, onClose, onSaved }: { run: Run; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ qty: run.actual_qty?.toString() ?? '', food: run.actual_ingredient_cost_pence !== null ? toPounds(run.actual_ingredient_cost_pence) : '', mins: run.actual_labour_minutes?.toString() ?? '', other: run.actual_other_cost_pence !== null ? toPounds(run.actual_other_cost_pence) : '', notes: run.notes ?? '' })
  const [err, setErr] = useState<string | null>(null)
  async function save() {
    const food = toPence(f.food)
    if (food === null) return setErr('Enter the actual ingredient spend.')
    const { error } = await supabase.from('production_runs').update({ actual_qty: f.qty ? Number(f.qty) : null, actual_ingredient_cost_pence: food, actual_labour_minutes: f.mins ? Number(f.mins) : null, actual_other_cost_pence: f.other ? toPence(f.other) : null, notes: f.notes || null, updated_at: new Date().toISOString() }).eq('id', run.id)
    if (error) return setErr(error.message)
    onSaved()
  }
  return (
    <Modal title="Record actual costs" onClose={onClose}>
      <p className="mb-3 text-sm text-ink/65">Estimate for {qtyFmt(run.planned_qty)}: food {pounds(run.estimated_food_pence)}, labour {pounds(run.estimated.labour)}, total {pounds(run.estimated_total_pence)}.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Quantity actually produced"><input className="input" type="number" min={0} step="any" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Actual ingredient spend (£)"><input className="input" inputMode="decimal" value={f.food} onChange={(e) => setF({ ...f, food: e.target.value })} /></Field>
        <Field label="Actual labour minutes"><input className="input" type="number" min={0} step="any" value={f.mins} onChange={(e) => setF({ ...f, mins: e.target.value })} /></Field>
        <Field label="Actual other costs (£, optional)" hint="Packaging, energy, etc."><input className="input" inputMode="decimal" value={f.other} onChange={(e) => setF({ ...f, other: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Notes"><textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
      </div>
      {err && <p className="mt-2 text-sm text-chilli">{err}</p>}
      <div className="mt-4 flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} className="btn-primary">Save actuals</button></div>
    </Modal>
  )
}

// ------------------------------------------------------------- reports
export function ReportsPage({ c }: { c: Costing }) {
  const rows = useMemo(() => dishRows(c), [c])
  const recipes = c.recipes.map((r) => { try { return { r, b: costRecipe(r.id, c.data, c.settings) } } catch { return { r, b: null } } })
  return (
    <div className="space-y-6">
      <section className="card overflow-x-auto">
        <div className="flex items-center justify-between p-4"><h2 className="font-display text-xl font-semibold text-emerald-900">Dish-by-dish profit</h2>
          <button onClick={() => csv(`dish-profit-${londonToday()}.csv`, [['Item', 'Recipe', 'Production cost (GBP)', 'Food cost (GBP)', 'Selling price (GBP)', 'Gross profit (GBP)', 'Margin %', 'Suggested (GBP)', 'Minimum (GBP)'], ...rows.map((r) => [r.name, r.recipe, (r.cost / 100).toFixed(4), (r.food / 100).toFixed(4), r.price === null ? '' : (r.price / 100).toFixed(2), r.profit === null ? '' : (r.profit / 100).toFixed(4), r.margin === null ? '' : r.margin.toFixed(1), r.suggested === null ? '' : (r.suggested / 100).toFixed(2), Number.isFinite(r.minimum) ? (r.minimum / 100).toFixed(2) : ''])])} className="btn-outline"><Download className="h-4 w-4" />CSV</button></div>
        <table className="w-full min-w-[820px] text-sm"><thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Item</th><th className="p-3">Production cost</th><th className="p-3">Selling price</th><th className="p-3">Gross profit</th><th className="p-3">Margin</th><th className="p-3">Status</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.linkId} className="border-b border-emerald-900/5"><td className="p-3">{r.name}<span className="block text-xs text-ink/50">{r.recipe}</span></td><td className="p-3">{perUnitFmt(r.cost)}</td><td className="p-3">{r.price !== null ? pounds(r.price) : '–'}</td><td className="p-3">{r.profit !== null ? pounds(r.profit, 3) : '–'}</td><td className="p-3 font-semibold">{pct(r.margin)}</td><td className="p-3">{r.status === 'no_price' ? <span className="chip bg-ink/10">No price</span> : <StatusBadge s={r.status} />}</td></tr>)}
            {!rows.length && <tr><td colSpan={6} className="p-6 text-center text-ink/55">Link dishes to recipes under <Link to="/admin/costing/prices" className="underline">Selling prices</Link>.</td></tr>}</tbody>
        </table>
      </section>
      <section className="card overflow-x-auto">
        <div className="flex items-center justify-between p-4"><h2 className="font-display text-xl font-semibold text-emerald-900">Recipe costs</h2>
          <button onClick={() => csv(`recipe-costs-${londonToday()}.csv`, [['Recipe', 'Type', 'Batch', 'Ingredients', 'Wastage', 'Food cost', 'Labour', 'Packaging', 'Energy', 'Water', 'Other', 'Overheads', 'Total', 'Per unit'], ...recipes.filter((x) => x.b).map(({ r, b }) => [r.name, r.kind, `${r.yield_qty} ${r.yield_unit}`, ...[b!.ingredientSubtotal, b!.wastage, b!.foodCost, b!.labour, b!.packaging, b!.energy, b!.water, b!.otherFixed, b!.overhead, b!.total].map((p) => (p / 100).toFixed(2)), (b!.perUnit / 100).toFixed(4)])])} className="btn-outline"><Download className="h-4 w-4" />CSV</button></div>
        <table className="w-full min-w-[900px] text-sm"><thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Recipe</th><th className="p-3">Batch</th><th className="p-3">Food</th><th className="p-3">Labour</th><th className="p-3">Packaging</th><th className="p-3">Energy/other</th><th className="p-3">Overheads</th><th className="p-3">Total</th><th className="p-3">Per unit</th></tr></thead>
          <tbody>{recipes.map(({ r, b }) => <tr key={r.id} className="border-b border-emerald-900/5"><td className="p-3"><Link to={`/admin/costing/recipes/${r.id}`} className="text-emerald-800 underline">{r.name}</Link></td><td className="p-3">{qtyFmt(r.yield_qty)} {unitWord(r.yield_unit, r.yield_qty)}</td>{b ? <><td className="p-3">{pounds(b.foodCost)}</td><td className="p-3">{pounds(b.labour)}</td><td className="p-3">{pounds(b.packaging)}</td><td className="p-3">{pounds(b.energy + b.water + b.otherFixed)}</td><td className="p-3">{pounds(b.overhead)}</td><td className="p-3 font-semibold">{pounds(b.total)}</td><td className="p-3">{perUnitFmt(b.perUnit)}</td></> : <td colSpan={7} className="p-3 text-chilli">Can't be costed</td>}</tr>)}</tbody>
        </table>
      </section>
    </div>
  )
}

// ------------------------------------------------------------- history
export function HistoryPage({ c }: { c: Costing }) {
  const [tab, setTab] = useState<'selling' | 'recipes' | 'ingredients' | 'quotes' | 'settings'>('selling')
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  useEffect(() => {
    const q = tab === 'selling' ? supabase.from('selling_price_history').select('*').order('changed_at', { ascending: false }).limit(300)
      : tab === 'recipes' ? supabase.from('recipe_cost_snapshots').select('id, recipe_id, recipe_version, reason, quantity, total_cost_pence, food_cost_pence, cost_per_unit_pence, created_at').order('created_at', { ascending: false }).limit(300)
      : tab === 'quotes' ? supabase.from('order_cost_snapshots').select('id, event, total_price_pence, total_cost_pence, profit_pence, margin_pct, uncosted_lines, created_at, orders(order_number, is_test)').order('created_at', { ascending: false }).limit(300)
      : tab === 'settings' ? supabase.from('costing_settings_history').select('*').order('changed_at', { ascending: false }).limit(100)
      : null
    if (!q) { setRows([]); return }
    void q.then(({ data }) => setRows((data ?? []) as Record<string, unknown>[]))
  }, [tab])
  const T = ({ k, l }: { k: typeof tab; l: string }) => <button onClick={() => setTab(k)} className={`chip px-3 py-1.5 ${tab === k ? 'bg-emerald-800 text-white' : 'bg-cream-200'}`}>{l}</button>
  const recipeName = (id: unknown) => c.recipes.find((r) => r.id === id)?.name ?? '–'
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2"><T k="selling" l="Selling prices" /><T k="recipes" l="Recipe costs" /><T k="ingredients" l="Ingredient prices" /><T k="quotes" l="Order & quote costs" /><T k="settings" l="Settings & VAT changes" /></div>
      <div className="card overflow-x-auto">
        {tab === 'selling' && <table className="w-full min-w-[760px] text-sm"><thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">When</th><th className="p-3">Item</th><th className="p-3">Old → new</th><th className="p-3">Cost / margin at the time</th><th className="p-3">How</th><th className="p-3">By</th></tr></thead><tbody>{rows.map((r) => <tr key={String(r.id)} className="border-b border-emerald-900/5"><td className="p-3">{formatDateTime(String(r.changed_at))}</td><td className="p-3">{String(r.target_name ?? '')}</td><td className="p-3">{r.old_price_pence === null ? '–' : pounds(Number(r.old_price_pence))} → {r.new_price_pence === null ? 'no price' : pounds(Number(r.new_price_pence))}</td><td className="p-3">{r.cost_per_sale_pence !== null ? `${perUnitFmt(Number(r.cost_per_sale_pence))} / ${pct(Number(r.margin_pct))}` : '–'}</td><td className="p-3">{({ baseline: 'Starting price', created: 'Item created', edit: 'Edited in menu', costing_apply: 'Applied from costing' } as Record<string, string>)[String(r.source)] ?? String(r.source)}</td><td className="p-3 text-xs">{String(r.changed_by_email ?? '–')}</td></tr>)}</tbody></table>}
        {tab === 'recipes' && <table className="w-full min-w-[760px] text-sm"><thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">When</th><th className="p-3">Recipe</th><th className="p-3">Version</th><th className="p-3">Reason</th><th className="p-3">Food</th><th className="p-3">Total</th><th className="p-3">Per unit</th></tr></thead><tbody>{rows.map((r) => <tr key={String(r.id)} className="border-b border-emerald-900/5"><td className="p-3">{formatDateTime(String(r.created_at))}</td><td className="p-3">{recipeName(r.recipe_id)}</td><td className="p-3">v{String(r.recipe_version)}</td><td className="p-3">{String(r.reason)}</td><td className="p-3">{pounds(Number(r.food_cost_pence))}</td><td className="p-3">{pounds(Number(r.total_cost_pence))}</td><td className="p-3">{perUnitFmt(Number(r.cost_per_unit_pence))}</td></tr>)}</tbody></table>}
        {tab === 'ingredients' && <table className="w-full min-w-[760px] text-sm"><thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Date</th><th className="p-3">Ingredient</th><th className="p-3">Supplier</th><th className="p-3">Bought</th><th className="p-3">Unit cost</th><th className="p-3">Recorded by</th></tr></thead><tbody>{c.prices.map((p) => { const ing = c.ingredients.find((i) => i.id === p.ingredient_id); return <tr key={p.id} className="border-b border-emerald-900/5"><td className="p-3">{formatDate(p.effective_date)}</td><td className="p-3">{ing?.name}</td><td className="p-3">{p.supplier_id ? c.supplierName[p.supplier_id] : '–'}</td><td className="p-3">{pounds(p.purchase_price_pence)} for {p.purchase_qty} {p.purchase_unit}</td><td className="p-3">{costPerBase(p).toFixed(4)}p/{ing?.base_unit}</td><td className="p-3 text-xs">{p.recorded_by_email ?? '–'}</td></tr> })}</tbody></table>}
        {tab === 'quotes' && <table className="w-full min-w-[760px] text-sm"><thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">When</th><th className="p-3">Order</th><th className="p-3">Event</th><th className="p-3">Price</th><th className="p-3">Cost</th><th className="p-3">Profit</th><th className="p-3">Margin</th></tr></thead><tbody>{rows.map((r) => { const o = r.orders as { order_number: string; is_test: boolean } | null; return <tr key={String(r.id)} className="border-b border-emerald-900/5"><td className="p-3">{formatDateTime(String(r.created_at))}</td><td className="p-3">{o?.order_number}{o?.is_test && <span className="chip ml-1 bg-sky-100 text-sky-800">TEST</span>}</td><td className="p-3">{String(r.event).replace('_', ' ')}</td><td className="p-3">{pounds(Number(r.total_price_pence))}</td><td className="p-3">{r.total_cost_pence === null ? '–' : pounds(Number(r.total_cost_pence))}{Number(r.uncosted_lines) > 0 && <span className="block text-xs text-amber-700">{String(r.uncosted_lines)} line(s) without a cost</span>}</td><td className="p-3">{r.profit_pence === null ? '–' : pounds(Number(r.profit_pence))}</td><td className="p-3">{r.margin_pct === null ? '–' : pct(Number(r.margin_pct))}</td></tr> })}</tbody></table>}
        {tab === 'settings' && <table className="w-full min-w-[760px] text-sm"><thead className="border-b text-left text-xs uppercase text-ink/50"><tr><th className="p-3">When</th><th className="p-3">By</th><th className="p-3">Settings after change</th></tr></thead><tbody>{rows.map((r) => { const s = r.settings as SettingsRow; return <tr key={String(r.id)} className="border-b border-emerald-900/5 align-top"><td className="p-3">{formatDateTime(String(r.changed_at))}</td><td className="p-3 text-xs">{String(r.changed_by_email ?? '–')}</td><td className="p-3 text-xs">Labour {s.labour_rate_pence === null ? 'not set' : pounds(s.labour_rate_pence) + '/h'} · overheads {s.overhead_pct}% · food cost target {s.target_food_cost_pct}% · margin target {s.target_margin_pct}% · minimum {s.min_margin_pct}% · VAT {s.vat_registered ? `registered at ${s.vat_rate_pct}% (prices ${s.prices_include_vat ? 'include' : 'exclude'} VAT${s.vat_effective_from ? `, from ${formatDate(s.vat_effective_from)}` : ''})` : 'not registered'}</td></tr> })}</tbody></table>}
        {tab !== 'ingredients' && !rows.length && <p className="p-6 text-center text-ink/55">Nothing recorded yet.</p>}
      </div>
    </div>
  )
}

// ------------------------------------------------------------- settings
export function CostingSettingsPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const toast = useToast()
  const [s, setS] = useState<SettingsRow>(c.settings)
  const set = (p: Partial<SettingsRow>) => setS({ ...s, ...p })
  const n = (k: keyof SettingsRow, min: number, max: number) => <input className="input" type="number" min={min} max={max} step="any" value={(s[k] as number) ?? ''} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<SettingsRow>)} />
  async function save() {
    if (s.target_food_cost_pct <= 0 || s.target_food_cost_pct >= 100 || s.target_margin_pct < 0 || s.target_margin_pct >= 100 || s.min_margin_pct < 0 || s.min_margin_pct >= 100) return toast.fail({ message: 'Percentages must be between 0 and 100.' })
    if (s.min_margin_pct > s.target_margin_pct) return toast.fail({ message: 'The minimum margin should not be higher than the target margin.' })
    const { error } = await supabase.from('costing_settings').update({
      labour_rate_pence: s.labour_rate_pence, overhead_pct: s.overhead_pct, target_food_cost_pct: s.target_food_cost_pct, target_margin_pct: s.target_margin_pct, min_margin_pct: s.min_margin_pct,
      round_to_pence: s.round_to_pence, alert_threshold_pct: s.alert_threshold_pct, vat_registered: s.vat_registered, vat_rate_pct: s.vat_rate_pct, prices_include_vat: s.prices_include_vat,
      vat_effective_from: s.vat_effective_from || null, vat_number: s.vat_number?.trim() || null, values_confirmed: s.values_confirmed,
    }).eq('id', 1)
    if (error) return toast.fail(error)
    toast.ok('Costing settings saved. The previous values are kept in Cost history.'); await reload()
  }
  return (
    <div className="max-w-3xl space-y-5">
      <section className="card p-5">
        <h2 className="font-display text-xl font-semibold text-emerald-900">Your costing defaults</h2>
        <p className="mb-3 text-sm text-ink/60">These are starting points that individual recipes and dishes can override. The values filled in to begin with are examples only, not rules: set the ones that fit your business.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Hourly labour rate (£)" hint="What a kitchen hour costs you, including any on-costs"><input className="input" inputMode="decimal" defaultValue={s.labour_rate_pence === null ? '' : toPounds(s.labour_rate_pence)} placeholder="Not set" onBlur={(e) => set({ labour_rate_pence: e.target.value === '' ? null : toPence(e.target.value) })} /></Field>
          <Field label="Default overheads (% of production subtotal)">{n('overhead_pct', 0, 99)}</Field>
          <Field label="Target food cost %" hint="Used by pricing method A">{n('target_food_cost_pct', 1, 99)}</Field>
          <Field label="Target gross profit margin %" hint="Used by pricing method B">{n('target_margin_pct', 0, 99)}</Field>
          <Field label="Minimum acceptable margin %" hint="Warnings appear below this (0 = warn only below cost)">{n('min_margin_pct', 0, 99)}</Field>
          <Field label="Round suggested prices up to"><select className="input" value={s.round_to_pence} onChange={(e) => set({ round_to_pence: Number(e.target.value) })}>{[1, 5, 10, 50, 100].map((p) => <option key={p} value={p}>{p === 100 ? '£1' : `${p}p`}</option>)}</select></Field>
          <Field label="Alert when a recipe cost changes by more than (%)">{n('alert_threshold_pct', 0, 100)}</Field>
        </div>
      </section>
      <section className="card p-5">
        <h2 className="font-display text-xl font-semibold text-emerald-900">VAT</h2>
        <p className="mb-2 text-sm text-ink/60">Set this to match your actual registration. Every saved cost snapshot records the VAT settings used, so a future change won't alter past figures.</p>
        <Toggle checked={s.vat_registered} onChange={(v) => set({ vat_registered: v })} label="VAT registered" hint="When on, profit and margins are worked out on prices excluding VAT" />
        {s.vat_registered && (
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Field label="VAT rate %" hint="Check the right rate for your food with HMRC or your accountant">{n('vat_rate_pct', 0, 99)}</Field>
            <Field label="Menu prices…"><select className="input" value={s.prices_include_vat ? 'inc' : 'exc'} onChange={(e) => set({ prices_include_vat: e.target.value === 'inc' })}><option value="inc">include VAT (what customers pay)</option><option value="exc">exclude VAT (VAT added on top)</option></select></Field>
            <Field label="Registered from (date)"><input className="input" type="date" value={s.vat_effective_from ?? ''} onChange={(e) => set({ vat_effective_from: e.target.value || null })} /></Field>
            <Field label="VAT number (optional)"><input className="input" value={s.vat_number ?? ''} onChange={(e) => set({ vat_number: e.target.value })} /></Field>
          </div>
        )}
        <p className="mt-2 text-xs text-ink/50">This is a calculation setting, not tax advice. Changing it never changes menu prices by itself.</p>
      </section>
      <section className="card p-5">
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={s.values_confirmed} onChange={(e) => set({ values_confirmed: e.target.checked })} className="mt-0.5" /><span><strong>I've reviewed these values</strong> and they reflect my business. (Removes the "starting examples" banner.)</span></label>
      </section>
      <div className="flex gap-2"><button onClick={save} className="btn-primary">Save settings</button><Link to="/admin/costing/history" className="btn-ghost">See previous settings</Link></div>
      {toast.node}
    </div>
  )
}
