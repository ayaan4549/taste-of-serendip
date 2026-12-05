import { useMemo, useState, type FormEvent } from 'react'
import { Plus, Search, Star, TrendingDown } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { analysePrice, chosenPrice, costForSale, costPerBase, costRecipe, latestBySupplier, PACK_UNITS, pounds, PURCHASE_UNITS, toBase, UNIT_FACTORS, type BaseUnit, type CostingData } from '@/lib/costing'
import { formatDate, toPence, toPounds } from '@/lib/format'
import { Field, Modal, useToast } from '../shared'
import { type Costing, type IngredientRow, type Supplier } from './data'

const bigUnit = (b: BaseUnit) => (b === 'g' ? 'kg' : b === 'ml' ? 'litre' : 'item')
const bigFactor = (b: BaseUnit) => (b === 'each' ? 1 : 1000)
const perBig = (cpb: number, b: BaseUnit) => `£${((cpb * bigFactor(b)) / 100).toFixed(2)}/${bigUnit(b)}`
const perBase = (cpb: number, b: BaseUnit) => `${cpb < 1 ? cpb.toFixed(4) : cpb.toFixed(2)}p/${b === 'each' ? 'item' : b}`

/** Recipes that use an ingredient directly or through sub-recipes. */
function recipesUsing(ingredientId: string, d: CostingData): string[] {
  const direct = new Set(d.lines.filter((l) => l.ingredient_id === ingredientId).map((l) => l.recipe_id))
  let grew = true
  while (grew) {
    grew = false
    for (const l of d.lines) if (l.sub_recipe_id && direct.has(l.sub_recipe_id) && !direct.has(l.recipe_id)) { direct.add(l.recipe_id); grew = true }
  }
  return [...direct]
}

/** After a new price: snapshot affected recipes, raise alerts (cost change over threshold, margins). */
async function recordImpact(c: Costing, ing: IngredientRow, newRow: Costing['prices'][number]) {
  const before = c.data
  const after: CostingData = { ...c.data, prices: [newRow, ...c.data.prices] }
  const affected = recipesUsing(ing.id, before)
  const snaps: Record<string, unknown>[] = []
  const alerts: Record<string, unknown>[] = []
  for (const rid of affected) {
    const r = c.recipes.find((x) => x.id === rid)!
    let b0, b1
    try { b0 = costRecipe(rid, before, c.settings); b1 = costRecipe(rid, after, c.settings) } catch { continue }
    if (b0.total === b1.total) continue
    snaps.push({ recipe_id: rid, recipe_version: r.version, reason: `Price change: ${ing.name}`, quantity: b1.quantity, total_cost_pence: b1.total, food_cost_pence: b1.foodCost, cost_per_unit_pence: b1.perUnit, breakdown: b1, settings: c.settings })
    const change = b0.total ? ((b1.total - b0.total) / b0.total) * 100 : 0
    if (Math.abs(change) >= c.settings.alert_threshold_pct) alerts.push({ kind: 'ingredient_price', ingredient_id: ing.id, recipe_id: rid, message: `${r.name}: cost ${change > 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% (${pounds(b0.total)} → ${pounds(b1.total)} per batch) after ${ing.name} price change.`, old_value: b0.total, new_value: b1.total })
    for (const l of c.links.filter((x) => x.recipe_id === rid)) {
      const t = c.targets.find((x) => x.type === l.target_type && x.id === l.target_id)
      if (!t || t.price === null) continue
      const cs = costForSale(l, 1, after, c.settings)
      const a = analysePrice(t.price, cs.cost, cs.food, c.settings, l.target_pct ?? undefined)
      if (a.status === 'below_cost' || a.status === 'below_min') alerts.push({ kind: a.status === 'below_cost' ? 'below_cost' : 'below_minimum', recipe_id: rid, target_type: l.target_type, target_id: l.target_id, message: `${t.name} at ${pounds(t.price)} is now ${a.status === 'below_cost' ? 'below cost' : 'below your minimum margin'} (cost ${pounds(cs.cost, 3)}).`, new_value: a.marginPct })
    }
  }
  if (snaps.length) await supabase.from('recipe_cost_snapshots').insert(snaps)
  if (alerts.length) await supabase.from('cost_alerts').insert(alerts)
  return { affected: affected.length, alerts: alerts.length }
}

