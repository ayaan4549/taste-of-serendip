import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Pencil, Printer } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import type { Allergen } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'

interface Dish {
  id: string; name: string; ingredients: string | null; allergen_notes: string | null; allergens_verified: boolean; category_id: string
  item_allergens: { allergen_id: string; presence: 'contains' | 'may_contain' }[]
}

export default function AllergensAdmin() {
  const toast = useToast()
  const [dishes, setDishes] = useState<Dish[]>([])
  const [allergens, setAllergens] = useState<Allergen[]>([])
  const [cats, setCats] = useState<{ id: string; name: string; sort_order: number }[]>([])
  const [edit, setEdit] = useState<Dish | null>(null)
  const [onlyUnverified, setOnlyUnverified] = useState(false)

  const load = useCallback(async () => {
    const [d, a, c] = await Promise.all([
      supabase.from('menu_items').select('id, name, ingredients, allergen_notes, allergens_verified, category_id, item_allergens(allergen_id, presence)').order('sort_order'),
      supabase.from('allergens').select('*').order('sort_order'),
      supabase.from('categories').select('id, name, sort_order').order('sort_order'),
    ])
    setDishes((d.data ?? []) as Dish[]); setAllergens((a.data ?? []) as Allergen[]); setCats(c.data ?? [])
    invalidate('menu')
  }, [])
  useEffect(() => { void load() }, [load])

  async function setCell(dish: Dish, allergenId: string, value: '' | 'contains' | 'may_contain') {
    const { error } = value
      ? await supabase.from('item_allergens').upsert({ menu_item_id: dish.id, allergen_id: allergenId, presence: value }, { onConflict: 'menu_item_id,allergen_id' })
      : await supabase.from('item_allergens').delete().eq('menu_item_id', dish.id).eq('allergen_id', allergenId)
    if (error) return toast.fail(error)
    setDishes((ds) => ds.map((d) => d.id !== dish.id ? d : { ...d, item_allergens: value ? [...d.item_allergens.filter((x) => x.allergen_id !== allergenId), { allergen_id: allergenId, presence: value }] : d.item_allergens.filter((x) => x.allergen_id !== allergenId) }))
    invalidate('menu')
  }

  async function verify(dish: Dish, v: boolean) {
    const { error } = await supabase.from('menu_items').update({ allergens_verified: v }).eq('id', dish.id)
    if (error) return toast.fail(error)
    setDishes((ds) => ds.map((d) => (d.id === dish.id ? { ...d, allergens_verified: v } : d)))
    toast.ok(v ? `${dish.name}: allergens verified` : `${dish.name}: marked not verified`)
    invalidate('menu')
  }

  const unverified = dishes.filter((d) => !d.allergens_verified).length
  const shown = onlyUnverified ? dishes.filter((d) => !d.allergens_verified) : dishes

  return (
    <div>
      <PageHeader title="Allergens & Ingredients"><button onClick={() => window.print()} className="btn-outline no-print"><Printer className="h-4 w-4" /> Print allergen chart</button></PageHeader>
      <div className="no-print">
        <p className="mb-3 max-w-3xl text-sm text-ink/65">Set each of the 14 UK allergens per dish: <strong>C</strong> = contains, <strong>M</strong> = may contain. Changes save straight away. Only mark a dish as verified after checking the recipe and every supplier label. Until then, customers are asked to contact you before ordering.</p>
        {unverified > 0 && <p className="mb-3 flex items-center gap-2 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" /> {unverified} dish{unverified === 1 ? '' : 'es'} not yet verified.</p>}
        <label className="mb-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyUnverified} onChange={(e) => setOnlyUnverified(e.target.checked)} /> Show only dishes not yet verified</label>
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1100px] text-xs">
          <thead className="sticky top-0 bg-cream-50">
            <tr className="border-b border-emerald-900/10">
              <th className="p-2 text-left text-sm">Dish</th>
              {allergens.map((a) => <th key={a.id} className="p-1 align-bottom font-medium"><span className="block w-14 break-words leading-tight">{a.name}</span></th>)}
              <th className="p-2 no-print">Verified</th>
              <th className="p-2 no-print" />
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => {
              const list = shown.filter((d) => d.category_id === c.id)
              if (!list.length) return null
              return [
                <tr key={c.id} className="bg-cream-200/50"><td colSpan={allergens.length + 3} className="p-2 text-sm font-semibold text-emerald-900">{c.name}</td></tr>,
                ...list.map((d) => (
                  <tr key={d.id} className="border-b border-emerald-900/5">
                    <td className="p-2 text-sm">{d.name}{!d.allergens_verified && <span className="hidden print:inline"> (not verified)</span>}</td>
                    {allergens.map((a) => {
                      const v = d.item_allergens.find((x) => x.allergen_id === a.id)?.presence ?? ''
                      return (
                        <td key={a.id} className="p-1 text-center">
                          <select aria-label={`${d.name}: ${a.name}`} value={v} onChange={(e) => setCell(d, a.id, e.target.value as '' | 'contains' | 'may_contain')}
                            className={`w-12 rounded border px-1 py-1 text-center no-print ${v === 'contains' ? 'border-chilli bg-red-50 font-bold text-chilli' : v === 'may_contain' ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-emerald-900/15 bg-white text-ink/40'}`}>
                            <option value="">–</option><option value="contains">C</option><option value="may_contain">M</option>
                          </select>
                          <span className="hidden font-bold print:inline">{v === 'contains' ? 'C' : v === 'may_contain' ? 'M' : ''}</span>
                        </td>
                      )
                    })}
                    <td className="p-2 text-center no-print">
                      <button onClick={() => verify(d, !d.allergens_verified)} title={d.allergens_verified ? 'Verified (click to undo)' : 'Mark verified'} className={d.allergens_verified ? 'text-emerald-700' : 'text-ink/30 hover:text-emerald-700'}><CheckCircle2 className="h-5 w-5" /></button>
                    </td>
                    <td className="p-2 no-print"><button onClick={() => setEdit(d)} className="btn-ghost !px-2 !py-1" title="Ingredients and notes"><Pencil className="h-4 w-4" /></button></td>
                  </tr>
                )),
              ]
            })}
          </tbody>
        </table>
      </div>
      {edit && <IngredientsEditor dish={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); toast.ok('Saved') }} onVerify={(v) => verify(edit, v)} toast={toast} />}
      {toast.node}
    </div>
  )
}

