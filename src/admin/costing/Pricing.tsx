import { useMemo, useState } from 'react'
import { AlertTriangle, Link2, Plus, Trash2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { analysePrice, bulkTiers, unitSaleCost, pounds, pct, suggestPrices, vatFactor, type PriceLink } from '@/lib/costing'
import { toPence, toPounds } from '@/lib/format'
import { Field, Modal, useToast } from '../shared'
import { CalcPanel, perUnitFmt, StatusBadge, unitWord, type Costing, type PriceLinkRow } from './data'

const TYPE_LABEL = { menu_item: 'Dish', variant: 'Option', bulk_option: 'Catering size' } as const

export function SellingPricesPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const toast = useToast()
  const linked = c.links.filter((l) => l.target_type !== 'bulk_option' || true)
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink/65">Link each dish, option or catering size to a recipe to see its cost, profit and suggested price. <strong>Nothing here changes your menu</strong> until you press "Apply to menu" and confirm.</p>
        <button onClick={() => setAdding(true)} className="btn-primary"><Link2 className="h-4 w-4" />Link a dish to a recipe</button>
      </div>
      {c.settings.vat_registered && <p className="mb-3 rounded-lg bg-cream-100 p-2 text-xs">VAT: {c.settings.prices_include_vat ? `menu prices include VAT at ${c.settings.vat_rate_pct}%, so profit and margin use the price excluding VAT.` : `menu prices exclude VAT (${c.settings.vat_rate_pct}% is added on top).`}</p>}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Item</th><th className="p-3">Recipe</th><th className="p-3">Cost per sale</th><th className="p-3">Menu price</th><th className="p-3">Profit</th><th className="p-3">Margin</th><th className="p-3">Markup</th><th className="p-3">Status</th></tr></thead>
          <tbody>
            {linked.map((l) => {
              const t = c.targets.find((x) => x.type === l.target_type && x.id === l.target_id)
              const r = c.recipes.find((x) => x.id === l.recipe_id)
              let cs: ReturnType<typeof unitSaleCost> | null = null
              try { cs = unitSaleCost(l, c.data, c.settings) } catch { cs = null }
              const a = t?.price !== null && t?.price !== undefined && cs ? analysePrice(t.price, cs.cost, cs.food, c.settings, l.target_pct ?? undefined) : null
              return (
                <tr key={l.id} onClick={() => setOpen(l.id)} className="cursor-pointer border-b border-emerald-900/5 hover:bg-cream-100">
                  <td className="p-3 font-medium">{t?.name ?? 'Missing item'}<span className="block text-xs text-ink/50">{TYPE_LABEL[l.target_type]}</span></td>
                  <td className="p-3">{r?.name ?? '–'}<span className="block text-xs text-ink/50">{l.units_per_sale} {unitWord(r?.yield_unit ?? '', l.units_per_sale)} per sale{l.extra_packaging_pence ? ` + ${pounds(l.extra_packaging_pence)} packaging` : ''}</span></td>
                  <td className="p-3">{cs ? perUnitFmt(cs.cost) : '–'}</td>
                  <td className="p-3">{t?.price !== null && t?.price !== undefined ? pounds(t.price) : <span className="text-amber-700">No price</span>}</td>
                  <td className="p-3">{a ? pounds(a.profit, 3) : '–'}</td>
                  <td className="p-3 font-semibold">{a ? pct(a.marginPct) : '–'}</td>
                  <td className="p-3 text-ink/60">{a ? pct(a.markupPct) : '–'}</td>
                  <td className="p-3">{a ? <StatusBadge s={a.status} /> : <span className="chip bg-ink/10">Needs a price</span>}</td>
                </tr>
              )
            })}
            {!linked.length && <tr><td colSpan={8} className="p-6 text-center text-ink/55">No dishes linked yet. Your sample recipes can be linked to a dish to try it; linking doesn't change any price.</td></tr>}
          </tbody>
        </table>
      </div>
      {adding && <LinkModal c={c} onClose={() => setAdding(false)} onSaved={async (id) => { setAdding(false); await reload(); setOpen(id) }} />}
      {open && c.links.find((l) => l.id === open) && <PriceEditor c={c} link={c.links.find((l) => l.id === open)!} onClose={() => setOpen(null)} reload={reload} toast={toast} />}
      {toast.node}
    </div>
  )
}

