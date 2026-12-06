import { useEffect, useState } from 'react'
import { Lock, Plus, Trash2 } from 'lucide-react'
import { loadDeliveryData, olDelete, olInsert, olUpdate, useOlLoad } from '@/lib/officeLunch/api'
import { addDays, isDistrict, isoWeekday, londonToday, mondayOf, normaliseDistrict, rotationWeek, windowsOverlap } from '@/lib/officeLunch/logic'
import { WEEKDAY_SHORT, type OlSettings, type OlWindow, type OlZone, type WindowKind } from '@/lib/officeLunch/types'
import { formatDate, gbp, toPence, toPounds } from '@/lib/format'
import { Field, Modal, Toggle, useToast } from '../shared'
import { OrderingLockedNotice, useOl } from './OfficeLunchAdmin'

type Toast = ReturnType<typeof useToast>
const intOrNull = (s: string) => (s.trim() === '' ? null : Number(s))

async function saveSettings(patch: Partial<OlSettings>, reload: () => Promise<void>, toast: Toast, msg = 'Saved') {
  try { await olUpdate('ol_settings', { id: 1 }, patch as Record<string, unknown>); await reload(); toast.ok(msg) } catch (e) { toast.fail(e) }
}

// ---------------- Rotation Settings ----------------
export function RotationSettings() {
  const { data, reload } = useOl()
  const toast = useToast()
  const s = data.settings
  const [f, setF] = useState({ start: s.rotation_start_monday ?? '', deadline: s.deadline_time.slice(0, 5), days: String(s.days_ahead), cap: s.daily_meal_capacity?.toString() ?? '', perOrder: s.max_meals_per_day_per_order?.toString() ?? '', dup: String(s.duplicate_warning_minutes) })
  useEffect(() => { setF({ start: s.rotation_start_monday ?? '', deadline: s.deadline_time.slice(0, 5), days: String(s.days_ahead), cap: s.daily_meal_capacity?.toString() ?? '', perOrder: s.max_meals_per_day_per_order?.toString() ?? '', dup: String(s.duplicate_warning_minutes) }) }, [s])
  const startOk = f.start === '' || isoWeekday(f.start) === 1
  const preview = Array.from({ length: 8 }, (_, i) => addDays(mondayOf(londonToday()), i * 7))

  async function save() {
    if (!startOk) return toast.fail(new Error('The rotation must start on a Monday.'))
    const days = Number(f.days), cap = intOrNull(f.cap), per = intOrNull(f.perOrder), dup = Number(f.dup)
    if (!Number.isInteger(days) || days < 1 || days > 56) return toast.fail(new Error('Days ahead must be between 1 and 56.'))
    if (cap !== null && (!Number.isInteger(cap) || cap < 1)) return toast.fail(new Error('Daily capacity must be a whole number above 0, or blank.'))
    if (per !== null && (!Number.isInteger(per) || per < 1 || per > 500)) return toast.fail(new Error('Meals per order per day must be between 1 and 500, or blank.'))
    if (!Number.isInteger(dup) || dup < 0 || dup > 240) return toast.fail(new Error('Duplicate warning must be 0 to 240 minutes.'))
    if (f.start !== (s.rotation_start_monday ?? '') && s.rotation_start_monday && !confirm('Changing the start Monday re-labels which week every future date uses. Orders already placed keep their menu. Continue?')) return
    await saveSettings({ rotation_start_monday: f.start || null, deadline_time: `${f.deadline}:00`, days_ahead: days, daily_meal_capacity: cap, max_meals_per_day_per_order: per, duplicate_warning_minutes: dup }, reload, toast)
  }

  return (
    <div className="space-y-6">
      <OrderingLockedNotice />
      <div className="card grid gap-4 p-5 md:grid-cols-2">
        <Field label="Rotation start Monday (Week 1)" hint={startOk ? 'Configured later (decision D1). Every date counts whole weeks from here, cycling Week 1 to 4.' : 'This date is not a Monday.'}><input type="date" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="Ordering deadline time (Glasgow)" hint="On the previous weekday; Monday's deadline is Friday."><input type="time" className="input" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></Field>
        <Field label="How far ahead customers can order (days)" hint="Agreed: 14 days (two weeks)."><input className="input" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} /></Field>
        <Field label="Daily meal capacity" hint="Configured later (D4). Ordering stays impossible while blank."><input className="input" inputMode="numeric" value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
        <Field label="Maximum meals per order per day" hint="Configured later (D12). Blank means no limit beyond capacity."><input className="input" inputMode="numeric" value={f.perOrder} onChange={(e) => setF({ ...f, perOrder: e.target.value })} /></Field>
        <Field label="Duplicate order warning (minutes)" hint="Warns a customer who places the same dates again within this time."><input className="input" inputMode="numeric" value={f.dup} onChange={(e) => setF({ ...f, dup: e.target.value })} /></Field>
        <div className="md:col-span-2"><button onClick={save} className="btn-primary">Save settings</button></div>
      </div>

      <div className="card p-5">
        <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">Next eight weeks</h2>
        {!f.start || !startOk ? <p className="text-sm text-ink/50">Set a start Monday to see which rotation week each week uses.</p> : (
          <ul className="grid gap-2 text-sm sm:grid-cols-4">{preview.map((m) => <li key={m} className="rounded-xl bg-white p-2 ring-1 ring-emerald-900/10">w/c {formatDate(m)}<br /><strong>{rotationWeek(m, f.start) ? `Week ${rotationWeek(m, f.start)}` : 'Before start'}</strong></li>)}</ul>
        )}
      </div>

      <div className="card space-y-1 p-5">
        <h2 className="mb-1 font-display text-xl font-semibold text-emerald-900">Switches</h2>
        <LockedSwitch label="Office Lunch ordering" hint="Locked OFF until the approved checkout and go-live steps. Requires confirming the older checkout has been retired." />
        <LockedSwitch label="Card payment" hint="Locked OFF: card payment is a separate later Stripe stage." />
        <div className="flex items-center justify-between py-2 text-sm"><span><span className="font-medium">Older checkout retired</span><span className="block text-xs text-ink/55">Confirmed only during the approved go-live step.</span></span><span className="chip bg-cream-200">{s.legacy_checkout_retired ? `Confirmed ${s.legacy_checkout_retired_at ? new Date(s.legacy_checkout_retired_at).toLocaleDateString('en-GB') : ''}` : 'Not yet'}</span></div>
        <Toggle checked={s.delivery_enabled} onChange={(v) => saveSettings({ delivery_enabled: v }, reload, toast)} label="Delivery" hint="Offered only when Pay on Delivery is also on." />
        <Toggle checked={s.pay_on_delivery_enabled} onChange={(v) => saveSettings({ pay_on_delivery_enabled: v }, reload, toast)} label="Pay on Delivery" hint="Customer pays when the food is delivered. Recorded as unpaid until staff record the money." />
        <Toggle checked={s.collection_enabled} onChange={(v) => saveSettings({ collection_enabled: v }, reload, toast)} label="Collection" hint="Offered only when Pay on Collection is also on." />
        <Toggle checked={s.pay_on_collection_enabled} onChange={(v) => saveSettings({ pay_on_collection_enabled: v }, reload, toast)} label="Pay on Collection" hint="Recorded as unpaid until staff record the money." />
        <Toggle checked={s.halal_wording_enabled} onChange={(v) => { if (v && !confirm('Only switch on halal wording after supplier verification and preparation arrangements are confirmed. Switch on now?')) return; void saveSettings({ halal_wording_enabled: v }, reload, toast) }} label="Halal wording" hint="Keep OFF until supplier verification and preparation arrangements are confirmed." />
      </div>
      {toast.node}
    </div>
  )
}