function IngredientsEditor({ dish, onClose, onSaved, onVerify, toast }: { dish: Dish; onClose: () => void; onSaved: () => void; onVerify: (v: boolean) => void; toast: ReturnType<typeof useToast> }) {
  const [ingredients, setIngredients] = useState(dish.ingredients ?? '')
  const [notes, setNotes] = useState(dish.allergen_notes ?? '')
  const [verified, setVerified] = useState(dish.allergens_verified)
  async function save() {
    const { error } = await supabase.from('menu_items').update({ ingredients: ingredients.trim() || null, allergen_notes: notes.trim() || null }).eq('id', dish.id)
    if (error) return toast.fail(error)
    if (verified !== dish.allergens_verified) onVerify(verified)
    onSaved()
  }
  return (
    <Modal title={dish.name} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Ingredients" hint="List every ingredient, including those in sauces and spice mixes."><textarea className="input" rows={5} value={ingredients} onChange={(e) => setIngredients(e.target.value)} /></Field>
        <Field label="Allergen notes (shown to customers)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Fried in oil also used for fish" /></Field>
        <Toggle checked={verified} onChange={setVerified} label="I have checked this against the recipe and supplier labels" />
        <div className="flex justify-end"><button onClick={save} className="btn-primary">Save</button></div>
      </div>
    </Modal>
  )
}
