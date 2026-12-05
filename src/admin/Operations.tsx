import { useCallback, useEffect, useState } from 'react'
import { Plus, Trash2, Pencil } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { formatDate, gbp, toPence, toPounds } from '@/lib/format'
import { DAY_NAMES, type OpeningHour, type Settings } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'

type Toast = ReturnType<typeof useToast>

function useSettingsRow(toast: Toast) {
  const [s, setS] = useState<Settings | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('restaurant_settings').select('*').eq('id', 1).single()
    setS(data as Settings)
  }, [])
  useEffect(() => { void load() }, [load])
  const save = async (patch: Partial<Settings>, msg = 'Saved') => {
    const { error } = await supabase.from('restaurant_settings').update(patch).eq('id', 1)
    if (error) return toast.fail(error)
    invalidate('settings')
    setS((cur) => (cur ? { ...cur, ...patch } : cur))
    toast.ok(msg)
  }
  return { s, save }
}

// ---------------- Delivery & slots ----------------
interface Zone { id: string; name: string; delivery_fee_pence: number; min_order_pence: number; free_delivery_over_pence: number | null; is_active: boolean; delivery_postcodes: { id: string; outward_code: string }[] }
interface Slot { id: string; fulfilment: 'collection' | 'delivery'; day_of_week: number; slot_start: string; slot_end: string; max_orders: number; is_active: boolean }

export const DeliveryAdmin = () => <FulfilmentAdmin mode="delivery" />
export const CollectionAdmin = () => <FulfilmentAdmin mode="collection" />

