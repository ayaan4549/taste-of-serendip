import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import type { Category } from '@/lib/types'
import { PageHeader, Toggle, useToast } from './shared'
import { CategoryEditor } from './MenuAdmin'

export default function Categories() {
  const toast = useToast()
  const [cats, setCats] = useState<Category[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [edit, setEdit] = useState<Category | 'new' | null>(null)

  const load = useCallback(async () => {
    const [c, i] = await Promise.all([
      supabase.from('categories').select('*').order('sort_order'),
      supabase.from('menu_items').select('category_id'),
    ])
    setCats((c.data ?? []) as Category[])
    const n: Record<string, number> = {}
    for (const r of i.data ?? []) n[r.category_id as string] = (n[r.category_id as string] ?? 0) + 1
    setCounts(n)
    invalidate('menu')
  }, [])
  useEffect(() => { void load() }, [load])

  async function move(index: number, dir: -1 | 1) {
    const other = index + dir
    if (other < 0 || other >= cats.length) return
    const a = cats[index], b = cats[other]
    // Swap positions and renumber everything so the order is always clean
    const order = [...cats]; order[index] = b; order[other] = a
    for (const [i, c] of order.entries()) {
      if (c.sort_order !== i + 1) {
        const { error } = await supabase.from('categories').update({ sort_order: i + 1 }).eq('id', c.id)
        if (error) return toast.fail(error)
      }
    }
    void load()
  }

  async function toggle(c: Category) {
    const { error } = await supabase.from('categories').update({ is_active: !c.is_active }).eq('id', c.id)
    if (error) return toast.fail(error)
    toast.ok(c.is_active ? `${c.name} hidden from the menu` : `${c.name} shown on the menu`)
    void load()
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Categories"><button onClick={() => setEdit('new')} className="btn-primary"><Plus className="h-4 w-4" /> New category</button></PageHeader>
      <p className="mb-4 text-sm text-ink/60">Categories group dishes on the menu. Use the arrows to change the order customers see. Hiding a category hides all its dishes.</p>
      <div className="card divide-y divide-emerald-900/5">
        {cats.map((c, i) => (
          <div key={c.id} className="flex flex-wrap items-center gap-3 p-3">
            <div className="flex flex-col">
              <button onClick={() => move(i, -1)} disabled={i === 0} className="rounded p-1 text-ink/50 hover:text-emerald-800 disabled:opacity-20" aria-label={`Move ${c.name} up`}><ArrowUp className="h-4 w-4" /></button>
              <button onClick={() => move(i, 1)} disabled={i === cats.length - 1} className="rounded p-1 text-ink/50 hover:text-emerald-800 disabled:opacity-20" aria-label={`Move ${c.name} down`}><ArrowDown className="h-4 w-4" /></button>
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium">{c.name}</p>
              <p className="text-xs text-ink/55">{counts[c.id] ?? 0} dish{(counts[c.id] ?? 0) === 1 ? '' : 'es'}{c.description ? ` · ${c.description}` : ''}</p>
            </div>
            <Toggle checked={c.is_active} onChange={() => toggle(c)} label="" />
            <button onClick={() => setEdit(c)} className="btn-outline py-2"><Pencil className="h-4 w-4" /> Edit</button>
          </div>
        ))}
        {!cats.length && <p className="p-4 text-sm text-ink/50">No categories yet.</p>}
      </div>
      {edit && <CategoryEditor cat={edit === 'new' ? null : edit} count={cats.length} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); toast.ok('Category saved') }} toast={toast} />}
      {toast.node}
    </div>
  )
}