export function IngredientsPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const toast = useToast()
  const rows = c.ingredients.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()))
  const sel = c.ingredients.find((i) => i.id === open)
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ingredients" className="input pl-9" /></div>
        <button onClick={() => setAdding(true)} className="btn-primary"><Plus className="h-4 w-4" />Add ingredient</button>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Ingredient</th><th className="p-3">Cost used</th><th className="p-3">Supplier used</th><th className="p-3">Suppliers</th><th className="p-3">Updated</th></tr></thead>
          <tbody>
            {rows.map((i) => {
              const p = chosenPrice(i, c.prices)
              const all = latestBySupplier(c.prices.filter((x) => x.ingredient_id === i.id))
              const cheaper = p && all[0] && all[0].id !== p.id
              return (
                <tr key={i.id} onClick={() => setOpen(i.id)} className="cursor-pointer border-b border-emerald-900/5 hover:bg-cream-100">
                  <td className="p-3 font-medium">{i.name}<span className="block text-xs text-ink/50">{i.category ?? ''}{i.is_sample ? ' · sample' : ''}</span></td>
                  <td className="p-3">{p ? <>{perBig(costPerBase(p), i.base_unit)}<span className="block text-xs text-ink/50">{perBase(costPerBase(p), i.base_unit)}</span></> : <span className="text-amber-700">No price yet</span>}</td>
                  <td className="p-3">{p?.supplier_id ? c.supplierName[p.supplier_id] : '–'}<span className="block text-xs text-ink/50">{i.costing_basis === 'cheapest' ? 'cheapest' : i.costing_basis === 'latest' ? 'latest price' : 'preferred supplier'}</span></td>
                  <td className="p-3">{all.length}{cheaper && <span className="chip ml-1 bg-emerald-50 text-emerald-800"><TrendingDown className="mr-0.5 h-3 w-3" />cheaper available</span>}</td>
                  <td className="p-3 text-xs">{p ? formatDate(p.effective_date) : '–'}</td>
                </tr>
              )
            })}
            {!rows.length && <tr><td colSpan={5} className="p-6 text-center text-ink/55">No ingredients yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {adding && <IngredientModal c={c} onClose={() => setAdding(false)} onSaved={async (id) => { setAdding(false); await reload(); setOpen(id) }} />}
      {sel && <IngredientDetail c={c} ing={sel} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {toast.node}
    </div>
  )
}

