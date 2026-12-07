import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeftRight, Copy, Plus, CheckCircle2, CircleDashed } from 'lucide-react'
import { moveMenu, olInsert } from '@/lib/officeLunch/api'
import { menuReadiness } from '@/lib/officeLunch/logic'
import { WEEKDAY_LABEL, type OlDayDish, type OlDayMeal, type OlTemplate } from '@/lib/officeLunch/types'
import { Field, Modal, useToast } from '../shared'
import { useOl } from './OfficeLunchAdmin'

const SIGN_OFF_RESET = { recipe_ok: false, ingredients_ok: false, allergens_ok: false, portion_ok: false, veg_recipe_ok: false, veg_ingredients_ok: false, veg_preparation_ok: false, approved_by: null, approved_at: null }

/** Copies a menu's content into a new unpublished draft. Sign-off is never copied: every dish is approved per menu. */
export async function copyTemplate(src: OlTemplate, meals: OlDayMeal[], dishes: OlDayDish[], target: { kind: 'rotation' | 'special'; week: number | null; weekday: number | null; title?: string }) {
  const t = await olInsert<OlTemplate>('ol_day_templates', { kind: target.kind, week: target.week, weekday: target.weekday, title: target.title ?? src.title, description: src.description, photo_path: src.photo_path, is_published: false })
  for (const m of meals.filter((x) => x.template_id === src.id)) {
    const { id: _i, template_id: _t, ...rest } = m
    await olInsert('ol_day_meals', { ...rest, ...SIGN_OFF_RESET, template_id: t.id })
  }
  for (const d of dishes.filter((x) => x.template_id === src.id)) {
    const { id: _i, template_id: _t, ...rest } = d
    await olInsert('ol_day_dishes', { ...rest, ...SIGN_OFF_RESET, template_id: t.id })
  }
  return t
}

