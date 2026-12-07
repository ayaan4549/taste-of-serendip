import { useState } from 'react'
import { Link } from 'react-router-dom'
import { History as HistoryIcon } from 'lucide-react'
import { loadOlHistory, useOlLoad, type AuditEntry } from '@/lib/officeLunch/api'
import { describeSubject, groupEntries, menuOf, type HistoryContext } from '@/lib/officeLunch/history'
import { useOl } from './OfficeLunchAdmin'

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const AREAS: [string, string][] = [['', 'All Office Lunch changes'], ['ol_day_templates', 'Menus'], ['ol_day_meals', 'Meals'], ['ol_day_dishes', 'Rice, vegetables and dessert'], ['ol_meal_types', 'Meal types and prices'],
  ['ol_date_overrides', 'Calendar'], ['ol_date_meal_status', 'Sold out'], ['ol_date_dish_status', 'Dish availability'], ['ol_settings', 'Settings'], ['ol_delivery_zones', 'Delivery zones'], ['ol_time_windows', 'Time slots']]

function Entries({ rows, ctx, showMenu }: { rows: AuditEntry[]; ctx: HistoryContext; showMenu: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-ink/55">No changes recorded yet.</p>
  return (
    <ol className="divide-y divide-emerald-900/10">
      {groupEntries(rows).map((e) => {
        const s = describeSubject(e, ctx)
        const lines = e.lines
        const menu = showMenu ? menuOf(e, ctx) : null
        const menuTitle = menu ? ctx.templates.find((t) => t.id === menu)?.title : null
        return (
          <li key={e.id} className="grid gap-1 py-2.5 text-sm sm:grid-cols-[150px_1fr]">
            <span className="text-xs text-ink/55">{when(e.created_at)}<span className="block">{e.actor_email ?? 'Unknown'}</span></span>
            <span>
              <span className="chip mr-1 bg-cream-200 text-xs">{s.area}</span>
              <strong>{s.verb}</strong> {s.subject}
              {menuTitle && e.table_name !== 'ol_day_templates' && <> on <Link to={`/admin/office-lunch/day/${menu}`} className="text-emerald-800 underline">{menuTitle}</Link></>}
              {lines.length > 0 && <ul className="mt-0.5 list-disc pl-5 text-ink/70">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** History tab: every Office Lunch change by any administrator, newest first. */
export default function OfficeLunchHistory() {
  const { data } = useOl()
  const [table, setTable] = useState('')
  const h = useOlLoad(() => loadOlHistory({ table: table || undefined, limit: 300 }), [table])
  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="flex items-center gap-2 font-display text-xl font-semibold text-emerald-900"><HistoryIcon className="h-5 w-5" /> Change history</h2>
          <p className="text-sm text-ink/60">Every change to Office Lunch menus, prices, approvals, publishing and calendar, with who made it and when. It can't be edited or deleted.</p></div>
        <select className="input w-auto" value={table} onChange={(e) => setTable(e.target.value)} aria-label="Show">{AREAS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </div>
      {h.error && <p className="text-sm text-chilli">{h.error}</p>}
      {h.loading ? <p className="text-sm text-ink/55">Loading…</p> : <Entries rows={h.data ?? []} ctx={data} showMenu />}
    </div>
  )
}

/** The same history, limited to one menu and its meals and dishes (shown at the bottom of the day editor). */
export function MenuHistory({ templateId }: { templateId: string }) {
  const { data } = useOl()
  const itemIds = [...data.meals, ...data.dishes].filter((x) => x.template_id === templateId).map((x) => x.id)
  const [open, setOpen] = useState(false)
  const h = useOlLoad(() => (open ? loadOlHistory({ template: { id: templateId, itemIds }, limit: 100 }) : Promise.resolve([] as AuditEntry[])), [open, templateId, itemIds.join(',')])
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-emerald-900"><HistoryIcon className="h-5 w-5" /> History of this menu</h2>
        <button onClick={() => setOpen(!open)} className="btn-outline">{open ? 'Hide' : 'Show history'}</button>
      </div>
      {open && <div className="mt-3">{h.error ? <p className="text-sm text-chilli">{h.error}</p> : h.loading ? <p className="text-sm text-ink/55">Loading…</p> : <Entries rows={h.data ?? []} ctx={data} showMenu={false} />}</div>}
    </section>
  )
}