function IngredientModal({ c, ing, onClose, onSaved }: { c: Costing; ing?: IngredientRow; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({ name: ing?.name ?? '', category: ing?.category ?? '', base_unit: ing?.base_unit ?? 'g', density: ing?.density_g_per_ml?.toString() ?? '', costing_basis: ing?.costing_basis ?? 'preferred', preferred_supplier_id: ing?.preferred_supplier_id ?? '', notes: ing?.notes ?? '' })
  const [err, setErr] = useState<string | null>(null)
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(null)
    const row = { name: f.name.trim(), category: f.category.trim() || null, base_unit: f.base_unit, density_g_per_ml: f.density ? Number(f.density) : null, costing_basis: f.costing_basis, preferred_supplier_id: f.preferred_supplier_id || null, notes: f.notes.trim() || null }
    if (ing && ing.base_unit !== f.base_unit && c.prices.some((p) => p.ingredient_id === ing.id)) { setErr("The measuring unit can't change once prices are recorded. Create a new ingredient instead."); return }
    const r = ing ? await supabase.from('ingredients').update(row).eq('id', ing.id).select('id').single() : await supabase.from('ingredients').insert(row).select('id').single()
    if (r.error) { setErr(r.error.message.includes('ingredients_name_key') ? 'An ingredient with that name already exists.' : r.error.message); return }
    onSaved(r.data.id)
  }
  return (
    <Modal title={ing ? 'Edit ingredient' : 'Add ingredient'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Name"><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <Field label="Category (optional)"><input className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="e.g. Spices" /></Field>
        <Field label="Measure recipes in" hint="Costs are worked out per gram, ml or item."><select className="input" value={f.base_unit} onChange={(e) => setF({ ...f, base_unit: e.target.value as BaseUnit })}><option value="g">Weight (g / kg)</option><option value="ml">Volume (ml / litre)</option><option value="each">Count (each)</option></select></Field>
        <Field label="Density g per ml (optional)" hint="Only needed to switch between weight and volume, e.g. oil ≈ 0.92"><input className="input" inputMode="decimal" value={f.density} onChange={(e) => setF({ ...f, density: e.target.value })} /></Field>
        <Field label="Cost recipes using"><select className="input" value={f.costing_basis} onChange={(e) => setF({ ...f, costing_basis: e.target.value as IngredientRow['costing_basis'] })}><option value="preferred">Preferred supplier's latest price</option><option value="cheapest">Cheapest current supplier</option><option value="latest">Most recent price from anyone</option></select></Field>
        <Field label="Preferred supplier"><select className="input" value={f.preferred_supplier_id} onChange={(e) => setF({ ...f, preferred_supplier_id: e.target.value })}><option value="">None</option>{c.suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <div className="sm:col-span-2"><Field label="Notes"><textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        {err && <p className="text-sm text-chilli sm:col-span-2">{err}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={onClose} className="btn-ghost">Cancel</button><button className="btn-primary">Save</button></div>
      </form>
    </Modal>
  )
}

function IngredientDetail({ c, ing, onClose, reload, toast }: { c: Costing; ing: IngredientRow; onClose: () => void; reload: () => Promise<void>; toast: ReturnType<typeof useToast> }) {
  const [edit, setEdit] = useState(false)
  const rows = c.prices.filter((p) => p.ingredient_id === ing.id)
  const compare = latestBySupplier(rows) as typeof rows
  const used = chosenPrice(ing, c.prices)
  const usedIn = useMemo(() => recipesUsing(ing.id, c.data).map((id) => c.recipes.find((r) => r.id === id)?.name).filter(Boolean), [ing.id, c])
  const [f, setF] = useState({ supplier_id: ing.preferred_supplier_id ?? '', price: '', qty: '1', unit: ing.base_unit === 'each' ? 'each' : ing.base_unit === 'g' ? 'kg' : 'l', pack: '', code: '', date: new Date().toISOString().slice(0, 10), notes: '' })
  const [saving, setSaving] = useState(false)
  let preview: { base: number; cpb: number } | null = null, previewErr: string | null = null
  const pence = toPence(f.price)
  try { if (pence !== null && Number(f.qty) > 0) { const base = toBase(Number(f.qty), f.unit, ing.base_unit, { packContents: f.pack ? Number(f.pack) : null, density: ing.density_g_per_ml }); preview = { base, cpb: pence / base } } } catch (e) { previewErr = (e as Error).message }
  async function addPrice(e: FormEvent) {
    e.preventDefault()
    if (!preview || pence === null) return
    setSaving(true)
    const { data: u } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('ingredient_prices').insert({ ingredient_id: ing.id, supplier_id: f.supplier_id || null, purchase_price_pence: pence, purchase_qty: Number(f.qty), purchase_unit: f.unit, pack_contents: f.pack ? Number(f.pack) : null, base_qty: preview.base, product_code: f.code.trim() || null, effective_date: f.date, notes: f.notes.trim() || null, recorded_by_email: u.user?.email ?? null }).select('*').single()
    if (error) { setSaving(false); return toast.fail(error) }
    const row = { ...data, purchase_qty: Number(data.purchase_qty), pack_contents: data.pack_contents === null ? null : Number(data.pack_contents), base_qty: Number(data.base_qty) }
    const impact = await recordImpact(c, ing, row)
    toast.ok(`Price recorded. ${impact.affected} recipe(s) recalculated${impact.alerts ? `, ${impact.alerts} alert(s) raised` : ''}. Menu prices were not changed.`)
    setF({ ...f, price: '', code: '', notes: '' }); setSaving(false); await reload()
  }
  async function makePreferred(supplierId: string | null) {
    const { error } = await supabase.from('ingredients').update({ preferred_supplier_id: supplierId, costing_basis: 'preferred' }).eq('id', ing.id)
    if (error) return toast.fail(error)
    toast.ok('Preferred supplier updated'); await reload()
  }
  return (
    <Modal title={ing.name} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="chip bg-cream-200">Measured in {ing.base_unit}</span>
        <span className="chip bg-cream-200">Costing uses: {used ? `${perBig(costPerBase(used), ing.base_unit)} (${used.supplier_id ? c.supplierName[used.supplier_id] : 'no supplier'})` : 'no price'}</span>
        <button onClick={() => setEdit(true)} className="btn-ghost !px-2 !py-1 text-xs">Edit details</button>
      </div>
      <h3 className="mb-2 font-semibold text-emerald-900">Supplier price comparison (latest from each)</h3>
      {!compare.length ? <p className="mb-4 text-sm text-ink/55">No prices yet.</p> : (
        <table className="mb-5 w-full text-sm">
          <thead className="text-left text-xs uppercase text-ink/50"><tr><th className="py-1">Supplier</th><th>Pack</th><th>Price</th><th>Unit cost</th><th>vs cheapest</th><th>Date</th><th /></tr></thead>
          <tbody>{compare.map((p, idx) => {
            const diff = idx === 0 ? 0 : ((costPerBase(p) - costPerBase(compare[0])) / costPerBase(compare[0])) * 100
            return (
              <tr key={p.id} className={`border-t border-emerald-900/5 ${used?.id === p.id ? 'bg-emerald-50' : ''}`}>
                <td className="py-2">{p.supplier_id ? c.supplierName[p.supplier_id] : 'No supplier'}{ing.preferred_supplier_id === p.supplier_id && <Star className="ml-1 inline h-3.5 w-3.5 fill-gold-500 text-gold-500" />}{p.product_code && <span className="block text-xs text-ink/50">Code {p.product_code}</span>}</td>
                <td>{p.purchase_qty} {p.purchase_unit}{p.pack_contents ? ` (${p.pack_contents} ${ing.base_unit})` : ''}</td>
                <td>{pounds(p.purchase_price_pence)}</td>
                <td className="font-semibold">{perBig(costPerBase(p), ing.base_unit)}<span className="block text-xs font-normal text-ink/50">{perBase(costPerBase(p), ing.base_unit)}</span></td>
                <td>{idx === 0 ? <span className="chip bg-emerald-50 text-emerald-800">Cheapest</span> : `+${diff.toFixed(1)}%`}</td>
                <td className="text-xs">{formatDate(p.effective_date)}</td>
                <td>{p.supplier_id && ing.preferred_supplier_id !== p.supplier_id && <button onClick={() => makePreferred(p.supplier_id)} className="btn-ghost !px-2 !py-1 text-xs">Make preferred</button>}</td>
              </tr>
            )
          })}</tbody>
        </table>
      )}

      <h3 className="mb-2 font-semibold text-emerald-900">Record a new price</h3>
      <form onSubmit={addPrice} className="mb-2 grid gap-3 rounded-xl bg-cream-100 p-3 sm:grid-cols-4">
        <Field label="Supplier"><select className="input" value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">No supplier</option>{c.suppliers.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Price paid (£)"><input className="input" inputMode="decimal" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="8.00" /></Field>
        <Field label="Quantity bought"><input className="input" inputMode="decimal" required value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
        <Field label="Unit"><select className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>{PURCHASE_UNITS.map((u) => <option key={u} value={u}>{UNIT_FACTORS[u]?.label ?? u}</option>)}</select></Field>
        {(PACK_UNITS as readonly string[]).includes(f.unit) && <Field label={`One ${f.unit} contains (${ing.base_unit})`}><input className="input" inputMode="decimal" required value={f.pack} onChange={(e) => setF({ ...f, pack: e.target.value })} /></Field>}
        <Field label="Product code (optional)"><input className="input" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Price date"><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Notes (optional)"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex items-end sm:col-span-4">
          <p className="flex-1 text-sm">{preview ? <>= <strong>{perBig(preview.cpb, ing.base_unit)}</strong> · {perBase(preview.cpb, ing.base_unit)} <span className="text-ink/50">({pounds(pence!)} ÷ {preview.base} {ing.base_unit})</span></> : previewErr ? <span className="text-chilli">{previewErr}</span> : <span className="text-ink/50">Enter the price and pack size to see the cost per {ing.base_unit === 'each' ? 'item' : bigUnit(ing.base_unit)}.</span>}</p>
          <button disabled={saving || !preview} className="btn-primary">{saving ? 'Saving…' : 'Record price'}</button>
        </div>
      </form>
      <p className="mb-5 text-xs text-ink/55">Older prices are kept forever and never edited. Recipe costs update and are snapshotted; <strong>customer menu prices never change automatically</strong>.</p>

      <h3 className="mb-2 font-semibold text-emerald-900">Full price history</h3>
      <ul className="mb-4 max-h-56 divide-y divide-emerald-900/5 overflow-y-auto text-sm">{rows.map((p) => <li key={p.id} className="flex justify-between gap-2 py-1.5"><span>{formatDate(p.effective_date)} · {p.supplier_id ? c.supplierName[p.supplier_id] : 'No supplier'} · {pounds(p.purchase_price_pence)} for {p.purchase_qty} {p.purchase_unit}<span className="block text-xs text-ink/45">recorded by {p.recorded_by_email ?? '–'}</span></span><span className="font-medium">{perBig(costPerBase(p), ing.base_unit)}</span></li>)}</ul>
      <p className="text-sm text-ink/65">Used in: {usedIn.length ? usedIn.join(', ') : 'no recipes yet'}</p>
      {edit && <IngredientModal c={c} ing={ing} onClose={() => setEdit(false)} onSaved={async () => { setEdit(false); await reload() }} />}
    </Modal>
  )
}

export function SuppliersPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null)
  const toast = useToast()
  const count = (id: string) => new Set(c.prices.filter((p) => p.supplier_id === id).map((p) => p.ingredient_id)).size
  return (
    <div>
      <div className="mb-4 flex justify-end"><button onClick={() => setEdit('new')} className="btn-primary"><Plus className="h-4 w-4" />Add supplier</button></div>
      <div className="card overflow-x-auto">
        <table className="w-full text-sm"><thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Supplier</th><th className="p-3">Contact</th><th className="p-3">Ingredients priced</th><th className="p-3">Status</th></tr></thead>
          <tbody>{c.suppliers.map((s) => <tr key={s.id} onClick={() => setEdit(s)} className="cursor-pointer border-b border-emerald-900/5 hover:bg-cream-100"><td className="p-3 font-medium">{s.name}</td><td className="p-3">{[s.contact_name, s.phone, s.email].filter(Boolean).join(' · ') || '–'}</td><td className="p-3">{count(s.id)}</td><td className="p-3">{s.is_active ? 'Active' : 'Inactive'}</td></tr>)}
            {!c.suppliers.length && <tr><td colSpan={4} className="p-6 text-center text-ink/55">No suppliers yet.</td></tr>}</tbody>
        </table>
      </div>
      {edit && <SupplierModal s={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); toast.ok('Supplier saved'); await reload() }} />}
      {toast.node}
    </div>
  )
}