function LockedSwitch({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <span><span className="font-medium text-ink">{label}</span><span className="block text-xs text-ink/55">{hint}</span></span>
      <span className="chip shrink-0 bg-ink/10 text-ink/70"><Lock className="mr-1 h-3 w-3" />OFF</span>
    </div>
  )
}

// ---------------- Delivery ----------------
export function DeliverySettings() {
  const { data } = useOl()
  const toast = useToast()
  const d = useOlLoad(loadDeliveryData)
  const [editing, setEditing] = useState<OlZone | 'new' | null>(null)
  const s = data.settings
  if (!d.data) return <p className="text-ink/50">{d.error ?? 'Loading…'}</p>
  const { zones, postcodes, windows } = d.data
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink/70">Office Lunch delivery areas, charges, minimum orders and delivery times. These are separate from your evening delivery settings, which are not changed. Everything starts blank for you to fill in.</p>
      {!(s.delivery_enabled && s.pay_on_delivery_enabled) && <p className="rounded-xl bg-gold-500/10 p-3 text-sm">Delivery isn't offered to customers until both Delivery and Pay on Delivery are switched on in Rotation Settings.</p>}
      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-xl font-semibold text-emerald-900">Delivery zones</h2><button onClick={() => setEditing('new')} className="btn-outline"><Plus className="h-4 w-4" /> Add zone</button></div>
        {zones.length === 0 ? <p className="text-sm text-ink/50">No zones yet.</p> : (
          <div className="space-y-3">
            {zones.map((z) => <ZoneRow key={z.id} z={z} districts={postcodes.filter((p) => p.zone_id === z.id).map((p) => p.district)} allDistricts={postcodes} onEdit={() => setEditing(z)} reload={d.reload} toast={toast} />)}
          </div>
        )}
      </div>
      <WindowsCard kind="delivery" windows={windows.filter((w) => w.kind === 'delivery')} reload={d.reload} toast={toast} />
      {editing && <ZoneModal zone={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await d.reload(); toast.ok('Zone saved') }} onError={toast.fail} />}
      {toast.node}
    </div>
  )
}

