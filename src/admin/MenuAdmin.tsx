import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Pencil, Trash2, Upload, AlertTriangle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { priceLabel, toPence, toPounds } from '@/lib/format'
import { DAY_NAMES, DIETARY_OPTIONS, daysLabel, type Allergen, type Category, type MenuItem } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'

export const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

export default function MenuAdmin() {
  const [categories, setCategories] = useState<Category[]>([])
  const [items, setItems] = useState<MenuItem[]>([])
  const [allergens, setAllergens] = useState<Allergen[]>([])
  const [editing, setEditing] = useState<MenuItem | 'new' | null>(null)
  const [catEditing, setCatEditing] = useState<Category | 'new' | null>(null)
  const [setMenuIds, setSetMenuIds] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    const [c, i, a, w] = await Promise.all([
      supabase.from('categories').select('*').order('sort_order'),
      supabase.from('menu_items').select('*, item_variants(*), item_extras(*), item_allergens(*, allergens(name))').order('sort_order'),
      supabase.from('allergens').select('*').order('sort_order'),
      supabase.from('weekend_menus').select('menu_item_id'),
    ])
    setSetMenuIds((w.data ?? []).map((r) => r.menu_item_id as string))
    setCategories((c.data ?? []) as Category[])
    setItems((i.data ?? []) as MenuItem[])
    setAllergens((a.data ?? []) as Allergen[])
    invalidate('menu')
  }, [])
  useEffect(() => { void load() }, [load])

  async function toggleAvailable(item: MenuItem) {
    const { error } = await supabase.from('menu_items').update({ is_available: !item.is_available }).eq('id', item.id)
    if (error) return toast.fail(error)
    toast.ok(item.is_available ? `${item.name} marked unavailable` : `${item.name} is available`)
    void load()
  }

  const missingPrices = items.filter((i) => i.base_price_pence === null && !i.item_variants.some((v) => v.price_pence !== null)).length
  const unverified = items.filter((i) => !i.allergens_verified).length

  return (
    <div>
      <PageHeader title="Menu Management">
        <button onClick={() => setCatEditing('new')} className="btn-outline"><Plus className="h-4 w-4" /> Category</button>
        <button onClick={() => setEditing('new')} className="btn-primary"><Plus className="h-4 w-4" /> Add dish</button>
      </PageHeader>
      {(missingPrices > 0 || unverified > 0) && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-gold-500/40 bg-gold-300/20 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-gold-700" />
          <div>
            {missingPrices > 0 && <p><strong>{missingPrices} dishes</strong> still show “Price to be confirmed” and can't be ordered until you add a price.</p>}
            {unverified > 0 && <p><strong>{unverified} dishes</strong> have allergen information not yet verified. Customers will be asked to contact you before ordering.</p>}
          </div>
        </div>
      )}
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dishes" className="input mb-6 max-w-sm" aria-label="Search dishes" />
      {categories.map((c) => (
        <section key={c.id} className="mb-8">
          <div className="mb-2 flex items-center gap-2">
            <h2 className="font-display text-2xl font-semibold text-emerald-900">{c.name}</h2>
            {!c.is_active && <span className="chip bg-ink/10">Hidden</span>}
            <button onClick={() => setCatEditing(c)} className="rounded p-1 text-ink/50 hover:text-emerald-800" aria-label={`Edit ${c.name}`}><Pencil className="h-4 w-4" /></button>
          </div>
          <div className="card divide-y divide-emerald-900/5">
            {items.filter((i) => i.category_id === c.id && i.name.toLowerCase().includes(search.trim().toLowerCase())).map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 p-3">
                {i.image_url ? <img src={i.image_url} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <div className="pattern-bg h-12 w-12 rounded-lg" />}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{i.name} {i.is_featured && <span className="chip bg-gold-300/50 text-[10px]">Popular</span>}</p>
                  <p className="text-xs text-ink/60">
                    {i.item_variants.length ? `${i.item_variants.length} portion sizes` : priceLabel(i.base_price_pence)}
                    {' · '}{i.allergens_verified ? 'Allergens verified' : <span className="text-amber-700">Allergens not verified</span>}
                    {daysLabel(i.available_days) && <span className="text-gold-700">{' · '}{daysLabel(i.available_days)}</span>}
                  </p>
                  {setMenuIds.includes(i.id) && <Link to="/admin/weekend" className="text-xs font-medium text-emerald-800 underline">Weekend set menu: dates, cut-off and capacity are managed here</Link>}
                </div>
                <Toggle checked={i.is_available} onChange={() => toggleAvailable(i)} label="" />
                <button onClick={() => setEditing(i)} className="btn-outline py-2"><Pencil className="h-4 w-4" /> Edit</button>
              </div>
            ))}
            {!items.some((i) => i.category_id === c.id) && <p className="p-3 text-sm text-ink/50">No dishes yet.</p>}
          </div>
        </section>
      ))}
      {editing && <DishEditor setMenu={editing !== 'new' && setMenuIds.includes(editing.id)} item={editing === 'new' ? null : editing} categories={categories} allergens={allergens} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); toast.ok('Dish saved') }} toast={toast} />}
      {catEditing && <CategoryEditor cat={catEditing === 'new' ? null : catEditing} onClose={() => setCatEditing(null)} onSaved={() => { setCatEditing(null); void load(); toast.ok('Category saved') }} toast={toast} count={categories.length} />}
      {toast.node}
    </div>
  )
}