function LinkModal({ c, link, onClose, onSaved }: { c: Costing; link?: PriceLinkRow; onClose: () => void; onSaved: (id: string) => void }) {
  const free = c.targets.filter((t) => !c.links.some((l) => l.target_type === t.type && l.target_id === t.id) || (link && link.target_id === t.id))
  const [f, setF] = useState({ target: link ? `${link.target_type}:${link.target_id}` : '', recipe_id: link?.recipe_id ?? c.recipes.find((r) => r.kind === 'dish')?.id ?? '', units: String(link?.units_per_sale ?? 1), extra: toPounds(link?.extra_packaging_pence ?? 0) })
  const [err, setErr] = useState<string | null>(null)
  const r = c.recipes.find((x) => x.id === f.recipe_id)
  async function save() {
    const [type, id] = f.target.split(':')
    if (!type || !id || !f.recipe_id || !(Number(f.units) > 0)) return setErr('Choose the item, the recipe and how many recipe units are in one sale.')
    const row = { target_type: type, target_id: id, recipe_id: f.recipe_id, units_per_sale: Number(f.units), extra_packaging_pence: toPence(f.extra) ?? 0 }
    const res = link ? await supabase.from('price_links').update(row).eq('id', link.id).select('id').single() : await supabase.from('price_links').insert(row).select('id').single()
    if (res.error) return setErr(res.error.message)
    onSaved(res.data.id)
  }
  return (
    <Modal title={link ? 'Edit recipe link' : 'Link an item to a recipe'} onClose={onClose}>
      <div className="grid gap-3">
        <Field label="Dish, option or catering size"><select className="input" value={f.target} disabled={!!link} onChange={(e) => setF({ ...f, target: e.target.value })}><option value="">Choose…</option>{(['menu_item', 'variant', 'bulk_option'] as const).map((t) => <optgroup key={t} label={TYPE_LABEL[t] + 's'}>{free.filter((x) => x.type === t).map((x) => <option key={x.id} value={`${x.type}:${x.id}`}>{x.name}{x.price !== null ? ` (${pounds(x.price)})` : ''}</option>)}</optgroup>)}</select></Field>
        <Field label="Recipe"><select className="input" value={f.recipe_id} onChange={(e) => setF({ ...f, recipe_id: e.target.value })}>{c.recipes.filter((x) => x.kind === 'dish').map((x) => <option key={x.id} value={x.id}>{x.name} (makes {x.yield_qty} {unitWord(x.yield_unit, x.yield_qty)})</option>)}</select></Field>
        <Field label={`How many ${unitWord(r?.yield_unit ?? 'portion')} of this recipe are in one sale?`} hint="e.g. 1 portion; a large tray might be 15 portions; a 'box of 10' is 10 pieces"><input className="input" type="number" min={0} step="any" value={f.units} onChange={(e) => setF({ ...f, units: e.target.value })} /></Field>
        <Field label="Extra packaging per sale (£)" hint="e.g. a catering tray and lid"><input className="input" inputMode="decimal" value={f.extra} onChange={(e) => setF({ ...f, extra: e.target.value })} /></Field>
        {err && <p className="text-sm text-chilli">{err}</p>}
        <p className="text-xs text-ink/55">Linking only connects the costing. It does not change the menu price.</p>
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} className="btn-primary">Save link</button></div>
      </div>
    </Modal>
  )
}

