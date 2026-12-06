// Admin: per-feast choice groups, options, pricing and halal confirmation.
// Each feast is configured on its own; nothing here touches regular menu dishes or their prices.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, Pencil, Plus, ShieldCheck, Trash2, Wand2 } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { gbp, priceLabel, toPence, toPounds } from '@/lib/format'
import { FEAST_KIND_LABEL, HALAL_KINDS, type FeastConfig, type FeastGroup, type FeastOption, type FeastOptionKind, type MenuItem, type WeekendMenu } from '@/lib/types'
import { PORK_WORDS, groupsFor, missing, premiumTotal, type Selection } from '@/lib/feast'
import { FeastChoiceGroups } from '@/components/FeastChoices'
import { Field, Modal, Toggle } from './shared'
import type { Toast } from './MenuAdmin'

type Row = WeekendMenu & { menu_items: MenuItem }
interface DishLite { id: string; name: string; categories: { name: string } | null }

// Standard feast format: one curry and two vegetable dishes, all included in the price.
const CURRY_FORMAT = [
  { heading: 'Choose 1 Curry', help_text: null, min_choices: 1, max_choices: 1 },
  { heading: 'Choose 2 Vegetable Dishes', help_text: null, min_choices: 2, max_choices: 2 },
]
// Meat and poultry start hidden until a halal-verified supplier is confirmed.
const CURRY_OPTIONS: { name: string; kind: FeastOptionKind; is_available: boolean }[] = [
  { name: 'Chicken curry', kind: 'poultry', is_available: false },
  { name: 'Beef curry', kind: 'meat', is_available: false },
  { name: 'Fish curry', kind: 'fish', is_available: true },
]

/** Short summary for the feast card. */
export function useFeastSummary(menuItemIds: string[]) {
  const [groups, setGroups] = useState<FeastGroup[] | null>(null)
  const key = menuItemIds.join(',')
  const reload = useCallback(async () => {
    if (!menuItemIds.length) return setGroups([])
    const { data, error } = await supabase.from('feast_choice_groups').select('*, feast_choice_options(*)').in('menu_item_id', menuItemIds)
    setGroups(error ? null : (data ?? []) as FeastGroup[])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => { void reload() }, [reload])
  return { groups, reload }
}

export function FeastSummary({ row, groups }: { row: Row; groups: FeastGroup[] | null }) {
  if (groups === null) return <p className="text-xs text-amber-800">Choice set-up not available yet.</p>
  const mine = groups.filter((g) => g.menu_item_id === row.menu_item_id).sort((a, b) => a.sort_order - b.sort_order)
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
      {row.halal_confirmed_at ? <span className="chip bg-emerald-100 text-emerald-900"><ShieldCheck className="mr-1 h-3 w-3" />Halal confirmed</span> : <span className="chip bg-amber-100 text-amber-900">Halal not yet confirmed</span>}
      <span className="chip bg-cream-200 text-ink/70">{row.pricing_mode === 'per_person' ? `Per person: ${priceLabel(row.price_per_person_pence)}` : 'Priced per feast'}</span>
      {mine.length ? mine.map((g) => (
        <span key={g.id} className={`chip ${g.is_active ? 'bg-white ring-1 ring-emerald-900/10' : 'bg-ink/5 text-ink/50 line-through'}`}>
          {g.heading} · {g.feast_choice_options.filter((o) => o.is_available).length} option{g.feast_choice_options.length === 1 ? '' : 's'}
        </span>
      )) : <span className="text-ink/55">No choice groups yet: customers get the fixed dishes listed.</span>}
    </div>
  )
}