export type Toast = ReturnType<typeof useToast>

export function CategoryEditor({ cat, onClose, onSaved, toast, count }: { cat: Category | null; onClose: () => void; onSaved: () => void; toast: Toast; count: number }) {
  const [f, setF] = useState({ name: cat?.name ?? '', description: cat?.description ?? '', sort_order: cat?.sort_order ?? count + 1, is_active: cat?.is_active ?? true })
  async function save() {
    const payload = { ...f, description: f.description || null, slug: cat?.slug ?? slugify(f.name) }
    const { error } = cat ? await supabase.from('categories').update(payload).eq('id', cat.id) : await supabase.from('categories').insert(payload)
    if (error) return toast.fail(error)
    onSaved()
  }
  async function remove() {
    if (!cat || !confirm(`Delete category "${cat.name}"? This only works if it has no dishes.`)) return
    const { error } = await supabase.from('categories').delete().eq('id', cat.id)
    if (error) return toast.fail({ message: 'Move or delete the dishes in this category first.' })
    onSaved()
  }
  return (
    <Modal title={cat ? 'Edit category' : 'New category'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Description (optional)"><textarea className="input" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Display order"><input type="number" className="input" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Show on menu" />
        <div className="flex justify-between gap-2 pt-2">
          {cat ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}
          <button onClick={save} disabled={!f.name.trim()} className="btn-primary">Save</button>
        </div>
      </div>
    </Modal>
  )
}

interface VariantDraft { id?: string; name: string; price: string; is_default: boolean; is_available: boolean }
interface ExtraDraft { id?: string; name: string; price: string; kind: 'extra' | 'accompaniment'; max_quantity: number; is_available: boolean }

export function DishEditor({ item, categories, allergens, onClose, onSaved, toast, setMenu = false, defaultCategoryId, onCreated }: { item: MenuItem | null; categories: Category[]; allergens: Allergen[]; onClose: () => void; onSaved: () => void; toast: Toast; setMenu?: boolean; defaultCategoryId?: string; onCreated?: (id: string) => Promise<void> }) {
  const [f, setF] = useState({
    name: item?.name ?? '', category_id: item?.category_id ?? defaultCategoryId ?? categories[0]?.id ?? '', description: item?.description ?? '', ingredients: item?.ingredients ?? '',
    price: toPounds(item?.base_price_pence), image_url: item?.image_url ?? '', is_available: item?.is_available ?? true, is_featured: item?.is_featured ?? false,
    spice_level: item?.spice_level ?? 0, dietary_labels: item?.dietary_labels ?? [], dietary_verified: item?.dietary_verified ?? false,
    allergens_verified: item?.allergens_verified ?? false, allergen_notes: item?.allergen_notes ?? '', sort_order: item?.sort_order ?? 99,
    includes: (item?.includes ?? []).join('\n'), available_days: item?.available_days ?? ([] as number[]),
  })
  const [alg, setAlg] = useState<Record<string, 'contains' | 'may_contain' | undefined>>(Object.fromEntries((item?.item_allergens ?? []).map((a) => [a.allergen_id, a.presence])))
  const [variants, setVariants] = useState<VariantDraft[]>((item?.item_variants ?? []).sort((a, b) => a.sort_order - b.sort_order).map((v) => ({ id: v.id, name: v.name, price: toPounds(v.price_pence), is_default: v.is_default, is_available: v.is_available })))
  const [extras, setExtras] = useState<ExtraDraft[]>((item?.item_extras ?? []).sort((a, b) => a.sort_order - b.sort_order).map((e) => ({ id: e.id, name: e.name, price: toPounds(e.price_pence), kind: e.kind, max_quantity: e.max_quantity, is_available: e.is_available })))
  const [busy, setBusy] = useState(false)

  async function upload(file: File) {
    if (file.size > 5 * 1024 * 1024) return toast.fail({ message: 'Image must be under 5 MB' })
    const ext = file.name.split('.').pop()?.toLowerCase() ?? 'jpg'
    const path = `dishes/${slugify(f.name || 'dish')}-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file, { cacheControl: '31536000', upsert: false })
    if (error) return toast.fail(error)
    const { data } = supabase.storage.from('menu-images').getPublicUrl(path)
    setF((s) => ({ ...s, image_url: data.publicUrl }))
    toast.ok('Photo uploaded. Remember to save.')
  }

  async function save() {
    if (!f.name.trim()) return toast.fail({ message: 'Please enter a name' })
    if (f.price.trim() && toPence(f.price) === null) return toast.fail({ message: 'Price must be a number, e.g. 9.50' })
    setBusy(true)
    try {
      const payload = {
        name: f.name.trim(), category_id: f.category_id, description: f.description.trim() || null, ingredients: f.ingredients.trim() || null,
        base_price_pence: toPence(f.price), image_url: f.image_url || null, is_available: f.is_available, is_featured: f.is_featured,
        spice_level: f.spice_level || null, dietary_labels: f.dietary_labels, dietary_verified: f.dietary_verified,
        allergens_verified: f.allergens_verified, allergen_notes: f.allergen_notes.trim() || null, sort_order: f.sort_order,
        includes: f.includes.split('\n').map((x) => x.trim()).filter(Boolean),
        // Set menu days come from the Weekend Set Menu settings, so they are not overwritten here
        ...(setMenu ? {} : { available_days: f.available_days.length && f.available_days.length < 7 ? f.available_days : null }),
      }
      let id = item?.id
      if (item) {
        const { error } = await supabase.from('menu_items').update(payload).eq('id', item.id)
        if (error) throw error
      } else {
        const { data, error } = await supabase.from('menu_items').insert({ ...payload, slug: `${slugify(f.name)}-${Date.now().toString(36)}` }).select('id').single()
        if (error) throw error
        id = data.id
        if (onCreated) await onCreated(data.id)
      }
      // Allergens: replace set
      await supabase.from('item_allergens').delete().eq('menu_item_id', id!)
      const rows = Object.entries(alg).filter(([, p]) => p).map(([allergen_id, presence]) => ({ menu_item_id: id!, allergen_id, presence: presence! }))
      if (rows.length) { const { error } = await supabase.from('item_allergens').insert(rows); if (error) throw error }
      // Variants
      const keepV = variants.filter((v) => v.id).map((v) => v.id!)
      const oldV = (item?.item_variants ?? []).map((v) => v.id).filter((x) => !keepV.includes(x))
      if (oldV.length) await supabase.from('item_variants').delete().in('id', oldV)
      for (const [i, v] of variants.entries()) {
        if (!v.name.trim()) continue
        const p = { menu_item_id: id!, name: v.name.trim(), price_pence: toPence(v.price), is_default: v.is_default, is_available: v.is_available, sort_order: i }
        const { error } = v.id ? await supabase.from('item_variants').update(p).eq('id', v.id) : await supabase.from('item_variants').insert(p)
        if (error) throw error
      }
      // Extras
      const keepE = extras.filter((e) => e.id).map((e) => e.id!)
      const oldE = (item?.item_extras ?? []).map((e) => e.id).filter((x) => !keepE.includes(x))
      if (oldE.length) await supabase.from('item_extras').delete().in('id', oldE)
      for (const [i, e] of extras.entries()) {
        if (!e.name.trim()) continue
        const p = { menu_item_id: id!, name: e.name.trim(), price_pence: toPence(e.price), kind: e.kind, max_quantity: e.max_quantity, is_available: e.is_available, sort_order: i }
        const { error } = e.id ? await supabase.from('item_extras').update(p).eq('id', e.id) : await supabase.from('item_extras').insert(p)
        if (error) throw error
      }
      onSaved()
    } catch (e) { toast.fail(e) }
    setBusy(false)
  }

  async function remove() {
    if (!item || !confirm(`Delete "${item.name}"? Past orders keep their details. Consider marking it unavailable instead.`)) return
    const { error } = await supabase.from('menu_items').delete().eq('id', item.id)
    if (error) return toast.fail(error)
    onSaved()
  }

  return (
    <Modal title={item ? `Edit: ${item.name}` : 'Add dish'} onClose={onClose} wide>
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dish name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Category"><select className="input" value={f.category_id} onChange={(e) => setF({ ...f, category_id: e.target.value })}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Price (£)" hint={variants.length ? 'Used if a portion size has no price of its own.' : 'Leave blank to show “Price to be confirmed”.'}><input className="input" inputMode="decimal" placeholder="e.g. 9.50" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Display order"><input type="number" className="input" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Description" hint="Shown on the menu and used by search engines."><textarea className="input" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label={setMenu ? 'Dishes included' : "What's included (set menus)"} hint="One item per line, e.g. Fragrant Sri Lankan rice. Leave empty for single dishes."><textarea className="input" rows={4} value={f.includes} onChange={(e) => setF({ ...f, includes: e.target.value })} /></Field>
        {setMenu ? <p className="rounded-lg bg-gold-300/25 p-3 text-sm">This is a weekend set menu. Its days, dates, cut-off and capacity are set under <strong>Weekend Set Menus</strong>.</p> : <div>
          <p className="label">Days customers can order this for</p>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <label key={d} className={`chip cursor-pointer border px-3 py-1.5 text-sm ${f.available_days.includes(d) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}>
                <input type="checkbox" className="sr-only" checked={f.available_days.includes(d)} onChange={(e) => setF({ ...f, available_days: e.target.checked ? [...f.available_days, d] : f.available_days.filter((x) => x !== d) })} />{DAY_NAMES[d].slice(0, 3)}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-ink/55">{f.available_days.length && f.available_days.length < 7 ? daysLabel(f.available_days) : 'Every day you are open (no days ticked).'}</p>
        </div>}
        <Field label="Ingredients (optional)"><textarea className="input" rows={2} value={f.ingredients} onChange={(e) => setF({ ...f, ingredients: e.target.value })} /></Field>

        <div>
          <p className="label">Photo</p>
          <div className="flex items-center gap-4">
            {f.image_url ? <img src={f.image_url} alt="" className="h-24 w-32 rounded-xl object-cover" /> : <div className="pattern-bg h-24 w-32 rounded-xl" />}
            <div className="space-y-2">
              <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
              {f.image_url && <button onClick={() => setF({ ...f, image_url: '' })} className="block text-sm text-chilli">Remove photo</button>}
              <p className="text-xs text-ink/50">JPG, PNG or WebP, under 5 MB. Landscape works best. Only use photos you own.</p>
            </div>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle checked={f.is_available} onChange={(v) => setF({ ...f, is_available: v })} label="Available to order" />
          <Toggle checked={f.is_featured} onChange={(v) => setF({ ...f, is_featured: v })} label="Show in Popular Dishes" />
        </div>
        <Field label="Spice level"><select className="input" value={f.spice_level} onChange={(e) => setF({ ...f, spice_level: Number(e.target.value) })}><option value={0}>Not shown</option><option value={1}>Mild 🌶</option><option value={2}>Medium 🌶🌶</option><option value={3}>Hot 🌶🌶🌶</option></select></Field>

        <fieldset className="rounded-xl border border-emerald-900/10 p-4">
          <legend className="px-1 font-semibold text-emerald-900">Dietary labels</legend>
          <div className="flex flex-wrap gap-2">
            {DIETARY_OPTIONS.map((d) => (
              <label key={d} className={`chip cursor-pointer border px-3 py-1.5 text-sm ${f.dietary_labels.includes(d) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}>
                <input type="checkbox" className="sr-only" checked={f.dietary_labels.includes(d)} onChange={(e) => setF({ ...f, dietary_labels: e.target.checked ? [...f.dietary_labels, d] : f.dietary_labels.filter((x) => x !== d) })} />{d}
              </label>
            ))}
          </div>
          <div className="mt-3"><Toggle checked={f.dietary_verified} onChange={(v) => setF({ ...f, dietary_verified: v })} label="I have verified these labels" hint="Labels are only shown to customers once verified (e.g. halal requires checking every ingredient and supplier)." /></div>
        </fieldset>

        <fieldset className="rounded-xl border border-emerald-900/10 p-4">
          <legend className="px-1 font-semibold text-emerald-900">Allergens (UK 14)</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {allergens.map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-cream-200/40">
                <span className="text-sm">{a.name}</span>
                <select value={alg[a.id] ?? ''} onChange={(e) => setAlg({ ...alg, [a.id]: (e.target.value || undefined) as 'contains' | 'may_contain' | undefined })} className="rounded-lg border border-emerald-900/15 bg-white px-2 py-1 text-sm">
                  <option value="">No</option><option value="contains">Contains</option><option value="may_contain">May contain</option>
                </select>
              </div>
            ))}
          </div>
          <div className="mt-3"><Field label="Allergen notes (optional)"><input className="input" value={f.allergen_notes} onChange={(e) => setF({ ...f, allergen_notes: e.target.value })} placeholder="e.g. Fried in oil also used for fish" /></Field></div>
          <div className="mt-3"><Toggle checked={f.allergens_verified} onChange={(v) => setF({ ...f, allergens_verified: v })} label="I have checked this against the recipe and supplier labels" hint="Until verified, customers are told to contact you before ordering." /></div>
        </fieldset>

        <fieldset className="rounded-xl border border-emerald-900/10 p-4">
          <legend className="px-1 font-semibold text-emerald-900">Options or portion sizes (optional)</legend>
          {variants.map((v, i) => (
            <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
              <input className="input flex-1" placeholder="e.g. Regular" value={v.name} onChange={(e) => setVariants(variants.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
              <input className="input w-28" inputMode="decimal" placeholder="£" value={v.price} onChange={(e) => setVariants(variants.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} />
              <label className="flex items-center gap-1 text-xs"><input type="radio" name="defv" checked={v.is_default} onChange={() => setVariants(variants.map((x, j) => ({ ...x, is_default: j === i })))} /> Default</label>
              <button onClick={() => setVariants(variants.filter((_, j) => j !== i))} className="p-2 text-chilli" aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <button onClick={() => setVariants([...variants, { name: '', price: '', is_default: variants.length === 0, is_available: true }])} className="btn-ghost py-2"><Plus className="h-4 w-4" /> Add portion size</button>
        </fieldset>

        <fieldset className="rounded-xl border border-emerald-900/10 p-4">
          <legend className="px-1 font-semibold text-emerald-900">Extras & accompaniments (optional)</legend>
          {extras.map((x, i) => (
            <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
              <input className="input min-w-[140px] flex-1" placeholder="e.g. Extra egg" value={x.name} onChange={(e) => setExtras(extras.map((y, j) => j === i ? { ...y, name: e.target.value } : y))} />
              <input className="input w-24" inputMode="decimal" placeholder="£" value={x.price} onChange={(e) => setExtras(extras.map((y, j) => j === i ? { ...y, price: e.target.value } : y))} />
              <select className="input w-40" value={x.kind} onChange={(e) => setExtras(extras.map((y, j) => j === i ? { ...y, kind: e.target.value as ExtraDraft['kind'] } : y))}><option value="extra">Extra</option><option value="accompaniment">Accompaniment</option></select>
              <input type="number" min={1} max={20} className="input w-20" title="Max per dish" value={x.max_quantity} onChange={(e) => setExtras(extras.map((y, j) => j === i ? { ...y, max_quantity: Number(e.target.value) } : y))} />
              <button onClick={() => setExtras(extras.filter((_, j) => j !== i))} className="p-2 text-chilli" aria-label="Remove"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <p className="mb-2 text-xs text-ink/50">Enter 0 for a free accompaniment. Leave the price blank to hide it until confirmed.</p>
          <button onClick={() => setExtras([...extras, { name: '', price: '', kind: 'extra', max_quantity: 3, is_available: true }])} className="btn-ghost py-2"><Plus className="h-4 w-4" /> Add extra</button>
        </fieldset>

        <div className="flex justify-between gap-2 border-t border-emerald-900/10 pt-4">
          {item ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}
          <div className="flex gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save dish'}</button></div>
        </div>
      </div>
    </Modal>
  )
}
