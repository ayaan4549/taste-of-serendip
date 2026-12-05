import { useCallback, useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { toPence, toPounds } from '@/lib/format'
import { PageHeader, Toggle, useToast } from './shared'

interface Row { id: string; name: string; base_price_pence: number | null; is_available: boolean; max_qty_per_order: number | null; prep_notice_hours: number | null; bulk_enabled: boolean; categories: { name: string } | null; item_variants: { id: string; name: string; price_pence: number | null }[] }
interface Draft { price: string; max: string; notice: string; variants: Record<string, string> }

/** One screen to update prices and availability quickly. Full dish details stay in Menu Management. */
export default function Prices() {
  const toast = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [q, setQ] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const { data } = await supabase.from('menu_items').select('id, name, base_price_pence, is_available, max_qty_per_order, prep_notice_hours, bulk_enabled, categories(name), item_variants(id, name, price_pence)').order('name')
    const list = (data ?? []) as unknown as Row[]
    setRows(list)
    setDrafts(Object.fromEntries(list.map((r) => [r.id, { price: toPounds(r.base_price_pence), max: r.max_qty_per_order?.toString() ?? '', notice: r.prep_notice_hours?.toString() ?? '', variants: Object.fromEntries(r.item_variants.map((v) => [v.id, toPounds(v.price_pence)])) }])))
  }, [])
  useEffect(() => { void load() }, [load])

  const changed = rows.filter((r) => {
    const d = drafts[r.id]; if (!d) return false
    return d.price !== toPounds(r.base_price_pence) || d.max !== (r.max_qty_per_order?.toString() ?? '') || d.notice !== (r.prep_notice_hours?.toString() ?? '') || r.item_variants.some((v) => d.variants[v.id] !== toPounds(v.price_pence))
  })

  async function saveAll() {
    for (const r of changed) {
      const d = drafts[r.id]
      if ((d.price.trim() && toPence(d.price) === null) || Object.values(d.variants).some((v) => v.trim() && toPence(v) === null)) return toast.fail({ message: `Check the price for ${r.name} (e.g. 9.50).` })
      if ((d.max && !(Number(d.max) >= 1)) || (d.notice && !(Number(d.notice) >= 0))) return toast.fail({ message: `Check the limits for ${r.name}.` })
    }
    setSaving(true)
    try {
      for (const r of changed) {
        const d = drafts[r.id]
        const { error } = await supabase.from('menu_items').update({ base_price_pence: toPence(d.price), max_qty_per_order: d.max ? Math.floor(Number(d.max)) : null, prep_notice_hours: d.notice ? Math.floor(Number(d.notice)) : null }).eq('id', r.id)
        if (error) throw error
        for (const v of r.item_variants) if (d.variants[v.id] !== toPounds(v.price_pence)) {
          const { error: e2 } = await supabase.from('item_variants').update({ price_pence: toPence(d.variants[v.id]) }).eq('id', v.id)
          if (e2) throw e2
        }
      }
      invalidate('menu'); toast.ok(`Saved ${changed.length} dish${changed.length === 1 ? '' : 'es'}`); await load()
    } catch (e) { toast.fail(e) }
    setSaving(false)
  }
  async function toggle(r: Row) {
    const { error } = await supabase.from('menu_items').update({ is_available: !r.is_available }).eq('id', r.id)
    if (error) return toast.fail(error)
    invalidate('menu'); setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, is_available: !x.is_available } : x)))
  }

  const missing = (r: Row) => r.base_price_pence === null && !r.item_variants.some((v) => v.price_pence !== null)
  const shown = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()) && (!onlyMissing || missing(r)))
  const set = (id: string, p: Partial<Draft>) => setDrafts((ds) => ({ ...ds, [id]: { ...ds[id], ...p } }))

  return (
    <div>
      <PageHeader title="Prices & Availability"><button onClick={saveAll} disabled={saving || !changed.length} className="btn-primary">{saving ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'No changes'}</button></PageHeader>
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
        <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="input pl-9" /></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Only dishes without a price ({rows.filter(missing).length})</label>
      </div>
      <p className="mb-3 text-xs text-ink/55">Availability switches save straight away. Prices and limits save when you press Save. Catering sizes and prices are edited per dish in Menu Management.</p>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50"><tr><th className="p-3">Dish</th><th className="p-3">Price (£)</th><th className="p-3">Max per order</th><th className="p-3">Notice (hours)</th><th className="p-3">Catering</th><th className="p-3">Available</th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const d = drafts[r.id]; if (!d) return null
              return (
                <tr key={r.id} className={`border-b border-emerald-900/5 align-top ${changed.includes(r) ? 'bg-gold-300/15' : ''}`}>
                  <td className="p-3"><span className="font-medium">{r.name}</span><span className="block text-xs text-ink/50">{r.categories?.name}</span></td>
                  <td className="p-3">
                    {r.item_variants.length ? r.item_variants.map((v) => <label key={v.id} className="mb-1 flex items-center gap-2 text-xs"><span className="w-20 truncate">{v.name}</span><input value={d.variants[v.id]} onChange={(e) => set(r.id, { variants: { ...d.variants, [v.id]: e.target.value } })} inputMode="decimal" className="input w-24 py-1.5" placeholder="TBC" /></label>)
                      : <input value={d.price} onChange={(e) => set(r.id, { price: e.target.value })} inputMode="decimal" className={`input w-24 py-1.5 ${missing(r) ? 'ring-1 ring-gold-500' : ''}`} placeholder="TBC" aria-label={`Price for ${r.name}`} />}
                  </td>
                  <td className="p-3"><input value={d.max} onChange={(e) => set(r.id, { max: e.target.value })} type="number" min={1} className="input w-24 py-1.5" placeholder="No limit" aria-label={`Max per order for ${r.name}`} /></td>
                  <td className="p-3"><input value={d.notice} onChange={(e) => set(r.id, { notice: e.target.value })} type="number" min={0} className="input w-24 py-1.5" placeholder="Default" aria-label={`Notice hours for ${r.name}`} /></td>
                  <td className="p-3 text-xs">{r.bulk_enabled ? <span className="chip bg-violet-100 text-violet-800">Offered</span> : <span className="text-ink/40">-</span>}</td>
                  <td className="p-3"><Toggle checked={r.is_available} onChange={() => toggle(r)} label="" /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {toast.node}
    </div>
  )
}
