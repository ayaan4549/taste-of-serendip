import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { olUpdate } from '@/lib/officeLunch/api'
import { WEEKDAY_SHORT, type OlMealType } from '@/lib/officeLunch/types'
import { gbp, toPence, toPounds } from '@/lib/format'
import { Field, Toggle, useToast } from '../shared'
import { useOl } from './OfficeLunchAdmin'

export default function Pricing() {
  const { data, reload } = useOl()
  const toast = useToast()
  const overrides = data.meals.filter((m) => m.price_pence !== null)
  const sorted = [...data.mealTypes].sort((a, b) => a.sort_order - b.sort_order)
  return (
    <div className="space-y-6">
      <p className="text-sm text-ink/70">Default price, name and display order for each meal type. A day can use a different price, set in that day's menu editor. Changing a price never changes orders already placed: each order keeps the price it was placed at.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {sorted.map((m, i) => <MealTypeCard key={m.code} m={m} halalOn={data.settings.halal_wording_enabled} onSaved={reload} toast={toast}
          onMove={async (dir) => {
            const other = sorted[i + dir]
            if (!other) return
            try {
              // Swap display positions (ties are broken by giving each a distinct position first).
              const a = i + 1, b = i + dir + 1
              await olUpdate('ol_meal_types', { code: m.code }, { sort_order: b }); await olUpdate('ol_meal_types', { code: other.code }, { sort_order: a })
              await reload(); toast.ok('Order changed. Menus and the customer page now list meal types in this order.')
            } catch (e) { toast.fail(e) }
          }} first={i === 0} last={i === sorted.length - 1} />)}
      </div>
      <div className="card p-5">
        <h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">Days with their own price</h2>
        {overrides.length === 0 ? <p className="text-sm text-ink/50">None: every day uses the default prices.</p> : (
          <ul className="divide-y divide-emerald-900/10 text-sm">
            {overrides.map((o) => {
              const t = data.templates.find((x) => x.id === o.template_id)
              const type = data.mealTypes.find((x) => x.code === o.meal_type)
              return <li key={o.id} className="flex justify-between gap-2 py-2"><Link to={`/admin/office-lunch/day/${o.template_id}`} className="underline">{t?.kind === 'rotation' ? `Week ${t.week} ${WEEKDAY_SHORT[t.weekday ?? 0]}` : 'Special'} · {t?.title}</Link><span>{type?.name}: {gbp(o.price_pence!)} (default {gbp(type?.default_price_pence ?? 0)})</span></li>
            })}
          </ul>
        )}
      </div>
      {toast.node}
    </div>
  )
}

function MealTypeCard({ m, halalOn, onSaved, toast, onMove, first, last }: { m: OlMealType; halalOn: boolean; onSaved: () => Promise<void>; toast: ReturnType<typeof useToast>; onMove: (dir: -1 | 1) => void; first: boolean; last: boolean }) {
  const [price, setPrice] = useState(toPounds(m.default_price_pence))
  const [name, setName] = useState(m.name)
  const [halal, setHalal] = useState(m.halal_note ?? '')
  const [busy, setBusy] = useState(false)
  async function save(patch: Record<string, unknown>, msg: string) {
    setBusy(true)
    try { await olUpdate('ol_meal_types', { code: m.code }, patch); await onSaved(); toast.ok(msg) } catch (e) { toast.fail(e) }
    setBusy(false)
  }
  async function savePrice() {
    const p = toPence(price)
    if (p === null) return toast.fail(new Error('Please enter a valid price.'))
    if (p === m.default_price_pence) return
    if (!confirm(`Change the default ${m.name} price from ${gbp(m.default_price_pence)} to ${gbp(p)}? Orders already placed keep their price.`)) return
    await save({ default_price_pence: p }, `${m.name} is now ${gbp(p)}`)
  }
  return (
    <div className="card space-y-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-emerald-900">{m.name}</h2>
        <div className="flex items-center gap-1">
          <span className="mr-2 text-lg font-semibold">{gbp(m.default_price_pence)}</span>
          <button onClick={() => onMove(-1)} disabled={first} className="rounded-full p-1.5 ring-1 ring-emerald-900/20 disabled:opacity-30" aria-label={`Show ${m.name} earlier`} title="Show earlier"><ArrowUp className="h-4 w-4" /></button>
          <button onClick={() => onMove(1)} disabled={last} className="rounded-full p-1.5 ring-1 ring-emerald-900/20 disabled:opacity-30" aria-label={`Show ${m.name} later`} title="Show later"><ArrowDown className="h-4 w-4" /></button>
        </div>
      </div>
      <Field label="Name shown to customers"><div className="flex gap-2"><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /><button onClick={() => save({ name: name.trim() }, 'Name saved')} disabled={busy || !name.trim() || name === m.name} className="btn-outline">Save</button></div></Field>
      <Field label="Default price (£)"><div className="flex gap-2"><input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /><button onClick={savePrice} disabled={busy} className="btn-primary">Save</button></div></Field>
      <Toggle checked={m.is_active} onChange={(v) => save({ is_active: v }, v ? `${m.name} switched on` : `${m.name} switched off everywhere`)} label="Offered" hint="Switch off to stop offering this meal type on every day." />
      <Field label="Halal note (optional)" hint={halalOn ? 'Shown to customers.' : 'Not shown to customers: halal wording stays off until supplier and preparation checks are confirmed.'}>
        <div className="flex gap-2"><input className="input" value={halal} onChange={(e) => setHalal(e.target.value)} maxLength={200} /><button onClick={() => save({ halal_note: halal.trim() || null }, 'Saved')} disabled={busy || halal === (m.halal_note ?? '')} className="btn-outline">Save</button></div>
      </Field>
    </div>
  )
}