function FulfilmentAdmin({ mode }: { mode: 'collection' | 'delivery' }) {
  const toast = useToast()
  const { s, save } = useSettingsRow(toast)
  const [zones, setZones] = useState<Zone[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [editZone, setEditZone] = useState<Zone | 'new' | null>(null)
  const [gen, setGen] = useState(false)

  const load = useCallback(async () => {
    const [z, t] = await Promise.all([
      mode === 'delivery' ? supabase.from('delivery_zones').select('*, delivery_postcodes(id, outward_code)').order('sort_order') : Promise.resolve({ data: [] }),
      supabase.from('time_slots').select('*').eq('fulfilment', mode).order('day_of_week').order('slot_start'),
    ])
    setZones((z.data ?? []) as Zone[]); setSlots((t.data ?? []) as Slot[])
  }, [mode])
  useEffect(() => { void load() }, [load])

  async function deleteSlots(ids: string[]) {
    if (!ids.length || !confirm(`Delete ${ids.length} time slot(s)?`)) return
    const { error } = await supabase.from('time_slots').delete().in('id', ids)
    if (error) return toast.fail(error)
    toast.ok('Deleted'); void load()
  }
  async function setDayMax(ids: string[], max: number) {
    if (!ids.length || !(max >= 1)) return
    const { error } = await supabase.from('time_slots').update({ max_orders: max }).in('id', ids)
    if (error) return toast.fail(error)
    toast.ok(`Maximum set to ${max} orders per slot`); void load()
  }
  async function toggleSlot(t: Slot) {
    const { error } = await supabase.from('time_slots').update({ is_active: !t.is_active }).eq('id', t.id)
    if (error) return toast.fail(error)
    void load()
  }

  const title = mode === 'delivery' ? 'Delivery Management' : 'Collection Management'
  return (
    <div>
      <PageHeader title={title} />
      {s && (
        <div className="card mb-8 p-5">
          {mode === 'delivery' ? (
            <>
              <Toggle checked={s.delivery_enabled} onChange={(v) => save({ delivery_enabled: v }, v ? 'Delivery is ON' : 'Delivery switched off')} label="Delivery available" hint="Switch off to offer collection only (e.g. no driver today)." />
              <p className="mt-2 text-xs text-ink/55">Delivery charges, minimum orders and free-delivery thresholds are set per area below. Weekend set menus can have their own delivery charge.</p>
            </>
          ) : (
            <>
              <Toggle checked={s.collection_enabled} onChange={(v) => save({ collection_enabled: v }, v ? 'Collection is ON' : 'Collection switched off')} label="Collection available" />
              <Toggle checked={s.pay_on_collection_enabled} onChange={(v) => save({ pay_on_collection_enabled: v }, v ? 'Pay on collection allowed' : 'Pay on collection switched off')} label="Allow pay on collection" hint="Customers can choose to pay in person when they collect." />
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <Field label="Minimum collection order (£)"><input className="input" defaultValue={toPounds(s.min_collection_order_pence)} onBlur={(e) => save({ min_collection_order_pence: toPence(e.target.value) ?? 0 })} /></Field>
                <Field label="Collection address" hint="Edit under Restaurant Settings."><p className="input bg-cream-100 text-ink/70">{s.address || 'Not set yet'}</p></Field>
              </div>
            </>
          )}
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Preparation time (minutes)" hint="Applies to collection and delivery. The earliest slot today is at least this far away."><input type="number" className="input" defaultValue={s.order_lead_minutes} onBlur={(e) => save({ order_lead_minutes: Math.max(0, Number(e.target.value)) })} /></Field>
            <Field label="Days ahead customers can order" hint="Applies to collection and delivery. Weekend set menus can be ordered up to 31 days ahead."><input type="number" min={0} max={14} className="input" defaultValue={s.max_days_ahead} onBlur={(e) => save({ max_days_ahead: Math.min(14, Math.max(0, Number(e.target.value))) })} /></Field>
          </div>
        </div>
      )}

      {mode === 'delivery' && (
        <>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold text-emerald-900">Delivery areas &amp; charges</h2><button onClick={() => setEditZone('new')} className="btn-primary"><Plus className="h-4 w-4" /> Add area</button></div>
          <p className="mb-3 text-sm text-ink/60">Customers can only choose delivery if the first part of their postcode (e.g. <strong>G3</strong> from G3 8AB) is listed in an active area. Everyone else is offered collection.</p>
          <div className="mb-10 grid gap-3 md:grid-cols-2">
            {zones.map((z) => (
              <div key={z.id} className="card p-4">
                <div className="flex items-start justify-between">
                  <div><p className="font-semibold">{z.name} {!z.is_active && <span className="chip bg-ink/10">Off</span>}</p><p className="text-sm text-ink/60">Fee {gbp(z.delivery_fee_pence)} · Min {gbp(z.min_order_pence)}{z.free_delivery_over_pence !== null && ` · Free over ${gbp(z.free_delivery_over_pence)}`}</p></div>
                  <button onClick={() => setEditZone(z)} className="btn-outline py-1.5" aria-label={`Edit ${z.name}`}><Pencil className="h-4 w-4" /></button>
                </div>
                <p className="mt-2 text-sm"><span className="text-ink/60">Postcodes:</span> {z.delivery_postcodes.map((p) => p.outward_code).sort().join(', ') || 'none yet'}</p>
              </div>
            ))}
            {!zones.length && <p className="card p-4 text-sm text-ink/60">No delivery areas yet. Delivery won't be offered until you add one.</p>}
          </div>
        </>
      )}

      <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold text-emerald-900">{mode === 'delivery' ? 'Delivery' : 'Collection'} time slots</h2><button onClick={() => setGen(true)} className="btn-primary"><Plus className="h-4 w-4" /> Create slots</button></div>
      <p className="mb-3 text-sm text-ink/60">Slots only appear on days you are open (Opening Hours) and within your opening times. Tap a time to switch it off or on. When a slot reaches its maximum orders, it stops being offered.</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          const list = slots.filter((x) => x.day_of_week === d)
          return (
            <div key={d} className="card p-3 text-sm">
              <div className="mb-2 flex items-center justify-between"><span className="font-medium">{DAY_NAMES[d]}</span>{list.length > 0 && <button onClick={() => deleteSlots(list.map((x) => x.id))} className="text-xs text-chilli">Clear day</button>}</div>
              {list.length ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((t) => (
                      <button key={t.id} onClick={() => toggleSlot(t)} title={t.is_active ? 'On: click to switch off' : 'Off: click to switch on'} className={`chip border px-2 py-1 ${t.is_active ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-ink/15 bg-ink/5 text-ink/40 line-through'}`}>{t.slot_start.slice(0, 5)}</button>
                    ))}
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs text-ink/65">Max orders per slot
                    <input type="number" min={1} defaultValue={list[0].max_orders} key={list.map((x) => x.max_orders).join()} onBlur={(e) => { const n = Math.floor(Number(e.target.value)); if (n !== list[0].max_orders || list.some((x) => x.max_orders !== n)) void setDayMax(list.map((x) => x.id), n) }} className="input w-20 !py-1" />
                  </label>
                </>
              ) : <p className="text-ink/50">No slots</p>}
            </div>
          )
        })}
      </div>
      {editZone && <ZoneEditor zone={editZone === 'new' ? null : editZone} onClose={() => setEditZone(null)} onSaved={() => { setEditZone(null); void load(); toast.ok('Saved') }} toast={toast} />}
      {gen && <SlotGenerator fixed={mode} onClose={() => setGen(false)} onSaved={(n) => { setGen(false); void load(); toast.ok(`${n} slots saved`) }} toast={toast} />}
      {toast.node}
    </div>
  )
}

