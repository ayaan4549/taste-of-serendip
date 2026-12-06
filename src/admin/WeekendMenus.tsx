import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Settings2, Eye, EyeOff, Pause, Play, CalendarDays, ListChecks, MonitorSmartphone } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { formatDate, gbp, priceLabel, toPence, toPounds } from '@/lib/format'
import { DAY_NAMES, daysLabel, type Allergen, type Category, type MenuItem, type WeekendDate, type WeekendMenu } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'
import { DishEditor, type Toast } from './MenuAdmin'
import { FeastChoicesEditor, FeastSummary, useFeastSummary } from './FeastChoicesAdmin'
import { DishOptionsModal } from '@/components/DishOptionsModal'

interface Slot { id: string; fulfilment: 'collection' | 'delivery'; day_of_week: number; slot_start: string; slot_end: string; is_active: boolean }
type Row = WeekendMenu & { menu_items: MenuItem }

const fmtCutoff = (ts: string) => new Date(ts).toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function WeekendMenus() {
  const toast = useToast()
  const [rows, setRows] = useState<Row[]>([])
  const [status, setStatus] = useState<WeekendDate[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [allergens, setAllergens] = useState<Allergen[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [editDish, setEditDish] = useState<MenuItem | 'new' | null>(null)
  const [editSettings, setEditSettings] = useState<Row | null>(null)
  const [editChoices, setEditChoices] = useState<Row | null>(null)
  const [testItem, setTestItem] = useState<MenuItem | null>(null)
  const feastSummary = useFeastSummary(rows.map((r) => r.menu_item_id))
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    const [w, st, c, a, t] = await Promise.all([
      supabase.from('weekend_menus').select('*, menu_items(*, item_variants(*), item_extras(*), item_allergens(*, allergens(name)))').order('created_at'),
      supabase.rpc('weekend_menu_status', { _days: 31 }),
      supabase.from('categories').select('*').order('sort_order'),
      supabase.from('allergens').select('*').order('sort_order'),
      supabase.from('time_slots').select('id, fulfilment, day_of_week, slot_start, slot_end, is_active').order('day_of_week').order('slot_start'),
    ])
    if (w.error) toast.fail(w.error)
    setRows(((w.data ?? []) as Row[]).sort((x, y) => (x.menu_items?.sort_order ?? 0) - (y.menu_items?.sort_order ?? 0)))
    setStatus((st.data ?? []) as WeekendDate[])
    setCategories((c.data ?? []) as Category[])
    setAllergens((a.data ?? []) as Allergen[])
    setSlots((t.data ?? []) as Slot[])
    invalidate('menu'); invalidate('weekend')
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { void load() }, [load])

  async function patch(r: Row, p: Partial<WeekendMenu>, msg: string) {
    const { error } = await supabase.from('weekend_menus').update(p).eq('id', r.id)
    if (error) return toast.fail(error)
    toast.ok(msg); void load()
  }

  async function publish(r: Row) {
    if (!r.is_published) {
      const v = r.menu_items.item_variants.filter((x) => x.is_available)
      const priced = v.length ? v.every((x) => (x.price_pence ?? r.menu_items.base_price_pence) !== null) : r.menu_items.base_price_pence !== null
      if (!priced && !confirm(`${r.menu_items.name} has portions without a price. It will show on the website as "Price to be confirmed" and customers won't be able to order it until you add prices. Publish anyway?`)) return
    }
    await patch(r, { is_published: !r.is_published }, r.is_published ? 'Unpublished: hidden from the website' : 'Published: now on the website')
  }

  const weekendCat = categories.find((c) => c.slug === 'weekend-feasts')

  return (
    <div>
      <PageHeader title="Weekend Set Menus">
        <button onClick={() => setEditDish('new')} className="btn-primary"><Plus className="h-4 w-4" /> New set menu</button>
      </PageHeader>
      <p className="mb-6 max-w-3xl text-sm text-ink/65">
        Create set menus for Saturday, Sunday or both. Customers only see <strong>published</strong> menus, and can only order them for dates that are open: before the cut-off, within the dates you set, and while places remain. When the maximum is reached for a date, that date closes automatically.
      </p>
      {loading ? <p className="text-ink/60">Loading…</p> : !rows.length ? <p className="card p-6 text-ink/60">No weekend set menus yet.</p> : (
        <div className="space-y-4">
          {rows.map((r) => {
            const m = r.menu_items
            const dates = status.filter((d) => d.menu_item_id === r.menu_item_id).slice(0, 6)
            const variants = [...m.item_variants].filter((v) => v.is_available).sort((a, b) => a.sort_order - b.sort_order)
            const retiredCount = m.item_variants.length - variants.length
            return (
              <article key={r.id} className="card overflow-hidden">
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
                  {m.image_url ? <img src={m.image_url} alt="" className="h-28 w-full rounded-xl object-cover sm:w-40" /> : <div className="pattern-bg h-28 w-full rounded-xl sm:w-40" />}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-2xl font-semibold text-emerald-900">{m.name}</h2>
                      {r.is_published ? <span className="chip bg-emerald-100 text-emerald-800">Published</span> : <span className="chip bg-ink/10 text-ink/70">Not published</span>}
                      {r.ordering_paused && <span className="chip bg-red-100 text-chilli">Ordering paused</span>}
                      {!m.is_available && <span className="chip bg-red-100 text-chilli">Marked unavailable</span>}
                    </div>
                    <p className="mt-1 text-sm text-ink/70">
                      <CalendarDays className="mr-1 inline h-4 w-4" />{daysLabel(r.days) ?? 'Every day'}
                      {(r.available_from || r.available_until) && <> · {r.available_from ? `from ${formatDate(r.available_from)}` : ''}{r.available_until ? ` until ${formatDate(r.available_until)}` : ''}</>}
                    </p>
                    <p className="text-sm text-ink/70">
                      {r.cutoff_weekday !== null && r.cutoff_time ? `Orders close ${DAY_NAMES[r.cutoff_weekday]} ${r.cutoff_time.slice(0, 5)} before each date` : 'No order cut-off set'}
                      {' · '}{r.max_orders_per_day ? `Max ${r.max_orders_per_day} per day` : 'No daily maximum'}
                      {' · '}{[r.collection_enabled && 'Collection', r.delivery_enabled && 'Delivery'].filter(Boolean).join(' & ') || 'No collection or delivery'}
                      {r.delivery_fee_pence !== null && ` · Delivery ${gbp(r.delivery_fee_pence)}`}
                    </p>
                    <p className="mt-1 text-sm">
                      {r.pricing_mode === 'per_person' ? `Per person: ${priceLabel(r.price_per_person_pence ?? null)}` : variants.length ? variants.map((v) => `${v.name}${v.serves ? ` (serves ${v.serves})` : ''}: ${priceLabel(v.price_pence ?? m.base_price_pence)}`).join(' · ') : priceLabel(m.base_price_pence)}
                    </p>
                    {retiredCount > 0 && <p className="text-xs text-ink/50">{retiredCount} retired size{retiredCount === 1 ? '' : 's'} kept for order history</p>}
                    <FeastSummary row={r} groups={feastSummary.groups} />
                  </div>
                </div>
                {r.is_published && (
                  <div className="border-t border-emerald-900/10 bg-cream-100/60 px-4 py-3 sm:px-5">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink/50">Upcoming dates</p>
                    {dates.length ? (
                      <div className="flex flex-wrap gap-2">
                        {dates.map((d) => (
                          <div key={d.service_date} className={`rounded-lg px-3 py-2 text-xs ring-1 ${d.is_open ? 'bg-white ring-emerald-900/10' : 'bg-red-50 ring-red-200'}`}>
                            <p className="font-semibold">{formatDate(d.service_date)}</p>
                            <p>{d.sold} ordered{d.max_orders !== null ? ` / ${d.max_orders}` : ''}</p>
                            <p className={d.is_open ? 'text-emerald-800' : 'text-chilli'}>{d.is_open ? (d.cutoff_at ? `Open until ${fmtCutoff(d.cutoff_at)}` : 'Open') : d.reason === 'sold_out' ? 'Sold out' : d.reason === 'closed' ? 'Orders closed' : 'Paused'}</p>
                          </div>
                        ))}
                      </div>
                    ) : <p className="text-sm text-ink/60">No dates in the next month. Check the days and date range.</p>}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 border-t border-emerald-900/10 p-3 sm:px-5">
                  <button onClick={() => setEditDish(m)} className="btn-outline py-2"><Pencil className="h-4 w-4" /> Name, photo, dishes &amp; prices</button>
                  <button onClick={() => setEditChoices(r)} className="btn-primary py-2"><ListChecks className="h-4 w-4" /> Choices &amp; pricing</button>
                  <button onClick={() => setEditSettings(r)} className="btn-outline py-2"><Settings2 className="h-4 w-4" /> Dates, cut-off &amp; capacity</button>
                  <button onClick={() => { invalidate('feast'); setTestItem({ ...m, item_variants: [...m.item_variants].sort((a, b) => a.sort_order - b.sort_order) }) }} className="btn-ghost py-2" title="Opens the real customer pop-up. Only visible to staff."><MonitorSmartphone className="h-4 w-4" /> Test customer pop-up</button>
                  <button onClick={() => publish(r)} className={r.is_published ? 'btn-ghost py-2' : 'btn-primary py-2'}>{r.is_published ? <><EyeOff className="h-4 w-4" /> Unpublish</> : <><Eye className="h-4 w-4" /> Publish</>}</button>
                  <button onClick={() => patch(r, { ordering_paused: !r.ordering_paused }, r.ordering_paused ? 'Ordering resumed' : 'Ordering paused')} className="btn-ghost py-2">{r.ordering_paused ? <><Play className="h-4 w-4" /> Resume ordering</> : <><Pause className="h-4 w-4" /> Pause ordering</>}</button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {editDish && (
        <DishEditor
          item={editDish === 'new' ? null : editDish}
          setMenu
          categories={categories}
          allergens={allergens}
          defaultCategoryId={weekendCat?.id}
          onCreated={async (id) => {
            const { error } = await supabase.from('weekend_menus').insert({ menu_item_id: id, days: [6, 0], is_published: false })
            if (error) throw error
          }}
          onClose={() => setEditDish(null)}
          onSaved={() => { setEditDish(null); void load(); toast.ok(editDish === 'new' ? 'Set menu created. Set its dates and capacity, then publish it.' : 'Saved') }}
          toast={toast}
        />
      )}
      {editSettings && <SettingsEditor row={editSettings} slots={slots} onClose={() => setEditSettings(null)} onSaved={() => { setEditSettings(null); void load(); toast.ok('Set menu settings saved') }} toast={toast} />}
      {testItem && <DishOptionsModal item={testItem} onClose={() => setTestItem(null)} />}
      {editChoices && <FeastChoicesEditor row={editChoices} onClose={() => { setEditChoices(null); void load() }} onChanged={() => { void feastSummary.reload() }} toast={toast} />}
      {toast.node}
    </div>
  )
}

function SettingsEditor({ row, slots, onClose, onSaved, toast }: { row: Row; slots: Slot[]; onClose: () => void; onSaved: () => void; toast: Toast }) {
  const [f, setF] = useState({
    days: row.days, from: row.available_from ?? '', until: row.available_until ?? '',
    cutoffDay: row.cutoff_weekday === null ? '' : String(row.cutoff_weekday), cutoffTime: row.cutoff_time?.slice(0, 5) ?? '20:00',
    max: row.max_orders_per_day?.toString() ?? '', collection: row.collection_enabled, delivery: row.delivery_enabled,
    collSlots: row.collection_slot_ids, delSlots: row.delivery_slot_ids, fee: toPounds(row.delivery_fee_pence),
    sides: row.sides.join('\n'),
  })
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!f.days.length) return toast.fail({ message: 'Choose at least one day.' })
    if (f.from && f.until && f.until < f.from) return toast.fail({ message: 'The end date must be after the start date.' })
    if (f.max && !(Number(f.max) > 0)) return toast.fail({ message: 'Maximum orders must be a number above 0, or blank for no limit.' })
    if (f.fee.trim() && toPence(f.fee) === null) return toast.fail({ message: 'Delivery charge must be a number, e.g. 4.50, or blank.' })
    if (!f.collection && !f.delivery) return toast.fail({ message: 'Allow collection, delivery or both.' })
    setBusy(true)
    const { error } = await supabase.from('weekend_menus').update({
      days: f.days, available_from: f.from || null, available_until: f.until || null,
      cutoff_weekday: f.cutoffDay === '' ? null : Number(f.cutoffDay), cutoff_time: f.cutoffDay === '' ? null : f.cutoffTime,
      max_orders_per_day: f.max ? Math.floor(Number(f.max)) : null,
      collection_enabled: f.collection, delivery_enabled: f.delivery,
      collection_slot_ids: f.collSlots && f.collSlots.length ? f.collSlots : null,
      delivery_slot_ids: f.delSlots && f.delSlots.length ? f.delSlots : null,
      delivery_fee_pence: f.fee.trim() ? toPence(f.fee) : null,
      sides: f.sides.split('\n').map((x) => x.trim()).filter(Boolean),
    }).eq('id', row.id)
    setBusy(false)
    if (error) return toast.fail(error)
    onSaved()
  }

  const SlotPicker = ({ kind }: { kind: 'collection' | 'delivery' }) => {
    const chosen = kind === 'collection' ? f.collSlots : f.delSlots
    const set = (v: string[] | null) => setF((s) => (kind === 'collection' ? { ...s, collSlots: v } : { ...s, delSlots: v }))
    const list = slots.filter((s) => s.fulfilment === kind && s.is_active && f.days.includes(s.day_of_week))
    return (
      <div className="rounded-xl border border-emerald-900/10 p-3">
        <label className="flex items-center gap-2 text-sm"><input type="radio" checked={chosen === null} onChange={() => set(null)} /> All {kind} times on these days</label>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" checked={chosen !== null} onChange={() => set(chosen ?? [])} /> Only selected times</label>
        {chosen !== null && (
          list.length ? (
            <div className="mt-2 space-y-2">
              {f.days.map((d) => {
                const ds = list.filter((s) => s.day_of_week === d)
                if (!ds.length) return null
                return (
                  <div key={d}>
                    <p className="text-xs font-semibold text-ink/60">{DAY_NAMES[d]}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {ds.map((s) => (
                        <label key={s.id} className={`chip cursor-pointer border px-2.5 py-1 ${chosen.includes(s.id) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}>
                          <input type="checkbox" className="sr-only" checked={chosen.includes(s.id)} onChange={(e) => set(e.target.checked ? [...chosen, s.id] : chosen.filter((x) => x !== s.id))} />
                          {s.slot_start.slice(0, 5)}
                        </label>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : <p className="mt-2 text-xs text-amber-800">No active {kind} time slots on these days yet. Create them under {kind === 'collection' ? 'Collection' : 'Delivery'} Management.</p>
        )}
      </div>
    )
  }

  return (
    <Modal title={`${row.menu_items.name}: dates & capacity`} onClose={onClose} wide>
      <div className="space-y-5">
        <div>
          <p className="label">Days</p>
          <div className="flex flex-wrap gap-2">
            {[6, 0, 1, 2, 3, 4, 5].map((d) => (
              <label key={d} className={`chip cursor-pointer border px-3 py-1.5 text-sm ${f.days.includes(d) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}>
                <input type="checkbox" className="sr-only" checked={f.days.includes(d)} onChange={(e) => setF({ ...f, days: e.target.checked ? [...f.days, d] : f.days.filter((x) => x !== d) })} />{DAY_NAMES[d]}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Available from (optional)"><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Available until (optional)"><input type="date" className="input" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Order cut-off" hint="Orders for each date close at this time on the chosen day before it (UK time).">
            <select className="input" value={f.cutoffDay} onChange={(e) => setF({ ...f, cutoffDay: e.target.value })}>
              <option value="">No cut-off (normal preparation time)</option>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{DAY_NAMES[d]}</option>)}
            </select>
          </Field>
          {f.cutoffDay !== '' && <Field label="Cut-off time"><input type="time" className="input" value={f.cutoffTime} onChange={(e) => setF({ ...f, cutoffTime: e.target.value })} /></Field>}
        </div>
        <Field label="Maximum orders per day" hint="Counted in portions across all orders for that date. Blank means no limit. Ordering for a date stops automatically when it is reached.">
          <input className="input max-w-[200px]" inputMode="numeric" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value.replace(/\D/g, '') })} placeholder="No limit" />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Toggle checked={f.collection} onChange={(v) => setF({ ...f, collection: v })} label="Collection" />
            {f.collection && <SlotPicker kind="collection" />}
          </div>
          <div>
            <Toggle checked={f.delivery} onChange={(v) => setF({ ...f, delivery: v })} label="Delivery" />
            {f.delivery && (
              <>
                <SlotPicker kind="delivery" />
                <div className="mt-3"><Field label="Delivery charge for this set menu (£)" hint="Leave blank to use the normal delivery area charge."><input className="input" inputMode="decimal" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} placeholder="Area charge" /></Field></div>
              </>
            )}
          </div>
        </div>
        <Field label="Sides (optional)" hint="One per line. Shown on the menu card under the dishes."><textarea className="input" rows={3} value={f.sides} onChange={(e) => setF({ ...f, sides: e.target.value })} /></Field>
        <p className="text-xs text-ink/55">Name, description, photos, dishes, portion sizes and prices are edited with the <strong>Name, photo, dishes &amp; prices</strong> button.</p>
        <div className="flex justify-end gap-2 border-t border-emerald-900/10 pt-4"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </Modal>
  )
}

