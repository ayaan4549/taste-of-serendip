import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Ban, Shuffle, Clock } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { loadCalendar, olDelete, olUpsert, useOlLoad } from '@/lib/officeLunch/api'
import { addDays, deadlineFor, formatDeadline, londonTime, londonToday, mondayOf, rotationWeek } from '@/lib/officeLunch/logic'
import { DISH_ROLE_LABEL, DISH_ROLES, MEAL_TYPE_ORDER, WEEKDAY_LABEL, type DishRole, type MealTypeCode, type OlDateDishStatus, type OlDateMealStatus, type OlDateOverride, type OlTemplate } from '@/lib/officeLunch/types'
import { formatDate } from '@/lib/format'
import { Field, Modal, Toggle, useToast } from '../shared'
import { useOl } from './OfficeLunchAdmin'

const WEEKS = 6

export default function Availability() {
  const { data } = useOl()
  const toast = useToast()
  const [start, setStart] = useState(mondayOf(londonToday()))
  const end = addDays(start, WEEKS * 7 - 1)
  const cal = useOlLoad(() => loadCalendar(start, end), [start, end])
  const [closures, setClosures] = useState<{ closure_date: string; reason: string | null }[]>([])
  const loadClosures = useCallback(async () => {
    // Read-only: closures for "all orders" close Office Lunch too. Office Lunch-only closures are kept separately.
    const { data: c } = await supabase.from('holiday_closures').select('closure_date, reason, applies_to').gte('closure_date', start).lte('closure_date', end)
    setClosures((c ?? []).filter((x) => x.applies_to === 'all'))
  }, [start, end])
  useEffect(() => { void loadClosures() }, [loadClosures])
  const [editing, setEditing] = useState<string | null>(null)
  const s = data.settings

  const templateFor = (d: string, ov?: OlDateOverride) => {
    if (ov?.template_id) return data.templates.find((t) => t.id === ov.template_id)
    const w = rotationWeek(d, s.rotation_start_monday)
    const wd = ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7) + 1
    return w ? data.templates.find((t) => t.kind === 'rotation' && t.week === w && t.weekday === wd) : undefined
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink/70">Change a single date without touching the four-week menus: close it, use a different menu, set its own deadline or capacity, or mark a meal sold out. Removing a date's changes returns it to the normal rotation.</p>
      {!s.rotation_start_monday && <p className="rounded-xl bg-gold-500/10 p-3 text-sm">No rotation start Monday is set yet, so dates don't have a rotation week. Set it in Rotation Settings.</p>}
      <div className="flex items-center gap-2">
        <button onClick={() => setStart(addDays(start, -7 * WEEKS))} className="btn-outline px-3" aria-label="Earlier"><ChevronLeft className="h-4 w-4" /></button>
        <span className="text-sm font-medium">{formatDate(start)} to {formatDate(end)}</span>
        <button onClick={() => setStart(addDays(start, 7 * WEEKS))} className="btn-outline px-3" aria-label="Later"><ChevronRight className="h-4 w-4" /></button>
        <button onClick={() => setStart(mondayOf(londonToday()))} className="btn-ghost text-sm">This week</button>
      </div>
      {cal.notInstalled ? null : cal.error ? <p className="text-chilli">{cal.error}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-separate border-spacing-1.5 text-sm">
            <thead><tr><th className="w-28" />{[1, 2, 3, 4, 5].map((d) => <th key={d} className="text-left font-semibold text-emerald-900">{WEEKDAY_LABEL[d]}</th>)}</tr></thead>
            <tbody>
              {Array.from({ length: WEEKS }, (_, i) => addDays(start, i * 7)).map((mon) => (
                <tr key={mon}>
                  <th className="align-top text-left text-xs font-medium text-ink/60">w/c {formatDate(mon)}<br />{rotationWeek(mon, s.rotation_start_monday) ? `Week ${rotationWeek(mon, s.rotation_start_monday)}` : ''}</th>
                  {[0, 1, 2, 3, 4].map((k) => {
                    const d = addDays(mon, k)
                    const ov = cal.data?.overrides.find((o) => o.service_date === d)
                    const st = cal.data?.status.filter((x) => x.service_date === d) ?? []
                    const closure = closures.find((c) => c.closure_date === d)
                    const t = templateFor(d, ov)
                    const closed = ov?.is_closed || !!closure
                    return (
                      <td key={d} className="align-top">
                        <button onClick={() => setEditing(d)} className={`w-full rounded-xl p-2 text-left ring-1 hover:ring-emerald-700 ${closed ? 'bg-ink/5 ring-ink/10' : 'bg-white ring-emerald-900/10'}`}>
                          <span className="block text-xs text-ink/50">{formatDate(d)}</span>
                          {closed ? <span className="flex items-center gap-1 font-medium text-chilli"><Ban className="h-3.5 w-3.5" />Closed{closure ? ' (all orders)' : ''}</span>
                            : <span className="block font-medium text-emerald-900">{t ? t.title : 'No menu'}{t && !t.is_published && <span className="ml-1 text-xs font-normal text-ink/50">(draft)</span>}</span>}
                          <span className="mt-1 flex flex-wrap gap-1">
                            {ov?.template_id && <span className="chip bg-gold-500/20"><Shuffle className="mr-1 h-3 w-3" />Swapped</span>}
                            {ov?.custom_deadline && <span className="chip bg-gold-500/20"><Clock className="mr-1 h-3 w-3" />Own deadline</span>}
                            {ov?.capacity_meals !== null && ov?.capacity_meals !== undefined && <span className="chip bg-gold-500/20">Cap {ov.capacity_meals}</span>}
                            {st.filter((x) => x.sold_out).map((x) => <span key={x.meal_type} className="chip bg-chilli/10 text-chilli">{data.mealTypes.find((m) => m.code === x.meal_type)?.name} sold out</span>)}
                            {(cal.data?.dishStatus ?? []).filter((x) => x.service_date === d && x.unavailable).map((x) => <span key={x.role} className="chip bg-chilli/10 text-chilli">{DISH_ROLE_LABEL[x.role]} unavailable</span>)}
                            {st.filter((x) => !x.sold_out && x.max_quantity !== null).map((x) => <span key={x.meal_type} className="chip bg-cream-200">{data.mealTypes.find((m) => m.code === x.meal_type)?.name} max {x.max_quantity}</span>)}
                          </span>
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && cal.data && (
        <DateModal date={editing} override={cal.data.overrides.find((o) => o.service_date === editing)} status={cal.data.status.filter((x) => x.service_date === editing)} dishStatus={cal.data.dishStatus.filter((x) => x.service_date === editing)} addon={cal.data.addon}
          template={templateFor(editing, cal.data.overrides.find((o) => o.service_date === editing))}
          closure={closures.find((c) => c.closure_date === editing)} onClose={() => setEditing(null)}
          onSaved={async (msg) => { setEditing(null); await cal.reload(); toast.ok(msg) }} onError={toast.fail} />
      )}
      {toast.node}
    </div>
  )
}

function DateModal({ date, override, status, dishStatus, addon, template, closure, onClose, onSaved, onError }: {
  date: string; override?: OlDateOverride; status: OlDateMealStatus[]; dishStatus: OlDateDishStatus[]; addon: boolean; template?: OlTemplate; closure?: { reason: string | null }
  onClose: () => void; onSaved: (msg: string) => void; onError: (e: unknown) => void
}) {
  const { data } = useOl()
  const s = data.settings
  const normal = deadlineFor(date, s.deadline_time)
  const [closed, setClosed] = useState(override?.is_closed ?? false)
  const [swap, setSwap] = useState(override?.template_id ?? '')
  const [ownDeadline, setOwnDeadline] = useState(override?.custom_deadline ? new Date(override.custom_deadline).toLocaleString('sv-SE', { timeZone: 'Europe/London' }).slice(0, 16).replace(' ', 'T') : '')
  const [capacity, setCapacity] = useState(override?.capacity_meals?.toString() ?? '')
  const [note, setNote] = useState(override?.note ?? '')
  const [meals, setMeals] = useState<Record<MealTypeCode, { sold_out: boolean; max: string }>>(() => {
    const o = {} as Record<MealTypeCode, { sold_out: boolean; max: string }>
    for (const c of MEAL_TYPE_ORDER) { const x = status.find((y) => y.meal_type === c); o[c] = { sold_out: x?.sold_out ?? false, max: x?.max_quantity?.toString() ?? '' } }
    return o
  })
  const [sides, setSides] = useState<Record<DishRole, { off: boolean; note: string }>>(() => {
    const o = {} as Record<DishRole, { off: boolean; note: string }>
    for (const r of DISH_ROLES) { const x = dishStatus.find((y) => y.role === r); o[r] = { off: x?.unavailable ?? false, note: x?.note ?? '' } }
    return o
  })
  const dishName = (r: DishRole) => data.dishes.find((d) => d.template_id === (swap || template?.id) && d.role === r)?.name
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    try {
      const deadline = ownDeadline ? londonTime(ownDeadline.slice(0, 10), ownDeadline.slice(11, 16)).toISOString() : null
      const cap = capacity.trim() === '' ? null : Number(capacity)
      if (cap !== null && (!Number.isInteger(cap) || cap < 0)) throw new Error('Capacity must be a whole number.')
      const anyOverride = closed || swap || deadline || cap !== null || note.trim()
      if (anyOverride) await olUpsert('ol_date_overrides', { service_date: date, is_closed: closed, template_id: closed ? null : swap || null, custom_deadline: deadline, capacity_meals: cap, note: note.trim() || null }, 'service_date')
      else if (override) await olDelete('ol_date_overrides', { service_date: date })
      for (const c of MEAL_TYPE_ORDER) {
        const m = meals[c]; const max = m.max.trim() === '' ? null : Number(m.max)
        if (max !== null && (!Number.isInteger(max) || max < 0)) throw new Error('Maximum quantities must be whole numbers.')
        const existing = status.find((x) => x.meal_type === c)
        if (m.sold_out || max !== null) await olUpsert('ol_date_meal_status', { service_date: date, meal_type: c, sold_out: m.sold_out, max_quantity: max }, 'service_date,meal_type')
        else if (existing) await olDelete('ol_date_meal_status', { service_date: date, meal_type: c })
      }
      if (addon) for (const r of DISH_ROLES) {
        const x = sides[r]; const existing = dishStatus.find((y) => y.role === r)
        if (x.off) await olUpsert('ol_date_dish_status', { service_date: date, role: r, unavailable: true, note: x.note.trim() || null }, 'service_date,role')
        else if (existing) await olDelete('ol_date_dish_status', { service_date: date, role: r })
      }
      onSaved(`${formatDate(date)} saved`)
    } catch (e) { onError(e) }
    setBusy(false)
  }
  async function reset() {
    setBusy(true)
    try {
      if (override) await olDelete('ol_date_overrides', { service_date: date })
      for (const x of status) await olDelete('ol_date_meal_status', { service_date: date, meal_type: x.meal_type })
      for (const x of dishStatus) await olDelete('ol_date_dish_status', { service_date: date, role: x.role })
      onSaved(`${formatDate(date)} returned to the normal rotation`)
    } catch (e) { onError(e) }
    setBusy(false)
  }

  return (
    <Modal title={`${WEEKDAY_LABEL[((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7) + 1]} ${formatDate(date)}`} onClose={onClose} wide>
      <div className="space-y-5">
        {closure && <p className="rounded-xl bg-chilli/10 p-3 text-sm text-chilli">Closed for all orders on this date (Opening Hours closures{closure.reason ? `: ${closure.reason}` : ''}). Office Lunch is closed too.</p>}
        <Toggle checked={closed} onChange={setClosed} label="Close Office Lunch on this date" hint="Only Office Lunch. Evening ordering is not affected." />
        {!closed && (
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Use a different menu" hint="For example a special menu on a bank holiday.">
              <select className="input" value={swap} onChange={(e) => setSwap(e.target.value)}>
                <option value="">Normal rotation menu</option>
                {data.templates.map((t) => <option key={t.id} value={t.id}>{t.kind === 'rotation' ? `Week ${t.week} ${WEEKDAY_LABEL[t.weekday ?? 0]}` : 'Special'}: {t.title}{t.is_published ? '' : ' (draft)'}</option>)}
              </select>
            </Field>
            <Field label="Own ordering deadline (Glasgow time)" hint={`Normal deadline: ${formatDeadline(normal)}.`}><input type="datetime-local" className="input" value={ownDeadline} onChange={(e) => setOwnDeadline(e.target.value)} /></Field>
            <Field label="Own meal capacity for this date" hint={s.daily_meal_capacity === null ? 'Normal daily capacity: not set yet.' : `Normal daily capacity: ${s.daily_meal_capacity} meals.`}><input className="input" inputMode="numeric" value={capacity} onChange={(e) => setCapacity(e.target.value)} /></Field>
            <Field label="Note (for staff)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></Field>
          </div>
        )}
        {!closed && (
          <div>
            <p className="label">Meals on this date</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {[...data.mealTypes].sort((a, b) => a.sort_order - b.sort_order).map((type) => {
                const c = type.code
                return (
                  <div key={c} className="rounded-xl bg-white p-3 ring-1 ring-emerald-900/10">
                    <Toggle checked={meals[c].sold_out} onChange={(v) => setMeals({ ...meals, [c]: { ...meals[c], sold_out: v } })} label={`${type.name} sold out`} />
                    <Field label="Maximum for this date (optional)"><input className="input" inputMode="numeric" value={meals[c].max} onChange={(e) => setMeals({ ...meals, [c]: { ...meals[c], max: e.target.value } })} /></Field>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        {!closed && addon && (
          <div>
            <p className="label">Rice, vegetables and dessert on this date</p>
            <p className="mb-2 text-xs text-ink/60">If one dish runs out, mark it unavailable: meals are still sold, and customers see that it isn't available that day. To swap in a different dish instead, copy the menu to a special menu, change the dish, and choose it above.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {DISH_ROLES.map((r) => (
                <div key={r} className="rounded-xl bg-white p-3 ring-1 ring-emerald-900/10">
                  <Toggle checked={sides[r].off} onChange={(v) => setSides({ ...sides, [r]: { ...sides[r], off: v } })} label={`${DISH_ROLE_LABEL[r]}${dishName(r) ? ` (${dishName(r)})` : ''} unavailable`} />
                  {sides[r].off && <Field label="Note for customers (optional)"><input className="input" value={sides[r].note} onChange={(e) => setSides({ ...sides, [r]: { ...sides[r], note: e.target.value } })} maxLength={200} placeholder="For example: back tomorrow" /></Field>}
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          <button onClick={reset} disabled={busy || (!override && status.length === 0 && dishStatus.length === 0)} className="btn-ghost">Return to normal rotation</button>
          <div className="flex gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">Save</button></div>
        </div>
      </div>
    </Modal>
  )
}