function ZoneEditor({ zone, onClose, onSaved, toast }: { zone: Zone | null; onClose: () => void; onSaved: () => void; toast: Toast }) {
  const [f, setF] = useState({ name: zone?.name ?? '', fee: toPounds(zone?.delivery_fee_pence ?? 0), min: toPounds(zone?.min_order_pence ?? 0), free: toPounds(zone?.free_delivery_over_pence), is_active: zone?.is_active ?? true, codes: (zone?.delivery_postcodes ?? []).map((p) => p.outward_code).sort().join(', ') })
  async function save() {
    const codes = [...new Set(f.codes.toUpperCase().split(/[\s,;]+/).filter(Boolean))]
    const bad = codes.filter((c) => !/^[A-Z]{1,2}[0-9][0-9A-Z]?$/.test(c))
    if (bad.length) return toast.fail({ message: `These don't look like postcode areas: ${bad.join(', ')}. Use the first part only, e.g. G3` })
    const payload = { name: f.name.trim(), delivery_fee_pence: toPence(f.fee) ?? 0, min_order_pence: toPence(f.min) ?? 0, free_delivery_over_pence: toPence(f.free), is_active: f.is_active }
    let id = zone?.id
    if (zone) { const { error } = await supabase.from('delivery_zones').update(payload).eq('id', zone.id); if (error) return toast.fail(error) }
    else { const { data, error } = await supabase.from('delivery_zones').insert(payload).select('id').single(); if (error) return toast.fail(error); id = data.id }
    await supabase.from('delivery_postcodes').delete().eq('zone_id', id!)
    if (codes.length) {
      const { error } = await supabase.from('delivery_postcodes').insert(codes.map((c) => ({ zone_id: id!, outward_code: c })))
      if (error) return toast.fail({ message: error.code === '23505' ? 'One of those postcodes is already in another area.' : error.message })
    }
    onSaved()
  }
  async function remove() {
    if (!zone || !confirm(`Delete "${zone.name}"?`)) return
    const { error } = await supabase.from('delivery_zones').delete().eq('id', zone.id)
    if (error) return toast.fail(error)
    onSaved()
  }
  return (
    <Modal title={zone ? 'Edit delivery area' : 'New delivery area'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Area name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. West End" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Fee (£)"><input className="input" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></Field>
          <Field label="Min order (£)"><input className="input" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
          <Field label="Free over (£)"><input className="input" value={f.free} onChange={(e) => setF({ ...f, free: e.target.value })} placeholder="optional" /></Field>
        </div>
        <Field label="Postcode areas" hint="First part of the postcode, separated by commas, e.g. G3, G11, G12"><textarea className="input" rows={3} value={f.codes} onChange={(e) => setF({ ...f, codes: e.target.value })} /></Field>
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" />
        <div className="flex justify-between pt-2">{zone ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}<button onClick={save} disabled={!f.name.trim()} className="btn-primary">Save</button></div>
      </div>
    </Modal>
  )
}

function SlotGenerator({ fixed, onClose, onSaved, toast }: { fixed: 'collection' | 'delivery'; onClose: () => void; onSaved: (n: number) => void; toast: Toast }) {
  const [f, setF] = useState({ fulfilment: fixed, days: [1, 2, 3, 4, 5, 6, 0] as number[], start: '17:00', end: '21:00', interval: 30, max: 5, replace: true })
  async function save() {
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
    const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
    const s = toMin(f.start), e = toMin(f.end)
    if (e <= s || f.interval < 5) return toast.fail({ message: 'End time must be after start time.' })
    if (!f.days.length) return toast.fail({ message: 'Choose at least one day.' })
    const rows = []
    for (const d of f.days) for (let m = s; m + f.interval <= e; m += f.interval) rows.push({ fulfilment: f.fulfilment, day_of_week: d, slot_start: fmt(m), slot_end: fmt(m + f.interval), max_orders: f.max, is_active: true })
    if (f.replace) await supabase.from('time_slots').delete().eq('fulfilment', f.fulfilment).in('day_of_week', f.days)
    const { error } = await supabase.from('time_slots').upsert(rows, { onConflict: 'fulfilment,day_of_week,slot_start' })
    if (error) return toast.fail(error)
    onSaved(rows.length)
  }
  return (
    <Modal title="Create time slots" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink/65">Creates <strong>{f.fulfilment}</strong> slots.</p>
        <div><p className="label">Days</p><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5, 6, 0].map((d) => (
          <label key={d} className={`chip cursor-pointer border px-3 py-1.5 ${f.days.includes(d) ? 'border-emerald-700 bg-emerald-100' : 'border-emerald-900/15'}`}><input type="checkbox" className="sr-only" checked={f.days.includes(d)} onChange={(e) => setF({ ...f, days: e.target.checked ? [...f.days, d] : f.days.filter((x) => x !== d) })} />{DAY_NAMES[d].slice(0, 3)}</label>
        ))}</div></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="First slot starts"><input type="time" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Last slot ends"><input type="time" className="input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
          <Field label="Slot length (minutes)"><select className="input" value={f.interval} onChange={(e) => setF({ ...f, interval: Number(e.target.value) })}>{[15, 20, 30, 45, 60].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          <Field label="Max orders per slot"><input type="number" min={1} className="input" value={f.max} onChange={(e) => setF({ ...f, max: Math.max(1, Number(e.target.value)) })} /></Field>
        </div>
        <Toggle checked={f.replace} onChange={(v) => setF({ ...f, replace: v })} label="Replace existing slots on these days" />
        <div className="flex justify-end"><button onClick={save} className="btn-primary">Save slots</button></div>
      </div>
    </Modal>
  )
}