export default function Planner() {
  const { data, reload } = useOl()
  const toast = useToast()
  const [creating, setCreating] = useState<{ week: number | null; weekday: number | null; kind: 'rotation' | 'special' } | null>(null)
  const [copying, setCopying] = useState<OlTemplate | null>(null)
  const [weekCopy, setWeekCopy] = useState<number | null>(null)
  const [moving, setMoving] = useState<OlTemplate | null>(null)
  const navigate = useNavigate()
  const rotation = data.templates.filter((t) => t.kind === 'rotation')
  const specials = data.templates.filter((t) => t.kind === 'special')
  const at = (w: number, d: number) => rotation.find((t) => t.week === w && t.weekday === d)

  return (
    <div className="space-y-6">
      <p className="text-sm text-ink/70">Twenty daily menus, Week 1 to Week 4, Monday to Friday. After Week 4 the rotation returns to Week 1. New menus start as unpublished drafts, and each one can only be published once every dish has its recipe, ingredients, allergens and portion approved.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] border-separate border-spacing-2">
          <thead><tr><th className="w-24" />{[1, 2, 3, 4, 5].map((d) => <th key={d} className="text-left text-sm font-semibold text-emerald-900">{WEEKDAY_LABEL[d]}</th>)}</tr></thead>
          <tbody>
            {[1, 2, 3, 4].map((w) => (
              <tr key={w}>
                <th className="align-top text-left text-sm font-semibold text-emerald-900">
                  Week {w}
                  <button onClick={() => setWeekCopy(w)} className="mt-1 block text-xs font-normal text-emerald-800 underline">Copy week…</button>
                </th>
                {[1, 2, 3, 4, 5].map((d) => {
                  const t = at(w, d)
                  if (!t) return (
                    <td key={d} className="align-top">
                      <button onClick={() => setCreating({ week: w, weekday: d, kind: 'rotation' })} className="flex h-full min-h-[110px] w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-emerald-900/15 text-sm text-ink/50 hover:border-emerald-700 hover:text-emerald-800">
                        <Plus className="h-5 w-5" /> Create menu
                      </button>
                    </td>
                  )
                  return <td key={d} className="align-top"><MenuCell t={t} onCopy={() => setCopying(t)} onMove={data.addon ? () => setMoving(t) : undefined} /></td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><h2 className="font-display text-xl font-semibold text-emerald-900">One-off special menus</h2><p className="text-sm text-ink/60">Use these for a single date (for example a bank holiday). Point a date at one from Calendar &amp; Overrides; the 20 rotation menus are never edited for one day.</p></div>
          <button onClick={() => setCreating({ week: null, weekday: null, kind: 'special' })} className="btn-outline"><Plus className="h-4 w-4" /> New special menu</button>
        </div>
        {specials.length === 0 ? <p className="text-sm text-ink/50">None yet.</p> : (
          <div className="grid gap-3 sm:grid-cols-3">{specials.map((t) => <MenuCell key={t.id} t={t} onCopy={() => setCopying(t)} onMove={data.addon ? () => setMoving(t) : undefined} />)}</div>
        )}
      </div>

      {creating && <CreateModal target={creating} onClose={() => setCreating(null)} onDone={async (id) => { setCreating(null); await reload(); navigate(`/admin/office-lunch/day/${id}`) }} onError={toast.fail} />}
      {moving && <MoveModal src={moving} onClose={() => setMoving(null)} onDone={async (msg) => { setMoving(null); await reload(); toast.ok(msg) }} onError={toast.fail} />}
      {copying && <CopyModal src={copying} onClose={() => setCopying(null)} onDone={async () => { setCopying(null); await reload(); toast.ok('Copied as an unpublished draft. Sign-off was not copied.') }} onError={toast.fail} />}
      {weekCopy && <CopyWeekModal week={weekCopy} onClose={() => setWeekCopy(null)} onDone={async (n) => { setWeekCopy(null); await reload(); toast.ok(`${n} menu(s) copied as unpublished drafts`) }} onError={toast.fail} />}
      {toast.node}
    </div>
  )
}

function MenuCell({ t, onCopy, onMove }: { t: OlTemplate; onCopy: () => void; onMove?: () => void }) {
  const { data } = useOl()
  const meals = data.meals.filter((m) => m.template_id === t.id)
  const dishes = data.dishes.filter((d) => d.template_id === t.id)
  const problem = menuReadiness(meals, dishes)
  return (
    <div className="flex h-full min-h-[110px] flex-col rounded-2xl bg-white p-3 ring-1 ring-emerald-900/10">
      <Link to={`/admin/office-lunch/day/${t.id}`} className="font-semibold text-emerald-900 hover:underline">{t.title}</Link>
      <p className="mt-0.5 text-xs text-ink/60">{meals.filter((m) => m.is_offered).map((m) => data.mealTypes.find((x) => x.code === m.meal_type)?.name ?? m.meal_type).join(' · ') || 'No meals offered yet'}</p>
      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        {t.is_published
          ? <span className="chip bg-emerald-800 text-cream-50"><CheckCircle2 className="mr-1 h-3 w-3" />Published</span>
          : <span className="chip bg-cream-200 text-ink/70" title={problem ?? 'Ready to publish'}><CircleDashed className="mr-1 h-3 w-3" />{problem ? 'Draft' : 'Ready to publish'}</span>}
        <span className="flex gap-2">
          {onMove && <button onClick={onMove} className="text-ink/50 hover:text-emerald-800" aria-label={`Move ${t.title}`} title="Move to another day"><ArrowLeftRight className="h-4 w-4" /></button>}
          <button onClick={onCopy} className="text-ink/50 hover:text-emerald-800" aria-label={`Copy ${t.title}`} title="Copy to another day"><Copy className="h-4 w-4" /></button>
        </span>
      </div>
    </div>
  )
}

function CreateModal({ target, onClose, onDone, onError }: { target: { week: number | null; weekday: number | null; kind: 'rotation' | 'special' }; onClose: () => void; onDone: (id: string) => void; onError: (e: unknown) => void }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!title.trim()) return
    setBusy(true)
    try { const t = await olInsert<OlTemplate>('ol_day_templates', { kind: target.kind, week: target.week, weekday: target.weekday, title: title.trim(), is_published: false }); onDone(t.id) } catch (e) { onError(e) }
    setBusy(false)
  }
  return (
    <Modal title={target.kind === 'rotation' ? `New menu · Week ${target.week} ${WEEKDAY_LABEL[target.weekday ?? 0]}` : 'New special menu'} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Menu title" hint="Your own name for this day's menu, shown to customers. Dishes are added next."><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus maxLength={120} /></Field>
        <p className="text-sm text-ink/60">The menu is created as an unpublished draft.</p>
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy || !title.trim()} className="btn-primary">Create draft and add dishes</button></div>
      </div>
    </Modal>
  )
}

export function CopyModal({ src, onClose, onDone, onError }: { src: OlTemplate; onClose: () => void; onDone: () => void; onError: (e: unknown) => void }) {
  const { data } = useOl()
  const free: { week: number; weekday: number }[] = []
  for (const w of [1, 2, 3, 4]) for (const d of [1, 2, 3, 4, 5]) if (!data.templates.some((t) => t.kind === 'rotation' && t.week === w && t.weekday === d)) free.push({ week: w, weekday: d })
  const [target, setTarget] = useState(free.length ? `${free[0].week}-${free[0].weekday}` : 'special')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      if (target === 'special') await copyTemplate(src, data.meals, data.dishes, { kind: 'special', week: null, weekday: null, title: `${src.title} (special)` })
      else { const [w, d] = target.split('-').map(Number); await copyTemplate(src, data.meals, data.dishes, { kind: 'rotation', week: w, weekday: d }) }
      onDone()
    } catch (e) { onError(e) }
    setBusy(false)
  }
  return (
    <Modal title={`Copy "${src.title}"`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Copy to" hint="Only empty days are listed. The copy is an unpublished draft, and every dish needs signing off again.">
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            {free.map((f) => <option key={`${f.week}-${f.weekday}`} value={`${f.week}-${f.weekday}`}>Week {f.week} · {WEEKDAY_LABEL[f.weekday]}</option>)}
            <option value="special">A new one-off special menu</option>
          </select>
        </Field>
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy} className="btn-primary">Copy</button></div>
      </div>
    </Modal>
  )
}