function ZoneRow({ z, districts, allDistricts, onEdit, reload, toast }: { z: OlZone; districts: string[]; allDistricts: { district: string; zone_id: string }[]; onEdit: () => void; reload: () => Promise<void>; toast: Toast }) {
  const [add, setAdd] = useState('')
  async function addDistrict() {
    const dist = normaliseDistrict(add)
    if (!isDistrict(dist)) return toast.fail(new Error('Enter a postcode district such as G2 or G61 (not a full postcode).'))
    if (allDistricts.some((p) => p.district === dist)) return toast.fail(new Error(`${dist} already belongs to a zone.`))
    try { await olInsert('ol_delivery_postcodes', { district: dist, zone_id: z.id }); setAdd(''); await reload() } catch (e) { toast.fail(e) }
  }
  async function removeDistrict(dist: string) { try { await olDelete('ol_delivery_postcodes', { district: dist }); await reload() } catch (e) { toast.fail(e) } }
  async function removeZone() { if (!confirm(`Delete the zone ${z.name}?`)) return; try { await olDelete('ol_delivery_zones', { id: z.id }); await reload() } catch (e) { toast.fail(e) } }
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-emerald-900/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-semibold text-emerald-900">{z.name} {!z.is_active && <span className="chip ml-1 bg-cream-200">Off</span>}</p>
          <p className="text-sm text-ink/60">Fee {gbp(z.fee_pence)} per delivery day · Minimum {z.minimum_type === 'meals' ? `${z.minimum_amount} meals` : z.minimum_type === 'value' ? `${gbp(z.minimum_amount ?? 0)} of food` : 'none'} per day</p></div>
        <div className="flex gap-1"><button onClick={onEdit} className="btn-ghost text-sm">Edit</button><button onClick={removeZone} className="btn-ghost text-sm text-chilli" aria-label="Delete zone"><Trash2 className="h-4 w-4" /></button></div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {districts.map((dist) => <span key={dist} className="chip bg-emerald-900/5 px-3 py-1 text-sm">{dist}<button onClick={() => removeDistrict(dist)} className="ml-1 text-ink/40 hover:text-chilli" aria-label={`Remove ${dist}`}>×</button></span>)}
        <input className="input w-28 py-1.5" placeholder="e.g. G2" value={add} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addDistrict()} aria-label="Add postcode district" />
        <button onClick={addDistrict} className="btn-outline px-3 py-1.5 text-sm">Add district</button>
      </div>
    </div>
  )
}