function PriceEditor({ c, link, onClose, reload, toast }: { c: Costing; link: PriceLinkRow; onClose: () => void; reload: () => Promise<void>; toast: ReturnType<typeof useToast> }) {
  const t = c.targets.find((x) => x.type === link.target_type && x.id === link.target_id)
  const [method, setMethod] = useState(link.pricing_method)
  const [fc, setFc] = useState(String(link.pricing_method === 'food_cost' ? link.target_pct ?? c.settings.target_food_cost_pct : c.settings.target_food_cost_pct))
  const [mg, setMg] = useState(String(link.pricing_method === 'margin' ? link.target_pct ?? c.settings.target_margin_pct : c.settings.target_margin_pct))
  const [manual, setManual] = useState(link.manual_price_pence !== null ? toPounds(link.manual_price_pence) : t?.price !== null && t?.price !== undefined ? toPounds(t.price) : '')
  const [confirm, setConfirm] = useState(false)
  const [editLink, setEditLink] = useState(false)
  let cs: ReturnType<typeof unitSaleCost> | null = null, err: string | null = null
  try { cs = unitSaleCost(link, c.data, c.settings) } catch (e) { err = (e as Error).message }
  if (!cs) return <Modal title={t?.name ?? 'Item'} onClose={onClose}><p className="text-chilli">{err}</p></Modal>
  const sg = suggestPrices(cs.cost, cs.food, c.settings, { foodCostPct: Number(fc), marginPct: Number(mg) })
  const chosen = method === 'food_cost' ? sg.byFoodCost?.rounded ?? null : method === 'margin' ? sg.byMargin?.rounded ?? null : toPence(manual)
  const a = chosen !== null ? analysePrice(chosen, cs.cost, cs.food, c.settings, method === 'margin' ? Number(mg) : undefined) : null
  const current = t?.price ?? null
  const ca = current !== null ? analysePrice(current, cs.cost, cs.food, c.settings) : null
  const f = vatFactor(c.settings)

  async function saveSettings() {
    const { error } = await supabase.from('price_links').update({ pricing_method: method, target_pct: method === 'food_cost' ? Number(fc) : method === 'margin' ? Number(mg) : null, manual_price_pence: method === 'manual' ? toPence(manual) : null }).eq('id', link.id)
    if (error) return toast.fail(error)
    toast.ok('Pricing choice saved (menu unchanged)'); await reload()
  }
  async function apply() {
    if (chosen === null || !a) return
    const { error } = await supabase.rpc('apply_selling_price', { _target_type: link.target_type, _target_id: link.target_id, _price_pence: chosen, _cost: Math.round(cs!.cost * 10000) / 10000, _margin: a.marginPct ?? 0, _note: `Applied from Food Costing (${method === 'manual' ? 'manual price' : method === 'margin' ? `${mg}% margin` : `${fc}% food cost`})` })
    if (error) return toast.fail(error)
    await supabase.from('price_links').update({ pricing_method: method, target_pct: method === 'food_cost' ? Number(fc) : method === 'margin' ? Number(mg) : null, manual_price_pence: method === 'manual' ? chosen : null }).eq('id', link.id)
    setConfirm(false); toast.ok(`Menu price updated to ${pounds(chosen)}`); await reload()
  }
  async function unlink() {
    const { error } = await supabase.from('price_links').delete().eq('id', link.id)
    if (error) return toast.fail(error)
    onClose(); await reload()
  }

  return (
    <Modal title={t?.name ?? 'Item'} onClose={onClose} wide>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Cost per sale" value={perUnitFmt(cs.cost)} sub={`${link.units_per_sale} × ${perUnitFmt(cs.breakdown.perUnit)} (standard batch)${cs.extraPackaging ? ` + ${pounds(cs.extraPackaging)}` : ''}`} />
            <Stat label="Food cost per sale" value={perUnitFmt(cs.food)} />
            <Stat label="Break-even price" value={pounds(sg.breakEven)} sub={f > 1 ? 'incl. VAT' : undefined} />
            <Stat label={`Minimum price (${c.settings.min_margin_pct}% margin)`} value={Number.isFinite(sg.minimum) ? pounds(sg.minimum) : '–'} />
          </div>
          {ca && <p className="rounded-lg bg-cream-100 p-3">Current menu price <strong>{pounds(current!)}</strong>: profit {pounds(ca.profit, 3)}, margin {pct(ca.marginPct)}, markup {pct(ca.markupPct)}, food cost {pct(ca.foodCostPct)}. <StatusBadge s={ca.status} /></p>}

          <div className="space-y-3 rounded-xl border border-emerald-900/10 p-4">
            <label className={`flex items-start gap-3 rounded-lg p-2 ${method === 'food_cost' ? 'bg-emerald-50' : ''}`}><input type="radio" checked={method === 'food_cost'} onChange={() => setMethod('food_cost')} className="mt-1" />
              <span className="flex-1"><strong>A. Target food cost %</strong><span className="block text-xs text-ink/55">Price = food cost ÷ target food cost %. Ignores labour and overheads.</span>
                <span className="mt-2 flex flex-wrap items-center gap-2"><input className="input w-24 py-1.5" type="number" min={1} max={99} step="any" value={fc} onChange={(e) => setFc(e.target.value)} aria-label="Target food cost percent" />%
                  <span>→ {sg.byFoodCost ? <>{perUnitFmt(cs.food)} ÷ {fc}%{f > 1 ? ` × ${f}` : ''} = {pounds(sg.byFoodCost.raw, 3)} → <strong>{pounds(sg.byFoodCost.rounded)}</strong></> : '–'}</span></span></span></label>
            <label className={`flex items-start gap-3 rounded-lg p-2 ${method === 'margin' ? 'bg-emerald-50' : ''}`}><input type="radio" checked={method === 'margin'} onChange={() => setMethod('margin')} className="mt-1" />
              <span className="flex-1"><strong>B. Target gross profit margin</strong><span className="block text-xs text-ink/55">Price = total production cost ÷ (1 − margin). Margin is profit as a share of the price (not markup).</span>
                <span className="mt-2 flex flex-wrap items-center gap-2"><input className="input w-24 py-1.5" type="number" min={0} max={99} step="any" value={mg} onChange={(e) => setMg(e.target.value)} aria-label="Target margin percent" />%
                  <span>→ {sg.byMargin ? <>{perUnitFmt(cs.cost)} ÷ (1 − {mg}%){f > 1 ? ` × ${f}` : ''} = {pounds(sg.byMargin.raw, 3)} → <strong>{pounds(sg.byMargin.rounded)}</strong></> : '–'}</span></span></span></label>
            <label className={`flex items-start gap-3 rounded-lg p-2 ${method === 'manual' ? 'bg-emerald-50' : ''}`}><input type="radio" checked={method === 'manual'} onChange={() => setMethod('manual')} className="mt-1" />
              <span className="flex-1"><strong>Manual price</strong>
                <span className="mt-2 flex items-center gap-2">£<input className="input w-28 py-1.5" inputMode="decimal" value={manual} onChange={(e) => setManual(e.target.value)} aria-label="Manual price" /></span></span></label>
            <p className="text-xs text-ink/50">Suggested prices are rounded up to the nearest {c.settings.round_to_pence}p (change in Costing settings).</p>
          </div>

          {a && (
            <div className={`rounded-xl p-4 ${a.status === 'below_cost' ? 'bg-red-50' : a.status === 'below_min' ? 'bg-amber-50' : 'bg-emerald-50'}`}>
              <p className="font-semibold">At {pounds(a.price)}: profit {pounds(a.profit, 3)} per sale · margin {pct(a.marginPct)} · markup {pct(a.markupPct)} · food cost {pct(a.foodCostPct)}</p>
              {a.status === 'below_cost' && <p className="mt-1 flex items-center gap-1 font-semibold text-chilli"><AlertTriangle className="h-4 w-4" />Below production cost: you would lose {pounds(-a.profit, 3)} on every sale.</p>}
              {a.status === 'below_min' && <p className="mt-1 flex items-center gap-1 text-amber-900"><AlertTriangle className="h-4 w-4" />Below your minimum margin of {c.settings.min_margin_pct}%. Minimum profitable price: {pounds(sg.minimum)}.</p>}
              {a.status === 'below_target' && <p className="mt-1 text-sm">Profitable, but below the target margin.</p>}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button onClick={saveSettings} className="btn-outline">Save pricing choice</button>
            <button disabled={chosen === null || chosen === current} onClick={() => setConfirm(true)} className="btn-primary">Apply {chosen !== null ? pounds(chosen) : ''} to menu…</button>
            <button onClick={() => setEditLink(true)} className="btn-ghost">Edit link</button>
            <button onClick={unlink} className="btn-ghost text-chilli"><Trash2 className="h-4 w-4" />Unlink</button>
          </div>
        </div>
        <aside className="card p-4"><h3 className="mb-2 font-semibold text-emerald-900">Where the cost comes from</h3><CalcPanel b={cs.breakdown} compact /></aside>
      </div>
      {confirm && chosen !== null && a && (
        <Modal title="Change the menu price?" onClose={() => setConfirm(false)}>
          <p className="text-sm">This changes what customers pay for <strong>{t?.name}</strong> on the website, from <strong>{current !== null ? pounds(current) : 'no price'}</strong> to <strong>{pounds(chosen)}</strong>.</p>
          <p className="mt-2 text-sm">Margin at the new price: {pct(a.marginPct)}. The change is recorded in the price history with your name. Orders already placed keep their original prices.</p>
          {a.status === 'below_cost' && <p className="mt-2 font-semibold text-chilli">Warning: this price is below cost.</p>}
          <div className="mt-4 flex justify-end gap-2"><button onClick={() => setConfirm(false)} className="btn-ghost">Cancel</button><button onClick={apply} className="btn-primary">Yes, change the menu price</button></div>
        </Modal>
      )}
      {editLink && <LinkModal c={c} link={link} onClose={() => setEditLink(false)} onSaved={async () => { setEditLink(false); await reload() }} />}
    </Modal>
  )
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => <div className="rounded-lg bg-cream-100 p-2"><p className="text-xs text-ink/55">{label}</p><p className="text-lg font-semibold text-emerald-900">{value}</p>{sub && <p className="text-xs text-ink/45">{sub}</p>}</div>

const qtyFmt2 = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))
const DEFAULT_TIERS = [{ qty: 10, discountPct: 0 }, { qty: 25, discountPct: 0 }, { qty: 50, discountPct: 0 }, { qty: 100, discountPct: 0 }, { qty: 200, discountPct: 0 }]

export function BulkPricingPage({ c, reload }: { c: Costing; reload: () => Promise<void> }) {
  const toast = useToast()
  const options = [
    ...c.links.map((l) => ({ key: `link:${l.id}`, label: `${c.targets.find((t) => t.type === l.target_type && t.id === l.target_id)?.name ?? 'Item'} (linked)`, link: l as PriceLink & { bulk_tiers?: { qty: number; discountPct: number }[] } })),
    ...c.recipes.filter((r) => r.kind === 'dish').map((r) => ({ key: `recipe:${r.id}`, label: `${r.name}, per ${unitWord(r.yield_unit, 1)} (recipe only)`, link: { id: `r-${r.id}`, target_type: 'bulk_option' as const, target_id: r.id, recipe_id: r.id, units_per_sale: 1, extra_packaging_pence: 0, pricing_method: 'manual' as const, target_pct: null, manual_price_pence: null } })),
  ]
  const [sel, setSel] = useState(options[0]?.key ?? '')
  const opt = options.find((o) => o.key === sel)
  const target = opt && sel.startsWith('link:') ? c.targets.find((t) => t.type === opt.link.target_type && t.id === opt.link.target_id) : null
  const [unit, setUnit] = useState('')
  const [tiers, setTiers] = useState(DEFAULT_TIERS)
  const [lastSel, setLastSel] = useState('')
  if (sel !== lastSel && opt) {
    setLastSel(sel)
    const saved = (opt.link as { bulk_tiers?: { qty: number; discountPct: number }[] }).bulk_tiers
    setTiers(saved && saved.length ? saved : DEFAULT_TIERS)
    let start = target?.price ?? null
    if (start === null) { try { const cs = unitSaleCost(opt.link, c.data, c.settings); start = suggestPrices(cs.cost, cs.food, c.settings).byMargin?.rounded ?? null } catch { start = null } }
    setUnit(start !== null ? toPounds(start) : '')
  }
  const unitP = toPence(unit)
  const rows = useMemo(() => {
    if (!opt || unitP === null) return []
    try { return bulkTiers(opt.link, unitP, tiers.filter((t) => t.qty > 0), c.data, c.settings) } catch { return [] }
  }, [opt, unitP, tiers, c])
  const r = opt ? c.recipes.find((x) => x.id === opt.link.recipe_id) : null
  const one = opt ? (() => { try { return unitSaleCost(opt.link, c.data, c.settings) } catch { return null } })() : null

  async function saveTiers() {
    if (!opt || !sel.startsWith('link:')) return
    const { error } = await supabase.from('price_links').update({ bulk_tiers: tiers }).eq('id', opt.link.id)
    if (error) return toast.fail(error)
    toast.ok('Quantity tiers saved. They are your reference for quotes; menu prices are unchanged.'); await reload()
  }

  return (
    <div className="space-y-5">
      <div className="card grid gap-3 p-4 sm:grid-cols-3">
        <div className="sm:col-span-2"><Field label="Price which item?"><select className="input" value={sel} onChange={(e) => setSel(e.target.value)}>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></Field></div>
        <Field label={`Price per ${r ? unitWord(r.yield_unit, 1) : 'unit'} before discount (£)`}><input className="input" inputMode="decimal" value={unit} onChange={(e) => setUnit(e.target.value)} /></Field>
        {one && <p className="text-sm sm:col-span-3">Average cost per sale from a standard batch of {r ? `${r.yield_qty} ${unitWord(r.yield_unit, r.yield_qty)}` : ''}: <strong>{perUnitFmt(one.cost)}</strong>. Each quantity below is costed by scaling the recipe{r?.scale_mode === 'whole_batches' ? ' in whole batches (a small order still needs a full batch of work)' : ' in proportion'}.</p>}
      </div>
      {!options.length ? <p className="card p-6 text-ink/55">Create a recipe first.</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Quantity</th><th className="p-3">Discount %</th><th className="p-3">Price</th><th className="p-3">Cost</th><th className="p-3">Batches</th><th className="p-3">Profit</th><th className="p-3">Margin</th><th className="p-3">Minimum price</th><th className="p-3">Check</th><th /></tr></thead>
            <tbody>
              {tiers.map((t, i) => {
                const row = rows.find((x) => x.qty === t.qty && x.discountPct === t.discountPct)
                return (
                  <tr key={i} className="border-b border-emerald-900/5">
                    <td className="p-2"><input className="input w-24 py-1.5" type="number" min={1} value={t.qty} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, qty: Math.max(0, Math.floor(Number(e.target.value))) } : x)))} aria-label="Quantity" /></td>
                    <td className="p-2"><input className="input w-20 py-1.5" type="number" min={0} max={90} step="any" value={t.discountPct} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, discountPct: Number(e.target.value) } : x)))} aria-label="Discount percent" /></td>
                    <td className="p-3 font-semibold">{row ? pounds(row.price) : '–'}{row && t.discountPct > 0 && <span className="block text-xs font-normal text-ink/50">list {pounds(row.listPrice)}</span>}</td>
                    <td className="p-3">{row ? pounds(row.cost) : '–'}</td>
                    <td className="p-3 text-xs">{row ? qtyFmt2(row.batches) : '–'}</td>
                    <td className="p-3">{row ? pounds(row.analysis.profit) : '–'}</td>
                    <td className="p-3">{row ? pct(row.analysis.marginPct) : '–'}</td>
                    <td className="p-3">{row && Number.isFinite(row.minimum) ? pounds(row.minimum) : '–'}</td>
                    <td className="p-3">{row && <StatusBadge s={row.analysis.status} />}{row && row.price < row.minimum && <span className="mt-1 block text-xs text-chilli">{row.listPrice >= row.minimum ? `Max discount ≈ ${((1 - row.minimum / row.listPrice) * 100).toFixed(1)}%` : `Needs at least ${pounds(row.minimum)} for this quantity`}</span>}</td>
                    <td className="p-2"><button onClick={() => setTiers(tiers.filter((_, j) => j !== i))} className="btn-ghost !px-2" aria-label="Remove tier"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-2 p-3">
            <button onClick={() => setTiers([...tiers, { qty: 150, discountPct: 0 }])} className="btn-outline py-2"><Plus className="h-4 w-4" />Custom quantity</button>
            {sel.startsWith('link:') && <button onClick={saveTiers} className="btn-primary py-2">Save tiers for quotes</button>}
          </div>
        </div>
      )}
      <p className="text-xs text-ink/55">Minimum price = cost ÷ (1 − your minimum margin of {c.settings.min_margin_pct}%){vatFactor(c.settings) > 1 ? ' × VAT' : ''}. Event quotes show the same cost, suggestion and profit for every line in the quote builder before you send.</p>
      {toast.node}
    </div>
  )
}