// ---------------- Opening hours ----------------
export function HoursAdmin() {
  const toast = useToast()
  const { s, save } = useSettingsRow(toast)
  const [hours, setHours] = useState<OpeningHour[]>([])
  const [closures, setClosures] = useState<{ id: string; closure_date: string; reason: string | null; applies_to: string }[]>([])
  const [newApplies, setNewApplies] = useState('all')
  const [newDate, setNewDate] = useState('')
  const [newReason, setNewReason] = useState('')

  const load = useCallback(async () => {
    const [h, c] = await Promise.all([
      supabase.from('opening_hours').select('*').order('day_of_week'),
      supabase.from('holiday_closures').select('*').gte('closure_date', new Date().toISOString().slice(0, 10)).order('closure_date'),
    ])
    setHours((h.data ?? []) as OpeningHour[]); setClosures(c.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  async function saveHours() {
    for (const h of hours) {
      if (!h.is_closed && (!h.opens_at || !h.closes_at || h.closes_at <= h.opens_at)) return toast.fail({ message: `Check the times for ${DAY_NAMES[h.day_of_week]}.` })
    }
    const { error } = await supabase.from('opening_hours').upsert(hours.map((h) => ({ day_of_week: h.day_of_week, opens_at: h.is_closed ? null : h.opens_at, closes_at: h.is_closed ? null : h.closes_at, is_closed: h.is_closed })))
    if (error) return toast.fail(error)
    invalidate('hours'); toast.ok('Opening hours saved')
  }
  async function addClosure() {
    if (!newDate) return
    const { error } = await supabase.from('holiday_closures').insert({ closure_date: newDate, reason: newReason || null, applies_to: newApplies })
    if (error) return toast.fail(error)
    setNewDate(''); setNewReason(''); setNewApplies('all'); void load()
  }

  return (
    <div>
      <PageHeader title="Opening Hours" />
      <p className="mb-4 text-sm text-ink/60">Customers can only choose times on days you're open. Use a temporary closure for holidays or unexpected days off.</p>
      {s && (
        <div className="card mb-6 p-5">
          <h2 className="mb-1 font-display text-xl font-semibold text-emerald-900">Online ordering</h2>
          <Toggle checked={s.online_ordering_enabled} onChange={(v) => save({ online_ordering_enabled: v }, v ? 'Online ordering is ON' : 'Online ordering paused')} label="Accept online orders" hint="Turn off to pause all new orders (e.g. while you are busy). The menu stays visible." />
          <Toggle checked={s.kitchen_closed} onChange={(v) => save({ kitchen_closed: v }, v ? 'Kitchen marked closed' : 'Kitchen open')} label="Kitchen closed right now" hint="Use for unexpected closures. Customers see the message below." />
          <Field label="Closed message"><input className="input" defaultValue={s.kitchen_closed_message ?? ''} placeholder="e.g. We're closed today. Back tomorrow at 5pm!" onBlur={(e) => save({ kitchen_closed_message: e.target.value || null })} /></Field>
        </div>
      )}
      <div className="card mb-6 p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Weekly hours</h2>
        <div className="space-y-2">
          {[1, 2, 3, 4, 5, 6, 0].map((d) => {
            const h = hours.find((x) => x.day_of_week === d)
            if (!h) return null
            const upd = (p: Partial<OpeningHour>) => setHours(hours.map((x) => (x.day_of_week === d ? { ...x, ...p } : x)))
            return (
              <div key={d} className="flex flex-wrap items-center gap-3">
                <span className="w-28 font-medium">{DAY_NAMES[d]}</span>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!h.is_closed} onChange={(e) => upd({ is_closed: !e.target.checked, opens_at: h.opens_at ?? '17:00', closes_at: h.closes_at ?? '22:00' })} /> Open</label>
                {!h.is_closed && <>
                  <input type="time" className="input w-32" value={h.opens_at?.slice(0, 5) ?? ''} onChange={(e) => upd({ opens_at: e.target.value })} />
                  <span>to</span>
                  <input type="time" className="input w-32" value={h.closes_at?.slice(0, 5) ?? ''} onChange={(e) => upd({ closes_at: e.target.value })} />
                </>}
              </div>
            )
          })}
        </div>
        <button onClick={saveHours} className="btn-primary mt-4">Save hours</button>
      </div>
      <div className="card p-5">
        <h2 className="mb-1 font-display text-xl font-semibold text-emerald-900">Blocked dates (closures &amp; holidays)</h2>
        <p className="mb-3 text-sm text-ink/60">Block a date for everything, or only for one kind of order (e.g. fully booked for catering but still open for regular orders).</p>
        <div className="flex flex-wrap gap-2">
          <input type="date" className="input w-44" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
          <input className="input flex-1" placeholder="Reason (optional)" value={newReason} onChange={(e) => setNewReason(e.target.value)} />
          <select className="input w-auto" value={newApplies} onChange={(e) => setNewApplies(e.target.value)} aria-label="Applies to"><option value="all">All orders</option><option value="regular">Regular &amp; weekend only</option><option value="special">Special orders only</option><option value="event">Event catering only</option></select>
          <button onClick={addClosure} className="btn-primary"><Plus className="h-4 w-4" /> Add</button>
        </div>
        <ul className="mt-3 divide-y divide-emerald-900/5">
          {closures.map((c) => (
            <li key={c.id} className="flex items-center justify-between py-2 text-sm"><span>{formatDate(c.closure_date)} {c.reason && `· ${c.reason}`} <span className="chip ml-1 bg-cream-200">{({ all: 'All orders', regular: 'Regular & weekend', special: 'Special orders', event: 'Event catering' } as Record<string, string>)[c.applies_to] ?? c.applies_to}</span></span><button onClick={async () => { await supabase.from('holiday_closures').delete().eq('id', c.id); void load() }} className="text-chilli"><Trash2 className="h-4 w-4" /></button></li>
          ))}
          {!closures.length && <li className="py-2 text-sm text-ink/50">No upcoming closures.</li>}
        </ul>
      </div>
      {toast.node}
    </div>
  )
}

// ---------------- Promotions ----------------
interface Code { id: string; code: string; description: string | null; discount_type: 'percentage' | 'fixed'; value: number; min_order_pence: number; starts_at: string | null; expires_at: string | null; max_uses: number | null; uses_count: number; is_active: boolean }

export function PromotionsAdmin() {
  const toast = useToast()
  const [codes, setCodes] = useState<Code[]>([])
  const [edit, setEdit] = useState<Code | 'new' | null>(null)
  const load = useCallback(async () => { const { data } = await supabase.from('discount_codes').select('*').order('created_at', { ascending: false }); setCodes((data ?? []) as Code[]) }, [])
  useEffect(() => { void load() }, [load])
  return (
    <div>
      <PageHeader title="Special Offers"><button onClick={() => setEdit('new')} className="btn-primary"><Plus className="h-4 w-4" /> New code</button></PageHeader>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase text-ink/50"><tr><th className="p-3">Code</th><th className="p-3">Discount</th><th className="p-3">Min order</th><th className="p-3">Expires</th><th className="p-3">Used</th><th className="p-3">Status</th><th /></tr></thead>
          <tbody>
            {codes.map((c) => (
              <tr key={c.id} className="border-b border-emerald-900/5">
                <td className="p-3 font-mono font-semibold">{c.code}</td>
                <td className="p-3">{c.discount_type === 'percentage' ? `${c.value}%` : gbp(c.value)}</td>
                <td className="p-3">{c.min_order_pence ? gbp(c.min_order_pence) : '–'}</td>
                <td className="p-3">{c.expires_at ? new Date(c.expires_at).toLocaleDateString('en-GB') : 'Never'}</td>
                <td className="p-3">{c.uses_count}{c.max_uses ? ` / ${c.max_uses}` : ''}</td>
                <td className="p-3">{c.is_active ? <span className="chip bg-emerald-100 text-emerald-800">Active</span> : <span className="chip bg-ink/10">Off</span>}</td>
                <td className="p-3"><button onClick={() => setEdit(c)} className="btn-outline py-1.5"><Pencil className="h-4 w-4" /></button></td>
              </tr>
            ))}
            {!codes.length && <tr><td colSpan={7} className="p-4 text-ink/50">No discount codes yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {edit && <CodeEditor code={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); toast.ok('Saved') }} toast={toast} />}
      {toast.node}
    </div>
  )
}

function CodeEditor({ code, onClose, onSaved, toast }: { code: Code | null; onClose: () => void; onSaved: () => void; toast: Toast }) {
  const [f, setF] = useState({
    code: code?.code ?? '', description: code?.description ?? '', discount_type: code?.discount_type ?? 'percentage' as 'percentage' | 'fixed',
    value: code ? (code.discount_type === 'percentage' ? String(code.value) : toPounds(code.value)) : '10', min: toPounds(code?.min_order_pence ?? 0),
    starts: code?.starts_at?.slice(0, 10) ?? '', expires: code?.expires_at?.slice(0, 10) ?? '', max_uses: code?.max_uses?.toString() ?? '', is_active: code?.is_active ?? true,
  })
  async function save() {
    const value = f.discount_type === 'percentage' ? Math.round(Number(f.value)) : toPence(f.value)
    if (!value || value <= 0 || (f.discount_type === 'percentage' && value > 100)) return toast.fail({ message: 'Enter a valid discount amount.' })
    const payload = {
      code: f.code.trim().toUpperCase().replace(/\s+/g, ''), description: f.description || null, discount_type: f.discount_type, value,
      min_order_pence: toPence(f.min) ?? 0, starts_at: f.starts ? new Date(`${f.starts}T00:00:00`).toISOString() : null,
      expires_at: f.expires ? new Date(`${f.expires}T23:59:59`).toISOString() : null, max_uses: f.max_uses ? Number(f.max_uses) : null, is_active: f.is_active,
    }
    const { error } = code ? await supabase.from('discount_codes').update(payload).eq('id', code.id) : await supabase.from('discount_codes').insert(payload)
    if (error) return toast.fail({ message: error.code === '23505' ? 'That code already exists.' : error.message })
    onSaved()
  }
  return (
    <Modal title={code ? `Edit ${code.code}` : 'New discount code'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Code" hint="Letters and numbers, e.g. WELCOME10"><input className="input font-mono uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Internal note (optional)"><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><select className="input" value={f.discount_type} onChange={(e) => setF({ ...f, discount_type: e.target.value as 'percentage' | 'fixed' })}><option value="percentage">Percentage off</option><option value="fixed">Fixed amount off</option></select></Field>
          <Field label={f.discount_type === 'percentage' ? 'Percent (%)' : 'Amount (£)'}><input className="input" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field label="Minimum order (£)"><input className="input" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
          <Field label="Max total uses"><input className="input" value={f.max_uses} onChange={(e) => setF({ ...f, max_uses: e.target.value.replace(/\D/g, '') })} placeholder="Unlimited" /></Field>
          <Field label="Starts"><input type="date" className="input" value={f.starts} onChange={(e) => setF({ ...f, starts: e.target.value })} /></Field>
          <Field label="Expires"><input type="date" className="input" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></Field>
        </div>
        <Toggle checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} label="Active" />
        <p className="text-xs text-ink/55">Discounts apply to food, not delivery charges.</p>
        <div className="flex justify-end"><button onClick={save} disabled={f.code.trim().length < 3} className="btn-primary">Save</button></div>
      </div>
    </Modal>
  )
}
