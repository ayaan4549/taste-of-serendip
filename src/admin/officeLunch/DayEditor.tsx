import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Circle, Eye, EyeOff, Leaf, Trash2, Upload } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { loadAllergenNames, loadCostingRecipes, loadMenuItemOptions, olDelete, olInsert, olUpdate } from '@/lib/officeLunch/api'
import { contentChanged, coreSignedOff, mealPrice, menuReadiness, readinessChecklist, vegSignedOff } from '@/lib/officeLunch/logic'
import { DISH_ROLE_LABEL, DISH_ROLES, MEAL_TYPE_ORDER, PORTION_UNITS, WEEKDAY_LABEL, type DishRole, type MealTypeCode, type OlDayDish, type OlDayMeal, type OlTemplate, type PortionUnit, type SignOff } from '@/lib/officeLunch/types'
import { gbp, toPence, toPounds } from '@/lib/format'
import { Field, Toggle, useToast } from '../shared'
import { useOl } from './OfficeLunchAdmin'

const photoUrl = (path: string | null) => (path ? supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl : null)

export default function DayEditor() {
  const { id } = useParams()
  const { data, reload } = useOl()
  const toast = useToast()
  const navigate = useNavigate()
  const t = data.templates.find((x) => x.id === id)
  const meals = useMemo(() => data.meals.filter((m) => m.template_id === id), [data.meals, id])
  const dishes = useMemo(() => data.dishes.filter((d) => d.template_id === id), [data.dishes, id])
  const [refs, setRefs] = useState<{ allergens: string[]; menuItems: { id: string; name: string }[]; recipes: { id: string; name: string }[] }>({ allergens: [], menuItems: [], recipes: [] })
  const [userId, setUserId] = useState<string | null>(null)
  useEffect(() => {
    void Promise.all([loadAllergenNames(), loadMenuItemOptions(), loadCostingRecipes()]).then(([allergens, menuItems, recipes]) => setRefs({ allergens, menuItems, recipes }))
    void supabase.auth.getUser().then(({ data: u }) => setUserId(u.user?.id ?? null))
  }, [])

  if (!t) return <div className="card p-5"><p>This menu doesn't exist. <Link to="/admin/office-lunch/planner" className="underline">Back to the planner</Link></p></div>

  const problem = menuReadiness(meals, dishes)
  const checklist = readinessChecklist(meals, dishes)

  async function setPublished(on: boolean) {
    try { await olUpdate('ol_day_templates', { id: t!.id }, { is_published: on }); await reload(); toast.ok(on ? 'Published' : 'Unpublished: customers no longer see this menu') } catch (e) { toast.fail(e) }
  }
  async function remove() {
    if (!confirm(`Delete the draft "${t!.title}" and all its dishes? This can't be undone.`)) return
    try { await olDelete('ol_day_templates', { id: t!.id }); await reload(); navigate('/admin/office-lunch/planner') } catch (e) { toast.fail(e) }
  }

  return (
    <div className="space-y-6">
      <Link to="/admin/office-lunch/planner" className="inline-flex items-center gap-1 text-sm text-emerald-800 hover:underline"><ArrowLeft className="h-4 w-4" /> Four-week planner</Link>
      <TemplateHeader t={t} onSaved={reload} toast={toast} />

      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-emerald-900">Approval and publishing</h2>
            <p className="text-sm text-ink/70">{t.is_published ? 'Published: customers see this menu (when Office Lunch ordering is open).' : "Unpublished draft: customers can't see it."}</p>
          </div>
          <div className="flex gap-2">
            {t.is_published
              ? <button onClick={() => setPublished(false)} className="btn-outline"><EyeOff className="h-4 w-4" /> Unpublish</button>
              : <button onClick={() => setPublished(true)} disabled={problem !== null} className="btn-primary" title={problem ?? ''}><Eye className="h-4 w-4" /> Publish</button>}
            {!t.is_published && <button onClick={remove} className="btn-ghost text-chilli"><Trash2 className="h-4 w-4" /> Delete draft</button>}
          </div>
        </div>
        <ul className="mt-4 grid gap-1 text-sm sm:grid-cols-2">
          {checklist.map((c, i) => <li key={i} className="flex items-start gap-2">{c.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-ink/30" />}<span className={c.done ? 'text-ink/60' : ''}>{c.label}</span></li>)}
        </ul>
        {problem && <p className="mt-3 text-sm text-chilli">Can't publish yet: {problem}</p>}
      </div>

      <section className="space-y-3">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">Meals</h2>
        <p className="text-sm text-ink/70">Each meal type has its own main dish. Every meal also includes the day's rice, two vegetable dishes and dessert below. Switch a meal type off for this day if it isn't served.</p>
        {MEAL_TYPE_ORDER.map((code) => {
          const type = data.mealTypes.find((m) => m.code === code)
          if (!type) return null
          const row = meals.find((m) => m.meal_type === code)
          return <ItemCard key={code} kind="meal" templateId={t.id} mealType={code} label={type.name} defaultPrice={type.default_price_pence} row={row} refs={refs} userId={userId} onSaved={reload} toast={toast} />
        })}
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">Rice, vegetables and dessert</h2>
        {DISH_ROLES.map((role) => <ItemCard key={role} kind="dish" templateId={t.id} role={role} label={DISH_ROLE_LABEL[role]} row={dishes.find((d) => d.role === role)} refs={refs} userId={userId} onSaved={reload} toast={toast} />)}
      </section>

      <CustomerPreview t={t} meals={meals} dishes={dishes} />
      {toast.node}
    </div>
  )
}

type Toast = ReturnType<typeof useToast>

function TemplateHeader({ t, onSaved, toast }: { t: OlTemplate; onSaved: () => Promise<void>; toast: Toast }) {
  const [title, setTitle] = useState(t.title)
  const [description, setDescription] = useState(t.description ?? '')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setTitle(t.title); setDescription(t.description ?? '') }, [t])
  async function save(patch: Record<string, unknown>) {
    setBusy(true)
    try { await olUpdate('ol_day_templates', { id: t.id }, patch); await onSaved(); toast.ok('Saved') } catch (e) { toast.fail(e) }
    setBusy(false)
  }
  async function upload(file: File) {
    const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
    const path = `office-lunch/${t.id}-${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file, { cacheControl: '31536000', upsert: false })
    if (error) return toast.fail(error)
    await save({ photo_path: path })
  }
  const url = photoUrl(t.photo_path)
  return (
    <div className="card grid gap-5 p-5 md:grid-cols-[1fr_220px]">
      <div className="space-y-3">
        <p className="eyebrow">{t.kind === 'rotation' ? `Week ${t.week} · ${WEEKDAY_LABEL[t.weekday ?? 0]}` : 'One-off special menu'}</p>
        <Field label="Menu title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></Field>
        <Field label="Description for customers" hint="Optional."><textarea className="input min-h-[80px]" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} /></Field>
        <button disabled={busy || !title.trim() || (title === t.title && description === (t.description ?? ''))} onClick={() => save({ title: title.trim(), description: description.trim() || null })} className="btn-primary">Save title and description</button>
      </div>
      <div className="space-y-2">
        <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-cream-200 text-sm text-ink/50">{url ? <img src={url} alt="" className="h-full w-full object-cover" /> : 'No photo'}</div>
        <label className="btn-outline w-full cursor-pointer"><Upload className="h-4 w-4" /> {url ? 'Replace photo' : 'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
        {url && <button onClick={() => save({ photo_path: null })} className="btn-ghost w-full text-sm">Remove photo</button>}
      </div>
    </div>
  )
}

interface Refs { allergens: string[]; menuItems: { id: string; name: string }[]; recipes: { id: string; name: string }[] }
type ItemRow = OlDayMeal | OlDayDish

interface ItemProps {
  kind: 'meal' | 'dish'; templateId: string; label: string; row: ItemRow | undefined; refs: Refs; userId: string | null
  mealType?: MealTypeCode; role?: DishRole; defaultPrice?: number; onSaved: () => Promise<void>; toast: Toast
}

function ItemCard(p: ItemProps) {
  const isMeal = p.kind === 'meal'
  const table = isMeal ? 'ol_day_meals' : 'ol_day_dishes'
  const row = p.row
  const nameKey = isMeal ? 'main_dish_name' : 'name'
  const blank = { name: '', description: '', price: '', amount: '', unit: '' as PortionUnit | '', recipe: '', ingredients: '', allergens: [] as string[], costing: '', menuItem: '', offered: true }
  const fromRow = (r: ItemRow | undefined) => r ? {
    name: isMeal ? (r as OlDayMeal).main_dish_name : (r as OlDayDish).name,
    description: isMeal ? (r as OlDayMeal).description ?? '' : '',
    price: isMeal ? toPounds((r as OlDayMeal).price_pence) : '',
    amount: r.portion_amount === null ? '' : String(r.portion_amount), unit: (r.portion_unit ?? '') as PortionUnit | '',
    recipe: r.recipe ?? '', ingredients: r.ingredients ?? '', allergens: r.allergens ?? [], costing: r.costing_recipe_id ?? '',
    menuItem: isMeal ? '' : (r as OlDayDish).menu_item_id ?? '', offered: isMeal ? (r as OlDayMeal).is_offered : true,
  } : blank
  const [f, setF] = useState(fromRow(row))
  const [open, setOpen] = useState(!!row)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setF(fromRow(row)); if (row) setOpen(true) }, [row]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }))

  const patch = (): Record<string, unknown> => {
    const amount = f.amount.trim() === '' ? null : Number(f.amount)
    const base: Record<string, unknown> = {
      [nameKey]: f.name.trim(), portion_amount: amount !== null && Number.isFinite(amount) && amount > 0 ? amount : null, portion_unit: f.unit || null,
      recipe: f.recipe.trim() || null, ingredients: f.ingredients.trim() || null, allergens: f.allergens, costing_recipe_id: f.costing || null,
    }
    if (isMeal) Object.assign(base, { description: f.description.trim() || null, price_pence: f.price.trim() === '' ? null : toPence(f.price), is_offered: f.offered })
    else base.menu_item_id = f.menuItem || null
    return base
  }
  const willReset = row ? contentChanged(row as unknown as Record<string, unknown>, patch()) && (row.recipe_ok || row.ingredients_ok || row.allergens_ok || row.portion_ok || row.veg_recipe_ok) : false

  async function save() {
    if (!f.name.trim()) return p.toast.fail(new Error('Please enter the dish name.'))
    if (isMeal && f.price.trim() !== '' && toPence(f.price) === null) return p.toast.fail(new Error('Please enter a valid price, or leave it blank for the default.'))
    if (willReset && !confirm('Changing the dish, portion, recipe, ingredients or allergens clears its sign-off. It will need approving again. Continue?')) return
    setBusy(true)
    try {
      if (row) await olUpdate(table, { id: row.id }, patch())
      else await olInsert(table, { ...patch(), template_id: p.templateId, ...(isMeal ? { meal_type: p.mealType } : { role: p.role }) })
      await p.onSaved(); p.toast.ok(willReset ? 'Saved. Sign-off cleared: please approve again.' : 'Saved')
    } catch (e) { p.toast.fail(e) }
    setBusy(false)
  }
  async function signOff(field: keyof SignOff, value: boolean) {
    if (!row) return
    try { await olUpdate(table, { id: row.id }, { [field]: value, approved_by: p.userId, approved_at: new Date().toISOString() }); await p.onSaved() } catch (e) { p.toast.fail(e) }
  }
  async function remove() {
    if (!row || !confirm(`Remove ${p.label} from this menu?`)) return
    try { await olDelete(table, { id: row.id }); await p.onSaved(); p.toast.ok('Removed') } catch (e) { p.toast.fail(e) }
  }

  const status = row ? (coreSignedOff(row) ? (p.mealType === 'vegetarian' && !vegSignedOff(row) ? 'Needs vegetarian checks' : 'Approved') : 'Not yet approved') : 'Not added'
  const approved = status === 'Approved'

  if (!open) return (
    <div className="card flex items-center justify-between p-4">
      <div><p className="font-semibold text-emerald-900">{p.label}</p><p className="text-sm text-ink/50">Not added to this menu</p></div>
      <button onClick={() => setOpen(true)} className="btn-outline">Add {p.label.toLowerCase()}</button>
    </div>
  )

  const filled = !!(row && row.recipe && row.ingredients && row.portion_amount !== null && row.portion_unit)
  return (
    <div className="card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-lg font-semibold text-emerald-900">{p.label}{p.mealType === 'vegetarian' && <Leaf className="ml-1 inline h-4 w-4 text-emerald-700" />}</h3>
        <div className="flex items-center gap-2">
          {isMeal && row && <span className="chip bg-cream-200">{gbp(mealPrice(row as OlDayMeal, { default_price_pence: p.defaultPrice ?? 0 }))}</span>}
          <span className={`chip ${approved ? 'bg-emerald-800 text-cream-50' : 'bg-gold-500/20 text-ink/80'}`}>{status}</span>
        </div>
      </div>
      {isMeal && <Toggle checked={f.offered} onChange={(v) => set({ offered: v })} label="Offered on this day" hint="Switch off if this meal type isn't served on this day." />}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={isMeal ? 'Main dish' : 'Dish'}><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} /></Field>
        {isMeal
          ? <Field label="Price for this day (£)" hint={`Leave blank to use the default ${gbp(p.defaultPrice ?? 0)}.`}><input className="input" inputMode="decimal" value={f.price} onChange={(e) => set({ price: e.target.value })} placeholder={toPounds(p.defaultPrice ?? 0)} /></Field>
          : <Field label="Linked menu dish (optional)" hint="Link to an existing dish if it's the same recipe."><select className="input" value={f.menuItem} onChange={(e) => set({ menuItem: e.target.value })}><option value="">None</option>{p.refs.menuItems.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>}
        {isMeal && <div className="md:col-span-2"><Field label="Description for customers" hint="Optional."><input className="input" value={f.description} onChange={(e) => set({ description: e.target.value })} maxLength={500} /></Field></div>}
        <Field label="Portion per meal" hint="For consistent preparation and later food costing.">
          <div className="flex gap-2">
            <input className="input" inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="Amount" />
            <select className="input max-w-[170px]" value={f.unit} onChange={(e) => set({ unit: e.target.value as PortionUnit | '' })}><option value="">Unit</option>{PORTION_UNITS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}</select>
          </div>
        </Field>
        <Field label="Costing recipe (optional)" hint="Link to a recipe in Food Costing, for later costing."><select className="input" value={f.costing} onChange={(e) => set({ costing: e.target.value })}><option value="">None</option>{p.refs.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <div className="md:col-span-2"><Field label="Recipe and method" hint="Kept private: customers never see recipes."><textarea className="input min-h-[110px]" value={f.recipe} onChange={(e) => set({ recipe: e.target.value })} maxLength={10000} /></Field></div>
        <div className="md:col-span-2"><Field label="Full ingredient list" hint="Include every purchased ingredient (curry powders, pastes, stock, bought-in items)."><textarea className="input min-h-[80px]" value={f.ingredients} onChange={(e) => set({ ingredients: e.target.value })} maxLength={4000} /></Field></div>
        <div className="md:col-span-2">
          <p className="label">Allergens in this dish</p>
          {p.refs.allergens.length === 0 ? <p className="text-sm text-ink/50">Loading your allergen list…</p> : (
            <div className="flex flex-wrap gap-2">
              {p.refs.allergens.map((a) => {
                const on = f.allergens.includes(a)
                return <button type="button" key={a} onClick={() => set({ allergens: on ? f.allergens.filter((x) => x !== a) : [...f.allergens, a] })} className={`chip px-3 py-1 text-sm ${on ? 'bg-chilli text-white' : 'bg-white ring-1 ring-emerald-900/15'}`} aria-pressed={on}>{a}</button>
              })}
            </div>
          )}
          <p className="mt-1 text-xs text-ink/55">From your existing allergen list (Allergens &amp; Ingredients). Leave all unselected only if the dish contains none.</p>
        </div>
      </div>
      {willReset && <p className="text-sm text-gold-600">Saving these changes will clear this dish's sign-off.</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={save} disabled={busy} className="btn-primary">{row ? 'Save changes' : `Add ${p.label.toLowerCase()}`}</button>
        {row ? <button onClick={remove} className="btn-ghost text-chilli"><Trash2 className="h-4 w-4" /> Remove</button> : <button onClick={() => setOpen(false)} className="btn-ghost">Cancel</button>}
      </div>

      {row && (
        <div className="rounded-xl bg-white p-4 ring-1 ring-emerald-900/10">
          <p className="mb-2 font-semibold text-emerald-900">Your sign-off</p>
          {!filled && <p className="mb-2 text-sm text-ink/60">Add the portion, recipe and ingredient list and save before signing off.</p>}
          <div className="grid gap-1 sm:grid-cols-2">
            <Tick label="Recipe approved" checked={row.recipe_ok} disabled={!filled} onChange={(v) => signOff('recipe_ok', v)} />
            <Tick label="Ingredients approved" checked={row.ingredients_ok} disabled={!filled} onChange={(v) => signOff('ingredients_ok', v)} />
            <Tick label="Allergens checked and approved" checked={row.allergens_ok} disabled={!filled} onChange={(v) => signOff('allergens_ok', v)} />
            <Tick label="Portion approved" checked={row.portion_ok} disabled={!filled} onChange={(v) => signOff('portion_ok', v)} />
          </div>
          {(p.mealType === 'vegetarian' || !isMeal) && (
            <>
              <p className="mb-1 mt-3 font-semibold text-emerald-900">Vegetarian checks {!isMeal && <span className="text-xs font-normal text-ink/55">(needed when the Vegetarian meal is offered)</span>}</p>
              <p className="mb-2 text-xs text-ink/60">Approve only after checking the complete recipe, the labels of every purchased ingredient, and that it is cooked with separate pans, oil and utensils from meat and fish. Watch for Maldive fish, fish or meat stock and hidden animal ingredients.</p>
              <div className="grid gap-1 sm:grid-cols-3">
                <Tick label="Complete recipe is vegetarian" checked={row.veg_recipe_ok} disabled={!filled} onChange={(v) => signOff('veg_recipe_ok', v)} />
                <Tick label="Purchased ingredient labels checked" checked={row.veg_ingredients_ok} disabled={!filled} onChange={(v) => signOff('veg_ingredients_ok', v)} />
                <Tick label="Separate preparation confirmed" checked={row.veg_preparation_ok} disabled={!filled} onChange={(v) => signOff('veg_preparation_ok', v)} />
              </div>
            </>
          )}
          {row.approved_at && <p className="mt-2 text-xs text-ink/50">Last sign-off change {new Date(row.approved_at).toLocaleString('en-GB', { timeZone: 'Europe/London' })}</p>}
        </div>
      )}
    </div>
  )
}

function Tick({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`flex items-center gap-2 text-sm ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{label}
    </label>
  )
}

function CustomerPreview({ t, meals, dishes }: { t: OlTemplate; meals: OlDayMeal[]; dishes: OlDayDish[] }) {
  const { data } = useOl()
  const url = photoUrl(t.photo_path)
  return (
    <section className="space-y-2">
      <h2 className="font-display text-2xl font-semibold text-emerald-900">Preview as customer</h2>
      <div className="card max-w-md overflow-hidden">
        {url && <img src={url} alt="" className="aspect-[4/3] w-full object-cover" />}
        <div className="space-y-3 p-4">
          <p className="font-display text-xl font-semibold text-emerald-900">{t.title}</p>
          {t.description && <p className="text-sm text-ink/70">{t.description}</p>}
          <ul className="space-y-1 text-sm">
            {MEAL_TYPE_ORDER.map((c) => meals.find((m) => m.meal_type === c && m.is_offered)).filter(Boolean).map((m) => {
              const type = data.mealTypes.find((x) => x.code === m!.meal_type)!
              return <li key={m!.id} className="flex justify-between gap-2"><span><strong>{type.name}</strong> · {m!.main_dish_name}</span><span>{gbp(mealPrice(m!, type))}</span></li>
            })}
          </ul>
          {dishes.length > 0 && <p className="text-sm text-ink/70">Every meal comes with {DISH_ROLES.map((r) => dishes.find((d) => d.role === r)?.name).filter(Boolean).join(', ')}.</p>}
          <p className="text-xs text-ink/55">Allergens: {[...new Set([...meals.filter((m) => m.is_offered).flatMap((m) => m.allergens), ...dishes.flatMap((d) => d.allergens)])].join(', ') || 'none entered yet'}</p>
          {!t.is_published && <p className="chip bg-cream-200">Unpublished: only you can see this</p>}
        </div>
      </div>
    </section>
  )
}
