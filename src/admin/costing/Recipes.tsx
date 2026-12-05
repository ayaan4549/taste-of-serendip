import { useMemo, useState } from 'react'
import { Link, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Camera, Copy, Plus, Scale, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { costRecipe, pounds, UNIT_FACTORS, type Breakdown, type CostingData, type Recipe, type RecipeLine } from '@/lib/costing'
import { toPence, toPounds } from '@/lib/format'
import { Field, useToast } from '../shared'
import { CalcPanel, perUnitFmt, qtyFmt, safeCost, unitWord, type Costing, type RecipeRow } from './data'

export function RecipesPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  return (
    <Routes>
      <Route index element={<RecipeList c={c} />} />
      <Route path=":id" element={<RecipeEditor c={c} reload={reload} />} />
    </Routes>
  )
}

function RecipeList({ c }: { c: Costing }) {
  const navigate = useNavigate()
  const group = (kind: 'dish' | 'sub_recipe') => c.recipes.filter((r) => r.kind === kind)
  return (
    <div className="space-y-6">
      <div className="flex justify-end gap-2"><button onClick={() => navigate('/admin/costing/recipes/new')} className="btn-primary"><Plus className="h-4 w-4" />New recipe</button></div>
      {(['dish', 'sub_recipe'] as const).map((k) => (
        <section key={k} className="card overflow-x-auto">
          <h2 className="px-4 pt-4 font-display text-xl font-semibold text-emerald-900">{k === 'dish' ? 'Dish recipes' : 'Sub-recipes (sauces, spice mixes, sambols)'}</h2>
          <table className="w-full min-w-[700px] text-sm">
            <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Recipe</th><th className="p-3">Batch makes</th><th className="p-3">Food cost</th><th className="p-3">Total cost</th><th className="p-3">Per unit</th><th className="p-3">Used by</th></tr></thead>
            <tbody>
              {group(k).map((r) => {
                const b = safeCost(r.id, c)
                const users = c.lines.filter((l) => l.sub_recipe_id === r.id).length + c.links.filter((l) => l.recipe_id === r.id).length
                return (
                  <tr key={r.id} onClick={() => navigate(`/admin/costing/recipes/${r.id}`)} className="cursor-pointer border-b border-emerald-900/5 hover:bg-cream-100">
                    <td className="p-3 font-medium">{r.name}{b && b.warnings.length > 0 && <span className="chip ml-1 bg-amber-100 text-amber-900">check</span>}</td>
                    <td className="p-3">{qtyFmt(r.yield_qty)} {unitWord(r.yield_unit, r.yield_qty)}</td>
                    <td className="p-3">{b ? pounds(b.foodCost) : '–'}</td>
                    <td className="p-3">{b ? pounds(b.total) : '–'}</td>
                    <td className="p-3 font-semibold">{b ? `${perUnitFmt(b.perUnit)} / ${unitWord(r.yield_unit, 1)}` : '–'}</td>
                    <td className="p-3">{users || '–'}</td>
                  </tr>
                )
              })}
              {!group(k).length && <tr><td colSpan={6} className="p-6 text-center text-ink/55">None yet.</td></tr>}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  )
}

type Draft = Omit<RecipeRow, 'id' | 'version' | 'updated_at'> & { id: string }
type DraftLine = RecipeLine & { key: string }
const BLANK: Draft = { id: 'draft', name: '', kind: 'dish', yield_qty: 10, yield_unit: 'portion', batch_label: null, wastage_pct: 0, labour_minutes: 0, labour_staff: 1, labour_rate_pence: null, packaging_per_unit_pence: 0, energy_per_batch_pence: 0, water_per_batch_pence: 0, other_fixed_per_batch_pence: 0, overhead_mode: 'percent', overhead_pct: null, overhead_fixed_pence: 0, scale_mode: 'proportional', instructions: null, notes: null, is_active: true, is_sample: false }
const key = () => Math.random().toString(36).slice(2)

function RecipeEditor({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const { id = 'new' } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const existing = c.recipes.find((r) => r.id === id)
  const [d, setD] = useState<Draft>(() => (existing ? { ...existing } : { ...BLANK }))
  const [lines, setLines] = useState<DraftLine[]>(() => c.lines.filter((l) => l.recipe_id === id).map((l) => ({ ...l, key: l.id })))
  const [scaleQty, setScaleQty] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const rid = existing?.id ?? 'draft'

  // Live costing uses the unsaved draft
  const draftData: CostingData = useMemo(() => ({
    ...c.data,
    recipes: [...c.data.recipes.filter((r) => r.id !== rid), { ...d, id: rid } as Recipe],
    lines: [...c.data.lines.filter((l) => l.recipe_id !== rid), ...lines.map((l) => ({ ...l, recipe_id: rid }))],
  }), [c.data, d, lines, rid])
  let b: Breakdown | null = null, err: string | null = null
  try { b = costRecipe(rid, draftData, c.settings) } catch (e) { err = (e as Error).message }
  const sq = Number(scaleQty)
  let scaled: Breakdown | null = null
  try { if (sq > 0) scaled = costRecipe(rid, draftData, c.settings, sq) } catch { scaled = null }

  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const setLine = (k: string, p: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...p } : l)))
  const subOptions = c.recipes.filter((r) => r.kind === 'sub_recipe' && r.id !== rid)
  const unitsFor = (l: DraftLine) => {
    if (l.sub_recipe_id) { const s = c.recipes.find((r) => r.id === l.sub_recipe_id); return s ? (['g', 'ml', 'each'].includes(s.yield_unit) ? Object.keys(UNIT_FACTORS).filter((u) => UNIT_FACTORS[u].base === s.yield_unit) : [s.yield_unit]) : [] }
    const ing = c.ingredients.find((i) => i.id === l.ingredient_id)
    if (!ing) return Object.keys(UNIT_FACTORS)
    return Object.keys(UNIT_FACTORS).filter((u) => UNIT_FACTORS[u].base === ing.base_unit || (ing.density_g_per_ml && UNIT_FACTORS[u].base !== 'each' && ing.base_unit !== 'each'))
  }

  async function save() {
    if (!d.name.trim()) return toast.fail({ message: 'Give the recipe a name.' })
    if (lines.some((l) => !(l.quantity > 0) || (!l.ingredient_id && !l.sub_recipe_id))) return toast.fail({ message: 'Every line needs an ingredient or sub-recipe and a quantity.' })
    setSaving(true)
    const { id: _id, ...row } = d
    try {
      let recipeId = existing?.id
      if (recipeId) { const { error } = await supabase.from('recipes').update(row).eq('id', recipeId); if (error) throw error }
      else { const { data, error } = await supabase.from('recipes').insert(row).select('id').single(); if (error) throw error; recipeId = data.id }
      const before = c.lines.filter((l) => l.recipe_id === recipeId)
      const keep = lines.filter((l) => before.some((x) => x.id === l.id))
      const gone = before.filter((x) => !lines.some((l) => l.id === x.id))
      if (gone.length) { const { error } = await supabase.from('recipe_lines').delete().in('id', gone.map((g) => g.id)); if (error) throw error }
      for (const [i, l] of lines.entries()) {
        const p = { recipe_id: recipeId, ingredient_id: l.ingredient_id, sub_recipe_id: l.sub_recipe_id, quantity: l.quantity, unit: l.unit, notes: l.notes ?? null, sort_order: i }
        const changed = keep.find((k) => k.id === l.id)
        const { error } = changed ? await supabase.from('recipe_lines').update(p).eq('id', l.id) : await supabase.from('recipe_lines').insert(p)
        if (error) throw error
      }
      if (b) await supabase.from('recipe_cost_snapshots').insert({ recipe_id: recipeId, recipe_version: (existing?.version ?? 0) + 1, reason: existing ? 'Recipe edited' : 'Recipe created', quantity: b.quantity, total_cost_pence: b.total, food_cost_pence: b.foodCost, cost_per_unit_pence: b.perUnit, breakdown: b, settings: c.settings })
      toast.ok('Recipe saved and cost snapshot recorded')
      await reload()
      if (!existing) navigate(`/admin/costing/recipes/${recipeId}`, { replace: true })
    } catch (e) { toast.fail(e) }
    setSaving(false)
  }

  async function duplicate() {
    if (!existing) return
    const { id: _i, ...row } = d
    const { data, error } = await supabase.from('recipes').insert({ ...row, name: `${d.name} (copy)`, is_sample: false }).select('id').single()
    if (error) return toast.fail(error)
    await supabase.from('recipe_lines').insert(lines.map((l, i) => ({ recipe_id: data.id, ingredient_id: l.ingredient_id, sub_recipe_id: l.sub_recipe_id, quantity: l.quantity, unit: l.unit, notes: l.notes ?? null, sort_order: i })))
    await reload(); navigate(`/admin/costing/recipes/${data.id}`)
  }

  const numIn = (v: number | null, onChange: (n: number | null) => void, opts: { nullable?: boolean; step?: string } = {}) => (
    <input className="input" type="number" min={0} step={opts.step ?? 'any'} value={v ?? ''} placeholder={opts.nullable ? 'Default' : undefined} onChange={(e) => onChange(e.target.value === '' ? (opts.nullable ? null : 0) : Number(e.target.value))} />
  )
  const penceIn = (v: number | null, onChange: (n: number | null) => void, nullable = false) => (
    <input className="input" inputMode="decimal" defaultValue={v === null ? '' : toPounds(v)} placeholder={nullable ? 'Default' : '0.00'} onBlur={(e) => { const p = e.target.value === '' ? null : toPence(e.target.value); onChange(p === null ? (nullable ? null : 0) : p) }} />
  )

  return (
    <div>
      <Link to="/admin/costing/recipes" className="mb-3 inline-flex items-center gap-1 text-sm text-emerald-800"><ArrowLeft className="h-4 w-4" />All recipes</Link>
      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <div className="space-y-5">
          <section className="card p-5">
            <div className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-4"><Field label="Recipe name"><input className="input" value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Fish cutlets" /></Field></div>
              <div className="sm:col-span-2"><Field label="Type"><select className="input" value={d.kind} onChange={(e) => set({ kind: e.target.value as Draft['kind'] })}><option value="dish">Dish recipe</option><option value="sub_recipe">Sub-recipe (used inside others)</option></select></Field></div>
              <div className="sm:col-span-2"><Field label="One batch makes"><input className="input" type="number" min={0} step="any" value={d.yield_qty} onChange={(e) => set({ yield_qty: Number(e.target.value) })} /></Field></div>
              <div className="sm:col-span-2"><Field label="Unit"><select className="input" value={d.yield_unit} onChange={(e) => set({ yield_unit: e.target.value as Draft['yield_unit'] })}>{['portion', 'piece', 'tray', 'platter', 'g', 'ml', 'each'].map((u) => <option key={u} value={u}>{unitWord(u)}</option>)}</select></Field></div>
              <div className="sm:col-span-2"><Field label="Cooking yield & wastage (%)" hint="Share of food lost or unusable"><input className="input" type="number" min={0} max={90} step="any" value={d.wastage_pct} onChange={(e) => set({ wastage_pct: Number(e.target.value) })} /></Field></div>
            </div>
          </section>

          <section className="card p-5">
            <h3 className="mb-3 font-semibold text-emerald-900">Ingredients &amp; sub-recipes</h3>
            <div className="space-y-2">
              {lines.map((l) => {
                const lr = b?.lines.find((x) => x.id === l.id || x.id === l.key)
                return (
                  <div key={l.key} className="grid gap-2 rounded-lg border border-emerald-900/10 p-2 sm:grid-cols-12">
                    <select className="input py-2 sm:col-span-5" aria-label="Ingredient or sub-recipe" value={l.sub_recipe_id ? `s:${l.sub_recipe_id}` : l.ingredient_id ? `i:${l.ingredient_id}` : ''} onChange={(e) => {
                      const [t, v] = e.target.value.split(':')
                      const ing = c.ingredients.find((i) => i.id === v); const sub = c.recipes.find((r) => r.id === v)
                      setLine(l.key, t === 's' ? { sub_recipe_id: v, ingredient_id: null, unit: sub?.yield_unit === 'g' || sub?.yield_unit === 'ml' || sub?.yield_unit === 'each' ? sub.yield_unit : sub?.yield_unit ?? 'g' } : { ingredient_id: v, sub_recipe_id: null, unit: ing?.base_unit ?? 'g' })
                    }}>
                      <option value="">Choose…</option>
                      <optgroup label="Ingredients">{c.ingredients.filter((i) => i.is_active).map((i) => <option key={i.id} value={`i:${i.id}`}>{i.name}</option>)}</optgroup>
                      {subOptions.length > 0 && <optgroup label="Sub-recipes">{subOptions.map((r) => <option key={r.id} value={`s:${r.id}`}>{r.name}</option>)}</optgroup>}
                    </select>
                    <input className="input py-2 sm:col-span-2" type="number" min={0} step="any" aria-label="Quantity" value={l.quantity || ''} onChange={(e) => setLine(l.key, { quantity: Number(e.target.value) })} />
                    <select className="input py-2 sm:col-span-2" aria-label="Unit" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })}>{unitsFor(l).map((u) => <option key={u} value={u}>{UNIT_FACTORS[u]?.label ?? unitWord(u)}</option>)}</select>
                    <span className={`self-center text-right text-sm tabular-nums sm:col-span-2 ${lr?.error ? 'text-chilli' : ''}`} title={lr?.error}>{lr ? (lr.error ? '⚠' : pounds(lr.cost)) : ''}</span>
                    <button onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="btn-ghost !px-2 sm:col-span-1" aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
                  </div>
                )
              })}
            </div>
            <button onClick={() => setLines((ls) => [...ls, { key: key(), id: key(), recipe_id: rid, ingredient_id: null, sub_recipe_id: null, quantity: 0, unit: 'g', sort_order: ls.length }])} className="btn-outline mt-3 py-2"><Plus className="h-4 w-4" />Add line</button>
            {!c.ingredients.length && <p className="mt-2 text-sm text-ink/55">Add ingredients first under the Ingredients tab.</p>}
          </section>

          <section className="card p-5">
            <h3 className="mb-3 font-semibold text-emerald-900">Production costs for one batch</h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Labour minutes (prep + cooking)">{numIn(d.labour_minutes, (n) => set({ labour_minutes: n ?? 0 }))}</Field>
              <Field label="Number of staff">{numIn(d.labour_staff, (n) => set({ labour_staff: n || 1 }))}</Field>
              <Field label="Hourly rate (£)" hint={`Empty = your default (${c.settings.labour_rate_pence === null ? 'not set' : pounds(c.settings.labour_rate_pence)})`}>{penceIn(d.labour_rate_pence, (n) => set({ labour_rate_pence: n }), true)}</Field>
              <Field label={`Packaging per ${unitWord(d.yield_unit, 1)} (£)`}>{penceIn(d.packaging_per_unit_pence, (n) => set({ packaging_per_unit_pence: n ?? 0 }))}</Field>
              <Field label="Gas & electricity per batch (£)">{penceIn(d.energy_per_batch_pence, (n) => set({ energy_per_batch_pence: n ?? 0 }))}</Field>
              <Field label="Water per batch (£)">{penceIn(d.water_per_batch_pence, (n) => set({ water_per_batch_pence: n ?? 0 }))}</Field>
              <Field label="Other production costs per batch (£)">{penceIn(d.other_fixed_per_batch_pence, (n) => set({ other_fixed_per_batch_pence: n ?? 0 }))}</Field>
              <Field label="Overheads"><select className="input" value={d.overhead_mode} onChange={(e) => set({ overhead_mode: e.target.value as Draft['overhead_mode'] })}><option value="percent">% of production subtotal</option><option value="fixed">Fixed amount per batch</option><option value="none">None</option></select></Field>
              {d.overhead_mode === 'percent' && <Field label="Overhead %" hint={`Empty = your default (${c.settings.overhead_pct}%)`}>{numIn(d.overhead_pct, (n) => set({ overhead_pct: n }), { nullable: true })}</Field>}
              {d.overhead_mode === 'fixed' && <Field label="Overheads per batch (£)">{penceIn(d.overhead_fixed_pence, (n) => set({ overhead_fixed_pence: n ?? 0 }))}</Field>}
              <Field label="When scaling, batch costs…" hint="Labour, energy, water, other, fixed overheads"><select className="input" value={d.scale_mode} onChange={(e) => set({ scale_mode: e.target.value as Draft['scale_mode'] })}><option value="proportional">Scale in proportion</option><option value="whole_batches">Count whole batches (rounded up)</option></select></Field>
            </div>
          </section>

          <section className="card p-5">
            <Field label="Preparation instructions"><textarea className="input" rows={4} value={d.instructions ?? ''} onChange={(e) => set({ instructions: e.target.value || null })} /></Field>
          </section>

          <div className="flex flex-wrap gap-2">
            <button disabled={saving} onClick={save} className="btn-primary">{saving ? 'Saving…' : 'Save recipe'}</button>
            {existing && <button onClick={duplicate} className="btn-outline"><Copy className="h-4 w-4" />Duplicate</button>}
            {existing && <Link to={`/admin/costing/production?recipe=${existing.id}`} className="btn-ghost">Log a production run</Link>}
          </div>
        </div>

        <aside className="space-y-5">
          <section className="card p-5 xl:sticky xl:top-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-emerald-900"><Camera className="h-4 w-4" />Cost of one batch ({qtyFmt(d.yield_qty)} {unitWord(d.yield_unit, d.yield_qty)})</h3>
            {err ? <p className="text-sm text-chilli">{err}</p> : b && <CalcPanel b={b} />}
          </section>
          <section className="card p-5">
            <h3 className="mb-2 flex items-center gap-2 font-semibold text-emerald-900"><Scale className="h-4 w-4" />Scale this recipe</h3>
            <div className="mb-3 flex flex-wrap gap-2">
              {[2, 4].map((m) => <button key={m} onClick={() => setScaleQty(String(d.yield_qty * m))} className="chip bg-cream-200 px-3 py-1.5">×{m} ({qtyFmt(d.yield_qty * m)})</button>)}
              {[100, 200].filter((n) => n !== d.yield_qty * 2 && n !== d.yield_qty * 4).map((n) => <button key={n} onClick={() => setScaleQty(String(n))} className="chip bg-cream-200 px-3 py-1.5">{n}</button>)}
              <input className="input w-28 py-1.5" type="number" min={0} step="any" value={scaleQty} onChange={(e) => setScaleQty(e.target.value)} placeholder="Custom" aria-label="Custom quantity" />
            </div>
            {scaled ? (
              <>
                <p className="mb-2 text-sm">For <strong>{qtyFmt(scaled.quantity)} {unitWord(d.yield_unit, scaled.quantity)}</strong> ({qtyFmt(scaled.scale)}× the recipe{d.scale_mode === 'whole_batches' ? `, ${scaled.batches} whole batch${scaled.batches === 1 ? '' : 'es'} of work` : ''}):</p>
                <table className="mb-3 w-full text-xs"><thead className="text-left text-ink/50"><tr><th>Ingredient</th><th>Quantity</th><th className="text-right">Cost</th></tr></thead>
                  <tbody>{scaled.lines.map((l) => <tr key={l.id} className="border-t border-emerald-900/5"><td className="py-1">{l.name}</td><td>{qtyFmt(l.quantity)} {l.unit}</td><td className="text-right">{pounds(l.cost)}</td></tr>)}</tbody>
                </table>
                <CalcPanel b={scaled} compact />
              </>
            ) : <p className="text-sm text-ink/55">Choose a quantity to see the ingredients and costs needed.</p>}
          </section>
        </aside>
      </div>
      {toast.node}
    </div>
  )
}