function ZoneModal({ zone, onClose, onSaved, onError }: { zone: OlZone | null; onClose: () => void; onSaved: () => void; onError: (e: unknown) => void }) {
  const [f, setF] = useState({ name: zone?.name ?? '', fee: toPounds(zone?.fee_pence ?? null), type: zone?.minimum_type ?? '', amount: zone?.minimum_type === 'value' ? toPounds(zone.minimum_amount) : zone?.minimum_amount?.toString() ?? '', active: zone?.is_active ?? false })
  async function save() {
    try {
      if (!f.name.trim()) throw new Error('Please name the zone.')
      const fee = toPence(f.fee)
      if (fee === null) throw new Error('Please enter the delivery fee (0 for free).')
      let amount: number | null = null
      if (f.type === 'meals') { amount = Number(f.amount); if (!Number.isInteger(amount) || amount < 1) throw new Error('Minimum meals must be a whole number.') }
      if (f.type === 'value') { amount = toPence(f.amount); if (!amount) throw new Error('Please enter the minimum food value.') }
      const row = { name: f.name.trim(), fee_pence: fee, minimum_type: f.type || null, minimum_amount: f.type ? amount : null, is_active: f.active }
      if (zone) await olUpdate('ol_delivery_zones', { id: zone.id }, row); else await olInsert('ol_delivery_zones', row)
      onSaved()
    } catch (e) { onError(e) }
  }
  return (
    <Modal title={zone ? `Edit ${zone.name}` : 'New delivery zone'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Zone name"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></Field>
        <Field label="Delivery fee per delivery day (£)" hint="Charged once for each day delivered, whatever the number of meals."><input className="input" inputMode="decimal" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></Field>
        <Field label="Minimum order per delivery day" hint="Checked separately for every day in a multi-day order.">
          <div className="flex gap-2">
            <select className="input max-w-[200px]" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as '' | 'meals' | 'value' })}><option value="">No minimum</option><option value="meals">Number of meals</option><option value="value">Food value (£)</option></select>
            {f.type && <input className="input" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder={f.type === 'meals' ? 'Meals' : '£'} />}
          </div>
        </Field>
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Zone active" />
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} className="btn-primary">Save</button></div>
      </div>
    </Modal>
  )
}

function WindowsCard({ kind, windows, reload, toast }: { kind: WindowKind; windows: OlWindow[]; reload: () => Promise<void>; toast: Toast }) {
  const [editing, setEditing] = useState<OlWindow | 'new' | null>(null)
  async function remove(w: OlWindow) { if (!confirm('Delete this time window?')) return; try { await olDelete('ol_time_windows', { id: w.id }); await reload() } catch (e) { toast.fail(e) } }
  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-xl font-semibold text-emerald-900">{kind === 'delivery' ? 'Delivery times' : 'Collection times'}</h2><button onClick={() => setEditing('new')} className="btn-outline"><Plus className="h-4 w-4" /> Add time</button></div>
      {windows.length === 0 ? <p className="text-sm text-ink/50">No times yet.</p> : (
        <ul className="divide-y divide-emerald-900/10 text-sm">
          {windows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span><strong>{w.start_time.slice(0, 5)}–{w.end_time.slice(0, 5)}</strong> · {w.weekdays.map((d) => WEEKDAY_SHORT[d]).join(', ')} · {w.max_meals === null ? 'no window limit' : `up to ${w.max_meals} meals`} {!w.is_active && <span className="chip ml-1 bg-cream-200">Off</span>}</span>
              <span className="flex gap-1"><button onClick={() => setEditing(w)} className="btn-ghost text-sm">Edit</button><button onClick={() => remove(w)} className="btn-ghost text-sm text-chilli" aria-label="Delete"><Trash2 className="h-4 w-4" /></button></span>
            </li>
          ))}
        </ul>
      )}
      {editing && <WindowModal kind={kind} w={editing === 'new' ? null : editing} others={windows.filter((x) => editing === 'new' || x.id !== editing.id)} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); await reload(); toast.ok('Time saved') }} onError={toast.fail} />}
    </div>
  )
}