export function FeastChoicesEditor({ row, onClose, onChanged, toast }: { row: Row; onClose: () => void; onChanged: () => void; toast: Toast }) {
  const item = row.menu_items
  const [w, setW] = useState<Row>(row)
  const [groups, setGroups] = useState<FeastGroup[]>([])
  const [dishes, setDishes] = useState<DishLite[]>([])
  const [editGroup, setEditGroup] = useState<FeastGroup | 'new' | null>(null)
  const [editOption, setEditOption] = useState<{ group: FeastGroup; option: FeastOption | null; preset?: Partial<FeastOption> } | null>(null)
  const [tab, setTab] = useState<'choices' | 'pricing' | 'preview'>('choices')
  const variants = useMemo(() => [...item.item_variants].sort((a, b) => a.sort_order - b.sort_order), [item.item_variants])

  const load = useCallback(async () => {
    const [g, d, wm] = await Promise.all([
      supabase.from('feast_choice_groups').select('*, feast_choice_options(*)').eq('menu_item_id', item.id).order('sort_order'),
      supabase.from('menu_items').select('id, name, categories(name)').eq('hidden_from_menu', false).order('name'),
      supabase.from('weekend_menus').select('*').eq('id', row.id).single(),
    ])
    if (g.error) toast.fail(g.error)
    setGroups(((g.data ?? []) as FeastGroup[]).map((x) => ({ ...x, feast_choice_options: [...x.feast_choice_options].sort((a, b) => a.sort_order - b.sort_order) })))
    setDishes((d.data ?? []) as unknown as DishLite[])
    if (wm.data) setW((s) => ({ ...s, ...(wm.data as WeekendMenu) }))
    invalidate('feast')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, row.id])
  useEffect(() => { void load() }, [load])

  const changed = () => { void load(); onChanged() }

  async function addTemplate() {
    const dup = groups.filter((g) => CURRY_FORMAT.some((t) => t.heading.toLowerCase() === g.heading.toLowerCase()))
    if (dup.length) return toast.fail({ message: `This feast already has "${dup[0].heading}". Edit that group instead of adding another.` })
    const start = groups.length
    const { data, error } = await supabase.from('feast_choice_groups').insert(CURRY_FORMAT.map((t, i) => ({ ...t, menu_item_id: item.id, sort_order: start + i + 1 }))).select('id, heading')
    if (error) return toast.fail(error)
    const curry = (data ?? []).find((g) => g.heading === 'Choose 1 Curry')
    if (curry) {
      const { error: e2 } = await supabase.from('feast_choice_options').insert(CURRY_OPTIONS.map((o, i) => ({ ...o, group_id: curry.id, premium_pence: 0, halal_verified: false, sort_order: i + 1 })))
      if (e2) return toast.fail(e2)
    }
    toast.ok('Added "Choose 1 Curry" (chicken and beef stay hidden until you confirm halal suppliers) and an empty "Choose 2 Vegetable Dishes".'); changed()
  }

  async function moveGroup(g: FeastGroup, dir: -1 | 1) {
    const list = [...groups]; const i = list.findIndex((x) => x.id === g.id); const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    const res = await Promise.all(list.map((x, k) => supabase.from('feast_choice_groups').update({ sort_order: k + 1 }).eq('id', x.id)))
    const err = res.find((r) => r.error)?.error; if (err) return toast.fail(err)
    changed()
  }
  async function moveOption(g: FeastGroup, o: FeastOption, dir: -1 | 1) {
    const list = [...g.feast_choice_options]; const i = list.findIndex((x) => x.id === o.id); const j = i + dir
    if (j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    const res = await Promise.all(list.map((x, k) => supabase.from('feast_choice_options').update({ sort_order: k + 1 }).eq('id', x.id)))
    const err = res.find((r) => r.error)?.error; if (err) return toast.fail(err)
    changed()
  }
  async function toggleOption(o: FeastOption) {
    if (!o.is_available && HALAL_KINDS.includes(o.kind) && !o.halal_verified) return toast.fail({ message: `Tick "Halal-verified supplier confirmed" on ${o.name} before offering it.` })
    const { error } = await supabase.from('feast_choice_options').update({ is_available: !o.is_available }).eq('id', o.id)
    if (error) return toast.fail(error)
    toast.ok(o.is_available ? `${o.name} switched off: hidden from customers` : `${o.name} switched on: offered to customers`); changed()
  }
  async function removeGroup(g: FeastGroup) {
    if (!confirm(`Remove the group "${g.heading}" and its ${g.feast_choice_options.length} option(s) from ${item.name}? Past orders keep their recorded choices. You can switch the group off instead to hide it.`)) return
    const { error } = await supabase.from('feast_choice_groups').delete().eq('id', g.id)
    if (error) return toast.fail(error)
    toast.ok('Group removed'); changed()
  }
  async function removeOption(o: FeastOption) {
    if (!confirm(`Remove "${o.name}" from this group? Past orders keep their recorded choices. You can mark it sold out instead.`)) return
    const { error } = await supabase.from('feast_choice_options').delete().eq('id', o.id)
    if (error) return toast.fail(error)
    toast.ok('Option removed'); changed()
  }

  // Suggestions from existing size names such as "Individual · babath curry"
  const sizeSuggestions = useMemo(() => [...new Set(variants.map((v) => v.name.split('·')[1]?.trim()).filter((x): x is string => !!x))], [variants])

  const cfg: FeastConfig = {
    menu_item_id: item.id, pricing_mode: w.pricing_mode ?? 'per_feast', price_per_person_pence: w.price_per_person_pence ?? null,
    min_people: w.min_people ?? null, max_people: w.max_people ?? null, max_per_order: w.max_per_order ?? null,
    halal_confirmed: !!w.halal_confirmed_at, fixed_includes: w.fixed_includes?.length ? w.fixed_includes : null, groups: groups.filter((g) => g.is_active),
  }

  return (
    <Modal title={`${item.name}: choices & pricing`} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap gap-2 border-b border-emerald-900/10 pb-3">
        {(['choices', 'pricing', 'preview'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={tab === t ? 'btn-primary py-1.5' : 'btn-ghost py-1.5'}>
            {t === 'choices' ? 'Choice groups' : t === 'pricing' ? 'Pricing, sizes & halal' : <><Eye className="h-4 w-4" /> Customer preview</>}
          </button>
        ))}
      </div>

      {tab === 'choices' && (
        <div className="space-y-4">
          <p className="text-sm text-ink/65">These choices apply to <strong>{item.name}</strong> only. Add only the dishes you want offered in this feast. Regular menu dishes are never added automatically.</p>
          {!groups.length && (
            <div className="rounded-xl border border-dashed border-emerald-900/25 p-4 text-sm">
              <p className="mb-2">No choice groups yet. Customers currently get the fixed list of dishes.</p>
              <button onClick={addTemplate} className="btn-outline py-2"><Wand2 className="h-4 w-4" /> Add standard format (1 curry · 2 vegetable dishes)</button>
            </div>
          )}
          {groups.map((g, gi) => {
            const opts = g.feast_choice_options
            const live = opts.filter((o) => o.is_available && !(HALAL_KINDS.includes(o.kind) && !o.halal_verified))
            const short = g.is_active && live.length < g.min_choices
            return (
              <section key={g.id} className={`rounded-2xl border p-4 ${g.is_active ? 'border-emerald-900/15 bg-white' : 'border-ink/10 bg-ink/5'}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-emerald-900">{g.heading} {!g.is_active && <span className="chip ml-1 bg-ink/10 text-ink/60">Off</span>}</h3>
                    <p className="text-xs text-ink/60">
                      Customer picks {g.min_choices === g.max_choices ? `exactly ${g.max_choices}` : `${g.min_choices} to ${g.max_choices}`}
                      {g.allow_repeats ? ' · same dish can be picked more than once' : ''}
                      {' · '}{g.variant_ids?.length ? `Sizes: ${variants.filter((v) => g.variant_ids!.includes(v.id)).map((v) => v.name).join(', ')}` : 'All sizes'}
                    </p>
                    {short && <p className="mt-1 text-xs font-semibold text-amber-800">Needs at least {g.min_choices} offered option{g.min_choices === 1 ? '' : 's'} before customers can complete this feast.</p>}
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => moveGroup(g, -1)} disabled={gi === 0} className="btn-ghost !p-2" aria-label="Move up"><ArrowUp className="h-4 w-4" /></button>
                    <button onClick={() => moveGroup(g, 1)} disabled={gi === groups.length - 1} className="btn-ghost !p-2" aria-label="Move down"><ArrowDown className="h-4 w-4" /></button>
                    <button onClick={() => setEditGroup(g)} className="btn-ghost !p-2" aria-label="Edit group"><Pencil className="h-4 w-4" /></button>
                    <button onClick={() => removeGroup(g)} className="btn-ghost !p-2 text-chilli" aria-label="Remove group"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </div>
                <ul className="mt-3 divide-y divide-emerald-900/10">
                  {opts.map((o, oi) => {
                    const needsHalal = HALAL_KINDS.includes(o.kind) && !o.halal_verified
                    return (
                      <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <div>
                          <p className={o.is_available ? '' : 'text-ink/50 line-through'}>{o.name}{o.premium_pence > 0 && <span className="ml-2 font-semibold text-emerald-800">+{gbp(o.premium_pence)}</span>}</p>
                          <p className="text-xs text-ink/55">
                            {FEAST_KIND_LABEL[o.kind]}
                            {HALAL_KINDS.includes(o.kind) && (o.halal_verified ? ' · Halal-verified supplier ✓' : ' · Halal supplier not confirmed (hidden from customers)')}
                            {o.linked_menu_item_id && ` · Allergens from: ${dishes.find((d) => d.id === o.linked_menu_item_id)?.name ?? 'linked dish'}`}
                            {o.daily_limit ? ` · Max ${o.daily_limit} per day` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <button onClick={() => toggleOption(o)} className={`chip cursor-pointer ${o.is_available && !needsHalal ? 'bg-emerald-100 text-emerald-800' : 'bg-ink/10 text-ink/60'}`}>{needsHalal ? 'Hidden (halal not confirmed)' : o.is_available ? 'Offered' : 'Off (hidden)'}</button>
                          <button onClick={() => moveOption(g, o, -1)} disabled={oi === 0} className="btn-ghost !p-1.5" aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>
                          <button onClick={() => moveOption(g, o, 1)} disabled={oi === opts.length - 1} className="btn-ghost !p-1.5" aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>
                          <button onClick={() => setEditOption({ group: g, option: o })} className="btn-ghost !p-1.5" aria-label="Edit option"><Pencil className="h-3.5 w-3.5" /></button>
                          <button onClick={() => removeOption(o)} className="btn-ghost !p-1.5 text-chilli" aria-label="Remove option"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </li>
                    )
                  })}
                  {!opts.length && <li className="py-2 text-sm text-ink/55">No options yet.</li>}
                </ul>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button onClick={() => setEditOption({ group: g, option: null })} className="btn-outline py-1.5 text-sm"><Plus className="h-4 w-4" /> Add option</button>
                  {sizeSuggestions.filter((n) => !opts.some((o) => o.name.toLowerCase() === n.toLowerCase())).map((n) => (
                    <button key={n} onClick={() => setEditOption({ group: g, option: null, preset: { name: n.charAt(0).toUpperCase() + n.slice(1), kind: 'meat' } })} className="chip cursor-pointer bg-cream-200 text-ink/75" title="Suggested from this feast's existing sizes">+ {n}</button>
                  ))}
                </div>
              </section>
            )
          })}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setEditGroup('new')} className="btn-primary"><Plus className="h-4 w-4" /> Add choice group</button>
            {groups.length > 0 && <button onClick={addTemplate} className="btn-ghost"><Wand2 className="h-4 w-4" /> Add standard curry &amp; vegetable groups</button>}
          </div>
        </div>
      )}

      {tab === 'pricing' && <PricingPanel row={w} item={item} onSaved={changed} toast={toast} />}

      {tab === 'preview' && <Preview item={item} cfg={cfg} />}

      {editGroup && <GroupEditor feastId={item.id} group={editGroup === 'new' ? null : editGroup} count={groups.length} variants={variants.filter((v) => v.is_available || editGroup !== 'new' && editGroup.variant_ids?.includes(v.id))} onClose={() => setEditGroup(null)} onSaved={() => { setEditGroup(null); changed() }} toast={toast} />}
      {editOption && <OptionEditor group={editOption.group} option={editOption.option} preset={editOption.preset} dishes={dishes} onClose={() => setEditOption(null)} onSaved={() => { setEditOption(null); changed() }} toast={toast} />}
    </Modal>
  )
}

function GroupEditor({ feastId, group, count, variants, onClose, onSaved, toast }: { feastId: string; group: FeastGroup | null; count: number; variants: MenuItem['item_variants']; onClose: () => void; onSaved: () => void; toast: Toast }) {
  const [f, setF] = useState({
    heading: group?.heading ?? '', help: group?.help_text ?? '', min: String(group?.min_choices ?? 1), max: String(group?.max_choices ?? 1),
    repeats: group?.allow_repeats ?? false, active: group?.is_active ?? true, sizes: group?.variant_ids ?? null as string[] | null,
  })
  const [busy, setBusy] = useState(false)
  async function save() {
    const min = Number(f.min), max = Number(f.max)
    if (!f.heading.trim()) return toast.fail({ message: 'Please give the group a heading, e.g. "Choose 2 Vegetable Dishes".' })
    if (!(Number.isInteger(min) && min >= 0 && min <= 20)) return toast.fail({ message: 'Minimum must be a whole number from 0 to 20.' })
    if (!(Number.isInteger(max) && max >= 1 && max <= 20)) return toast.fail({ message: 'Maximum must be a whole number from 1 to 20.' })
    if (min > max) return toast.fail({ message: 'Minimum can’t be more than maximum.' })
    if (f.sizes && !f.sizes.length) return toast.fail({ message: 'Choose at least one size, or select "All sizes".' })
    setBusy(true)
    const payload = { heading: f.heading.trim(), help_text: f.help.trim() || null, min_choices: min, max_choices: max, allow_repeats: f.repeats, is_active: f.active, variant_ids: f.sizes }
    const { error } = group
      ? await supabase.from('feast_choice_groups').update(payload).eq('id', group.id)
      : await supabase.from('feast_choice_groups').insert({ ...payload, menu_item_id: feastId, sort_order: count + 1 })
    setBusy(false)
    if (error) return toast.fail(error)
    toast.ok(group ? 'Group saved' : 'Group added'); onSaved()
  }
  return (
    <Modal title={group ? `Edit "${group.heading}"` : 'Add choice group'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Heading shown to customers" hint='E.g. "Choose 1 Main", "Choose 2 Vegetable Dishes", "Choose 1 Meat or Fish".'>
          <input className="input" maxLength={80} value={f.heading} onChange={(e) => setF({ ...f, heading: e.target.value })} />
        </Field>
        <Field label="Short note (optional)"><input className="input" maxLength={200} value={f.help} onChange={(e) => setF({ ...f, help: e.target.value })} placeholder="E.g. Rice or another base" /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Minimum to choose" hint="0 makes the group optional."><input className="input" inputMode="numeric" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Maximum to choose" hint='Same as minimum = "exactly".'><input className="input" inputMode="numeric" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value.replace(/\D/g, '') })} /></Field>
        </div>
        <Toggle checked={f.repeats} onChange={(v) => setF({ ...f, repeats: v })} label="Allow the same dish more than once" hint="E.g. two portions of dhal instead of two different vegetables." />
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Group switched on" hint="Switch off to hide it from customers without losing it." />
        {variants.length > 0 && (
          <div>
            <p className="label">Which sizes use this group?</p>
            <label className="flex items-center gap-2 text-sm"><input type="radio" checked={f.sizes === null} onChange={() => setF({ ...f, sizes: null })} /> All sizes</label>
            <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" checked={f.sizes !== null} onChange={() => setF({ ...f, sizes: f.sizes ?? [] })} /> Only selected sizes</label>
            {f.sizes !== null && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {variants.map((v) => (
                  <label key={v.id} className={`chip cursor-pointer border px-2.5 py-1 ${f.sizes!.includes(v.id) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}>
                    <input type="checkbox" className="sr-only" checked={f.sizes!.includes(v.id)} onChange={(e) => setF({ ...f, sizes: e.target.checked ? [...f.sizes!, v.id] : f.sizes!.filter((x) => x !== v.id) })} />{v.name}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-emerald-900/10 pt-4"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </Modal>
  )
}

function OptionEditor({ group, option, preset, dishes, onClose, onSaved, toast }: { group: FeastGroup; option: FeastOption | null; preset?: Partial<FeastOption>; dishes: DishLite[]; onClose: () => void; onSaved: () => void; toast: Toast }) {
  const o = option ?? preset ?? {}
  const [f, setF] = useState({
    name: o.name ?? '', description: o.description ?? '', kind: (o.kind ?? 'other') as FeastOptionKind, premium: toPounds(o.premium_pence ?? 0),
    link: o.linked_menu_item_id ?? '', halal: o.halal_verified ?? false, halalNote: o.halal_note ?? '', available: o.is_available ?? true, limit: o.daily_limit?.toString() ?? '',
  })
  const [busy, setBusy] = useState(false)
  const halalKind = HALAL_KINDS.includes(f.kind)
  const grouped = useMemo(() => {
    const m = new Map<string, DishLite[]>()
    for (const d of dishes) { const c = d.categories?.name ?? 'Other'; m.set(c, [...(m.get(c) ?? []), d]) }
    return [...m]
  }, [dishes])

  async function save() {
    if (!f.name.trim()) return toast.fail({ message: 'Please enter the dish name.' })
    if (PORK_WORDS.test(`${f.name} ${f.description}`)) return toast.fail({ message: 'All feasts are pork-free: this name or description mentions a pork product.' })
    const premium = f.premium.trim() ? toPence(f.premium) : 0
    if (premium === null || premium < 0) return toast.fail({ message: 'Extra charge must be an amount like 2.00, or 0.' })
    if (f.limit && !(Number(f.limit) >= 1)) return toast.fail({ message: 'Daily limit must be 1 or more, or blank.' })
    if (halalKind && f.available && !f.halal) return toast.fail({ message: 'Meat and poultry can only be offered once you confirm the supplier is halal-verified. Tick the box, or mark the option sold out for now.' })
    setBusy(true)
    const payload = {
      name: f.name.trim(), description: f.description.trim() || null, kind: f.kind, premium_pence: premium,
      linked_menu_item_id: f.link || null, halal_verified: halalKind ? f.halal : false, halal_note: halalKind ? f.halalNote.trim() || null : null,
      is_available: f.available, daily_limit: f.limit ? Math.floor(Number(f.limit)) : null,
    }
    const { error } = option
      ? await supabase.from('feast_choice_options').update(payload).eq('id', option.id)
      : await supabase.from('feast_choice_options').insert({ ...payload, group_id: group.id, sort_order: group.feast_choice_options.length + 1 })
    setBusy(false)
    if (error) return toast.fail(error)
    toast.ok(option ? 'Option saved' : 'Option added'); onSaved()
  }

  return (
    <Modal title={option ? `Edit ${option.name}` : `Add option to "${group.heading}"`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Dish name shown to customers"><input className="input" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="E.g. Parippu (dhal curry)" /></Field>
        <Field label="Short description (optional)"><input className="input" maxLength={200} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as FeastOptionKind })}>
              {(Object.keys(FEAST_KIND_LABEL) as FeastOptionKind[]).map((k) => <option key={k} value={k}>{FEAST_KIND_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Extra charge (£)" hint="0 if included in the feast price."><input className="input" inputMode="decimal" value={f.premium} onChange={(e) => setF({ ...f, premium: e.target.value })} /></Field>
        </div>
        {halalKind && (
          <div className="rounded-xl bg-emerald-50 p-3">
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.halal} onChange={(e) => setF({ ...f, halal: e.target.checked })} />
              <span><strong>Halal-verified supplier confirmed</strong><span className="block text-xs text-ink/60">Required before customers can choose this meat or poultry dish.</span></span></label>
            {f.halal && <div className="mt-2"><Field label="Supplier / certificate note (optional)"><input className="input" maxLength={200} value={f.halalNote} onChange={(e) => setF({ ...f, halalNote: e.target.value })} placeholder="E.g. Supplier name, HMC certificate" /></Field></div>}
          </div>
        )}
        <Field label="Link to a menu dish (optional)" hint="Only used to show that dish’s allergens and for costing. It does not add the dish to the feast or change its menu price.">
          <select className="input" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })}>
            <option value="">Not linked</option>
            {grouped.map(([cat, list]) => <optgroup key={cat} label={cat}>{list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Daily limit (optional)" hint="Portions per date. Blank = no limit."><input className="input" inputMode="numeric" value={f.limit} onChange={(e) => setF({ ...f, limit: e.target.value.replace(/\D/g, '') })} placeholder="No limit" /></Field>
          <div className="pt-6"><Toggle checked={f.available} onChange={(v) => setF({ ...f, available: v })} label="Offered to customers" hint="Off = hidden from customers." /></div>
        </div>
        <div className="flex justify-end gap-2 border-t border-emerald-900/10 pt-4"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </Modal>
  )
}

function PricingPanel({ row, item, onSaved, toast }: { row: Row; item: MenuItem; onSaved: () => void; toast: Toast }) {
  const all = [...item.item_variants].sort((a, b) => a.sort_order - b.sort_order)
  const variants = all.filter((v) => v.is_available)
  const retired = all.filter((v) => !v.is_available)
  const hasFixed = 'fixed_includes' in row
  const [fixed, setFixed] = useState((row.fixed_includes ?? []).join('\n'))
  const [f, setF] = useState({
    mode: row.pricing_mode ?? 'per_feast', pp: toPounds(row.price_per_person_pence ?? null), minP: row.min_people?.toString() ?? '', maxP: row.max_people?.toString() ?? '',
    maxOrder: row.max_per_order?.toString() ?? '',
    sizes: Object.fromEntries(variants.map((v) => [v.id, { price: toPounds(v.price_pence), serves: v.serves?.toString() ?? '' }])) as Record<string, { price: string; serves: string }>,
  })
  const [busy, setBusy] = useState(false)

  async function save() {
    const pp = f.pp.trim() ? toPence(f.pp) : null
    if (f.pp.trim() && pp === null) return toast.fail({ message: 'Price per person must be an amount like 12.50, or blank.' })
    if (f.minP && f.maxP && Number(f.minP) > Number(f.maxP)) return toast.fail({ message: 'Minimum people can’t be more than maximum.' })
    const sizeChanges: { id: string; name: string; old: number | null; price: number | null; serves: number | null; oldServes: number | null }[] = []
    for (const v of variants) {
      const s = f.sizes[v.id]
      const price = s.price.trim() ? toPence(s.price) : null
      if (s.price.trim() && price === null) return toast.fail({ message: `Price for ${v.name} must be an amount like 14.99, or blank.` })
      const serves = s.serves ? Math.floor(Number(s.serves)) : null
      if (price !== v.price_pence || serves !== (v.serves ?? null)) sizeChanges.push({ id: v.id, name: v.name, old: v.price_pence, price, serves, oldServes: v.serves ?? null })
    }
    const priceChanges = sizeChanges.filter((c) => c.price !== c.old)
    if (priceChanges.length && !confirm(`Change these prices for ${item.name}?\n\n${priceChanges.map((c) => `${c.name}: ${priceLabel(c.old)} → ${priceLabel(c.price)}`).join('\n')}\n\nThe old prices are kept in the price history.`)) return
    setBusy(true)
    const fixedList = fixed.split('\n').map((x) => x.trim()).filter(Boolean)
    const { error } = await supabase.from('weekend_menus').update({
      ...(hasFixed ? { fixed_includes: fixedList.length ? fixedList : null } : {}),
      pricing_mode: f.mode, price_per_person_pence: pp, min_people: f.minP ? Number(f.minP) : null, max_people: f.maxP ? Number(f.maxP) : null,
      max_per_order: f.maxOrder ? Number(f.maxOrder) : null,
    }).eq('id', row.id)
    if (error) { setBusy(false); return toast.fail(error) }
    for (const c of sizeChanges) {
      const { error: e } = await supabase.from('item_variants').update({ price_pence: c.price, serves: c.serves }).eq('id', c.id)
      if (e) { setBusy(false); return toast.fail(e) }
    }
    setBusy(false); invalidate('menu'); toast.ok('Pricing saved'); onSaved()
  }

  async function setHalal(on: boolean) {
    if (on && !confirm(`Confirm that ${item.name} is halal: no pork or pork-derived ingredients, and all meat and poultry come from halal-verified suppliers?\n\nCustomers will see a "Halal · no pork" badge.`)) return
    const { error } = await supabase.from('weekend_menus').update({ halal_confirmed_at: on ? new Date().toISOString() : null }).eq('id', row.id)
    if (error) return toast.fail(error)
    toast.ok(on ? 'Halal confirmed' : 'Halal confirmation removed'); onSaved()
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="label">How is this feast priced?</p>
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={f.mode === 'per_feast'} onChange={() => setF({ ...f, mode: 'per_feast' })} /> Per feast, using the sizes below</label>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" checked={f.mode === 'per_person'} onChange={() => setF({ ...f, mode: 'per_person' })} /> Per person (customer enters the number of people)</label>
      </div>
      {f.mode === 'per_person' ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Price per person (£)" hint="Blank = not yet priced (can’t be ordered)."><input className="input" inputMode="decimal" value={f.pp} onChange={(e) => setF({ ...f, pp: e.target.value })} placeholder="Not set" /></Field>
          <Field label="Minimum people"><input className="input" inputMode="numeric" value={f.minP} onChange={(e) => setF({ ...f, minP: e.target.value.replace(/\D/g, '') })} placeholder="1" /></Field>
          <Field label="Maximum people"><input className="input" inputMode="numeric" value={f.maxP} onChange={(e) => setF({ ...f, maxP: e.target.value.replace(/\D/g, '') })} placeholder="50" /></Field>
        </div>
      ) : null}
      <div>
        <p className="label">Sizes {f.mode === 'per_person' && <span className="font-normal text-ink/55">(prices not used in per-person mode)</span>}</p>
        {variants.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-ink/55"><tr><th className="py-1">Size</th><th>Price (£)</th><th>Serves</th></tr></thead>
            <tbody>{variants.map((v) => (
              <tr key={v.id} className="border-t border-emerald-900/10">
                <td className="py-2 pr-2">{v.name}</td>
                <td className="pr-2"><input className="input max-w-[120px]" inputMode="decimal" value={f.sizes[v.id].price} placeholder="Not set" disabled={f.mode === 'per_person'} onChange={(e) => setF({ ...f, sizes: { ...f.sizes, [v.id]: { ...f.sizes[v.id], price: e.target.value } } })} /></td>
                <td><input className="input max-w-[90px]" inputMode="numeric" value={f.sizes[v.id].serves} placeholder="–" onChange={(e) => setF({ ...f, sizes: { ...f.sizes, [v.id]: { ...f.sizes[v.id], serves: e.target.value.replace(/\D/g, '') } } })} /></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <p className="text-sm text-ink/60">No sizes. The feast uses its single price: {priceLabel(item.base_price_pence)} (edit with “Name, photo, dishes &amp; prices”).</p>}
        <p className="mt-1 text-xs text-ink/55">Feast prices are separate from regular menu prices. A blank price means the feast can’t be ordered yet.</p>
        {retired.length > 0 && (
          <p className="mt-2 text-xs text-ink/50">Retired sizes (hidden from customers, kept for order history): {retired.map((v) => v.name).join(' · ')}</p>
        )}
      </div>
      {hasFixed ? (
        <Field label="Included with every feast" hint="One per line. Fixed items only (e.g. rice, sambol, papadam, dessert). Curries and vegetables are chosen by the customer, so don’t list them here.">
          <textarea className="input" rows={4} value={fixed} onChange={(e) => setFixed(e.target.value)} placeholder={(item.includes ?? []).join('\n')} />
        </Field>
      ) : <p className="text-xs text-ink/55">“Included with every feast” can be edited here once the database update for fixed inclusions has been approved.</p>}
      <Field label="Maximum feasts per order (optional)" hint="Blank = no limit (up to 50)."><input className="input max-w-[200px]" inputMode="numeric" value={f.maxOrder} onChange={(e) => setF({ ...f, maxOrder: e.target.value.replace(/\D/g, '') })} placeholder="No limit" /></Field>
      <div className="flex justify-end"><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save pricing'}</button></div>

      <div className="rounded-2xl border border-emerald-900/15 bg-emerald-50/60 p-4">
        <h3 className="flex items-center gap-2 font-semibold text-emerald-900"><ShieldCheck className="h-5 w-5" /> Halal</h3>
        <p className="mt-1 text-sm text-ink/70">All feasts must be pork-free (pork-related names are blocked automatically), and meat or poultry options stay hidden until their supplier is marked halal-verified.</p>
        {row.halal_confirmed_at
          ? <p className="mt-2 text-sm">Confirmed on {new Date(row.halal_confirmed_at).toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })}. <button onClick={() => setHalal(false)} className="ml-2 underline">Remove confirmation</button></p>
          : <button onClick={() => setHalal(true)} className="btn-outline mt-2 py-2">Confirm this feast is halal</button>}
      </div>
    </div>
  )
}

function Preview({ item, cfg }: { item: MenuItem; cfg: FeastConfig }) {
  const variants = item.item_variants.filter((v) => v.is_available)
  const [variantId, setVariantId] = useState<string | null>(variants[0]?.id ?? null)
  const [sel, setSel] = useState<Selection>({})
  const groups = groupsFor(cfg, variantId)
  const todo = missing(groups, sel)
  const variant = variants.find((v) => v.id === variantId) ?? null
  const base = cfg.pricing_mode === 'per_person' ? cfg.price_per_person_pence : (variant ? variant.price_pence ?? item.base_price_pence : item.base_price_pence)
  return (
    <div className="mx-auto max-w-lg rounded-3xl bg-cream-50 p-5 ring-1 ring-emerald-900/10">
      <p className="mb-3 text-xs uppercase tracking-wide text-ink/50">Preview only: this is what customers will see. Nothing is ordered.</p>
      {cfg.fixed_includes && <div className="mb-4"><p className="text-xs font-semibold uppercase tracking-wide text-gold-700">Included with every feast</p><p className="text-sm text-ink/75">{cfg.fixed_includes.join(' · ')}</p></div>}
      {variants.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {variants.map((v) => <button key={v.id} onClick={() => setVariantId(v.id)} className={variantId === v.id ? 'btn-primary py-1.5' : 'btn-ghost py-1.5'}>{v.name}</button>)}
        </div>
      )}
      {groups.length ? <FeastChoiceGroups groups={groups} sel={sel} onChange={setSel} perPerson={cfg.pricing_mode === 'per_person'} /> : <p className="text-sm text-ink/60">No choice groups for this size.</p>}
      <div className="mt-4 border-t border-emerald-900/10 pt-3 text-sm">
        {todo.length ? <p className="text-amber-800">Add button stays off until: {todo.join(', ')}.</p> : <p className="text-emerald-800">Selection complete.</p>}
        <p className="mt-1 font-semibold">{base === null ? 'Price to be confirmed (can’t be ordered yet)' : `Price: ${gbp(base + premiumTotal(groups, sel))}${cfg.pricing_mode === 'per_person' ? ' per person' : ''}`}</p>
      </div>
    </div>
  )
}