function SupplierModal({ s, onClose, onSaved }: { s: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ name: s?.name ?? '', contact_name: s?.contact_name ?? '', phone: s?.phone ?? '', email: s?.email ?? '', notes: s?.notes ?? '', is_active: s?.is_active ?? true })
  const [err, setErr] = useState<string | null>(null)
  async function save(e: FormEvent) {
    e.preventDefault()
    const row = { name: f.name.trim(), contact_name: f.contact_name.trim() || null, phone: f.phone.trim() || null, email: f.email.trim() || null, notes: f.notes.trim() || null, is_active: f.is_active }
    const r = s ? await supabase.from('suppliers').update(row).eq('id', s.id) : await supabase.from('suppliers').insert(row)
    if (r.error) return setErr(r.error.message.includes('suppliers_name_key') ? 'A supplier with that name already exists.' : r.error.message)
    onSaved()
  }
  return (
    <Modal title={s ? 'Edit supplier' : 'Add supplier'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Name"><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <Field label="Contact name"><input className="input" value={f.contact_name} onChange={(e) => setF({ ...f, contact_name: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Email"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Notes"><textarea className="input" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />Active (show when recording prices)</label>
        {err && <p className="text-sm text-chilli sm:col-span-2">{err}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2"><button type="button" onClick={onClose} className="btn-ghost">Cancel</button><button className="btn-primary">Save</button></div>
      </form>
    </Modal>
  )
}

export { toPounds }