function WindowModal({ kind, w, others, onClose, onSaved, onError }: { kind: WindowKind; w: OlWindow | null; others: OlWindow[]; onClose: () => void; onSaved: () => void; onError: (e: unknown) => void }) {
  const [f, setF] = useState({ start: w?.start_time.slice(0, 5) ?? '', end: w?.end_time.slice(0, 5) ?? '', days: w?.weekdays ?? [1, 2, 3, 4, 5], max: w?.max_meals?.toString() ?? '', active: w?.is_active ?? false })
  async function save() {
    try {
      if (!f.start || !f.end || f.end <= f.start) throw new Error('Please enter a start time and a later end time.')
      if (f.days.length === 0) throw new Error('Choose at least one weekday.')
      const max = intOrNull(f.max)
      if (max !== null && (!Number.isInteger(max) || max < 1)) throw new Error('Maximum meals must be a whole number, or blank.')
      const row = { kind, start_time: f.start, end_time: f.end, weekdays: f.days, max_meals: max, is_active: f.active }
      if (others.some((o) => windowsOverlap({ start_time: `${f.start}:00`, end_time: `${f.end}:00`, weekdays: f.days }, o))) throw new Error('This overlaps another time on the same day.')
      if (w) await olUpdate('ol_time_windows', { id: w.id }, row); else await olInsert('ol_time_windows', row)
      onSaved()
    } catch (e) { onError(e) }
  }
  return (
    <Modal title={w ? 'Edit time' : `New ${kind} time`} onClose={onClose}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3"><Field label="From"><input type="time" className="input" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field><Field label="To"><input type="time" className="input" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field></div>
        <div><p className="label">Weekdays</p><div className="flex gap-2">{[1, 2, 3, 4, 5].map((d) => { const on = f.days.includes(d); return <button type="button" key={d} onClick={() => setF({ ...f, days: on ? f.days.filter((x) => x !== d) : [...f.days, d].sort() })} className={`chip px-3 py-1.5 text-sm ${on ? 'bg-emerald-800 text-cream-50' : 'bg-white ring-1 ring-emerald-900/15'}`} aria-pressed={on}>{WEEKDAY_SHORT[d]}</button> })}</div></div>
        <Field label="Maximum meals in this time (optional)" hint="Blank: only the daily capacity applies."><input className="input" inputMode="numeric" value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} /></Field>
        <Toggle checked={f.active} onChange={(v) => setF({ ...f, active: v })} label="Time active" />
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} className="btn-primary">Save</button></div>
      </div>
    </Modal>
  )
}

// ---------------- Collection ----------------
export function CollectionSettings() {
  const { data, reload } = useOl()
  const toast = useToast()
  const d = useOlLoad(loadDeliveryData)
  const s = data.settings
  const [f, setF] = useState({ address: s.collection_address ?? '', notes: s.collection_instructions ?? '' })
  useEffect(() => { setF({ address: s.collection_address ?? '', notes: s.collection_instructions ?? '' }) }, [s])
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink/70">Where and when office customers collect. Separate from your evening collection settings, which are not changed.</p>
      {!(s.collection_enabled && s.pay_on_collection_enabled) && <p className="rounded-xl bg-gold-500/10 p-3 text-sm">Collection isn't offered to customers until both Collection and Pay on Collection are switched on in Rotation Settings.</p>}
      <div className="card space-y-4 p-5">
        <Field label="Collection address"><textarea className="input min-h-[70px]" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} /></Field>
        <Field label="Collection instructions" hint="Shown to customers who choose collection."><textarea className="input min-h-[70px]" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={500} /></Field>
        <button onClick={() => saveSettings({ collection_address: f.address.trim() || null, collection_instructions: f.notes.trim() || null }, reload, toast)} className="btn-primary">Save</button>
      </div>
      {d.data ? <WindowsCard kind="collection" windows={d.data.windows.filter((w) => w.kind === 'collection')} reload={d.reload} toast={toast} /> : <p className="text-ink/50">{d.error ?? 'Loading…'}</p>}
      {toast.node}
    </div>
  )
}