function CopyWeekModal({ week, onClose, onDone, onError }: { week: number; onClose: () => void; onDone: (n: number) => void; onError: (e: unknown) => void }) {
  const { data } = useOl()
  const [to, setTo] = useState([1, 2, 3, 4].find((w) => w !== week) ?? 1)
  const [busy, setBusy] = useState(false)
  const source = data.templates.filter((t) => t.kind === 'rotation' && t.week === week)
  const blocked = source.filter((s) => data.templates.some((t) => t.kind === 'rotation' && t.week === to && t.weekday === s.weekday))
  async function save() {
    setBusy(true)
    let n = 0
    try {
      for (const s of source) {
        if (blocked.includes(s)) continue
        await copyTemplate(s, data.meals, data.dishes, { kind: 'rotation', week: to, weekday: s.weekday }); n++
      }
      onDone(n)
    } catch (e) { onError(e) }
    setBusy(false)
  }
  return (
    <Modal title={`Copy Week ${week}`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Into week"><select className="input" value={to} onChange={(e) => setTo(Number(e.target.value))}>{[1, 2, 3, 4].filter((w) => w !== week).map((w) => <option key={w} value={w}>Week {w}</option>)}</select></Field>
        <p className="text-sm text-ink/70">{source.length === 0 ? `Week ${week} has no menus to copy.` : `${source.length - blocked.length} menu(s) will be copied as unpublished drafts.`}{blocked.length > 0 && ` ${blocked.length} day(s) already have a menu in Week ${to} and are skipped; nothing is overwritten.`}</p>
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy || source.length === blocked.length} className="btn-primary">Copy</button></div>
      </div>
    </Modal>
  )
}

/** Move a menu to another rotation day (swapping with the menu there), or out of the rotation. Drafts only. */
export function MoveModal({ src, onClose, onDone, onError }: { src: OlTemplate; onClose: () => void; onDone: (msg: string) => void; onError: (e: unknown) => void }) {
  const { data } = useOl()
  const slots: { key: string; week: number; weekday: number; other?: OlTemplate }[] = []
  for (const w of [1, 2, 3, 4]) for (const d of [1, 2, 3, 4, 5]) {
    if (src.kind === 'rotation' && src.week === w && src.weekday === d) continue
    slots.push({ key: `${w}-${d}`, week: w, weekday: d, other: data.templates.find((t) => t.kind === 'rotation' && t.week === w && t.weekday === d) })
  }
  const [target, setTarget] = useState(slots.find((x) => !x.other)?.key ?? slots[0]?.key ?? 'out')
  const [busy, setBusy] = useState(false)
  const chosen = slots.find((x) => x.key === target)
  const blocked = src.is_published || !!chosen?.other?.is_published
  async function save() {
    setBusy(true)
    try {
      if (target === 'out') { await moveMenu(src.id, null, null); onDone(`"${src.title}" moved to the one-off special menus`) }
      else { await moveMenu(src.id, chosen!.week, chosen!.weekday); onDone(chosen!.other ? `Swapped with "${chosen!.other.title}"` : `Moved to Week ${chosen!.week} · ${WEEKDAY_LABEL[chosen!.weekday]}`) }
    } catch (e) { onError(e) }
    setBusy(false)
  }
  return (
    <Modal title={`Move "${src.title}"`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Move to" hint="If the day already has a menu, the two swap places (a special menu moved in sends the other one to the specials). Nothing is deleted, and approvals stay as they are.">
          <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
            {slots.map((x) => <option key={x.key} value={x.key}>Week {x.week} · {WEEKDAY_LABEL[x.weekday]}{x.other ? ` (swap with "${x.other.title}"${x.other.is_published ? ', published' : ''})` : ' (empty)'}</option>)}
            {src.kind === 'rotation' && <option value="out">Out of the rotation (keep as a one-off special menu)</option>}
          </select>
        </Field>
        {blocked && <p className="text-sm text-chilli">Published menus can't be moved, because customers may already be ordering from them. Unpublish {src.is_published ? 'this menu' : `"${chosen?.other?.title}"`} first.</p>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} disabled={busy || blocked} className="btn-primary">Move</button></div>
      </div>
    </Modal>
  )
}
