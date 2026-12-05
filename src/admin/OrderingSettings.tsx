import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PauseCircle, PlayCircle } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { Field, PageHeader, Toggle, useToast } from './shared'

interface OS {
  online_ordering_enabled: boolean; kitchen_closed: boolean; kitchen_closed_message: string | null
  deposit_percent: number; deposit_due_hours: number; balance_due_hours_before: number
  advance_notice_hours: number; advance_max_days: number; max_orders_per_day: number | null
  special_orders_enabled: boolean; special_notice_hours: number; special_max_days: number; special_intro: string | null
  event_orders_enabled: boolean; event_notice_hours: number; event_max_days: number; event_max_per_day: number | null; event_max_guests_per_day: number | null; event_intro: string | null
  customer_emails_enabled: boolean
}
const COLS = 'online_ordering_enabled, kitchen_closed, kitchen_closed_message, deposit_percent, deposit_due_hours, balance_due_hours_before, advance_notice_hours, advance_max_days, max_orders_per_day, special_orders_enabled, special_notice_hours, special_max_days, special_intro, event_orders_enabled, event_notice_hours, event_max_days, event_max_per_day, event_max_guests_per_day, event_intro, customer_emails_enabled'

/** The prominent pause switch shown on every dashboard page. */
export function PauseOrdersButton({ role }: { role: string }) {
  const [s, setS] = useState<{ online_ordering_enabled: boolean; kitchen_closed: boolean } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const load = () => void supabase.from('restaurant_settings').select('online_ordering_enabled, kitchen_closed').eq('id', 1).single().then(({ data }) => setS(data))
  useEffect(load, [])
  if (!s) return null
  if (!s.online_ordering_enabled) return <Link to="/admin/ordering" className="chip bg-ink/10 px-3 py-1.5 text-ink/70">Online ordering is OFF</Link>
  const paused = s.kitchen_closed
  async function toggle() {
    const { error } = await supabase.from('restaurant_settings').update({ kitchen_closed: !paused }).eq('id', 1)
    if (!error) { invalidate('settings'); load() }
    setConfirm(false)
  }
  if (role !== 'admin') return <span className={`chip px-3 py-1.5 ${paused ? 'bg-red-100 text-chilli' : 'bg-emerald-50 text-emerald-800'}`}>{paused ? 'Orders paused' : 'Taking requests'}</span>
  return confirm ? (
    <span className="flex items-center gap-2 rounded-full bg-white px-2 py-1 text-sm shadow ring-1 ring-emerald-900/10">
      {paused ? 'Start taking requests again?' : 'Pause all new requests?'}
      <button onClick={toggle} className={`chip px-3 py-1 ${paused ? 'bg-emerald-700 text-white' : 'bg-chilli text-white'}`}>Yes</button>
      <button onClick={() => setConfirm(false)} className="chip bg-cream-200 px-3 py-1">No</button>
    </span>
  ) : (
    <button onClick={() => setConfirm(true)} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold shadow ring-1 ${paused ? 'bg-chilli text-white ring-chilli' : 'bg-white text-emerald-800 ring-emerald-900/10'}`}>
      {paused ? <><PlayCircle className="h-4 w-4" />Orders PAUSED · resume</> : <><PauseCircle className="h-4 w-4" />Pause orders</>}
    </button>
  )
}

export default function OrderingSettings() {
  const toast = useToast()
  const [s, setS] = useState<OS | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => { void supabase.from('restaurant_settings').select(COLS).eq('id', 1).single().then(({ data }) => setS(data as OS)) }, [])
  if (!s) return <p className="text-ink/60">Loading…</p>
  const set = (p: Partial<OS>) => setS({ ...s, ...p })
  const num = (k: keyof OS, min: number, max: number, nullable = false) => (
    <input type="number" min={min} max={max} className="input" value={(s[k] as number | null) ?? ''} placeholder={nullable ? 'No limit' : undefined}
      onChange={(e) => set({ [k]: e.target.value === '' ? (nullable ? null : min) : Math.max(min, Math.min(max, Math.floor(Number(e.target.value)))) } as Partial<OS>)} />
  )
  async function quick(p: Partial<OS>, msg: string) {
    const { error } = await supabase.from('restaurant_settings').update(p).eq('id', 1)
    if (error) return toast.fail(error)
    setS((c) => (c ? { ...c, ...p } : c)); invalidate('settings'); toast.ok(msg)
  }
  async function save() {
    setSaving(true)
    const { online_ordering_enabled: _a, kitchen_closed: _b, customer_emails_enabled: _c, ...rest } = s!
    const { error } = await supabase.from('restaurant_settings').update({ ...rest, special_intro: rest.special_intro || null, event_intro: rest.event_intro || null, kitchen_closed_message: rest.kitchen_closed_message || null }).eq('id', 1)
    setSaving(false)
    if (error) return toast.fail(error)
    invalidate('settings'); toast.ok('Ordering settings saved')
  }
  const hrs = (h: number) => (h >= 48 && h % 24 === 0 ? `${h / 24} days` : `${h} hours`)

  return (
    <div className="max-w-3xl">
      <PageHeader title="Ordering & Deposits"><button onClick={save} disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save settings'}</button></PageHeader>
      <div className="space-y-6">
        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Taking requests</h2>
          <p className="mb-2 text-xs text-ink/55">These switches work immediately.</p>
          <Toggle checked={s.online_ordering_enabled} onChange={(v) => quick({ online_ordering_enabled: v }, v ? 'Online ordering is ON' : 'Online ordering is OFF')} label="Online ordering switched on" hint="The master switch. While off, customers can browse but not send requests." />
          <Toggle checked={s.kitchen_closed} onChange={(v) => quick({ kitchen_closed: v }, v ? 'Orders paused' : 'Taking requests again')} label="Pause orders" hint="A quick pause for busy days. Same as the button at the top of every page." />
          <Field label="Message customers see while paused"><input className="input" value={s.kitchen_closed_message ?? ''} onChange={(e) => set({ kitchen_closed_message: e.target.value })} placeholder="e.g. We're fully booked this week. Back on Monday!" /></Field>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Deposits</h2>
          <p className="mb-3 text-sm text-ink/60">The deposit is only requested after you accept an order. You can change it on each order. Dish-specific deposits are set in Menu Management.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Default deposit (%)" hint="Starting suggestion, e.g. 30">{num('deposit_percent', 1, 100)}</Field>
            <Field label="Deposit deadline (hours after acceptance)" hint={`Currently ${hrs(s.deposit_due_hours)}`}>{num('deposit_due_hours', 1, 720)}</Field>
            <Field label="Balance due (hours before the order)" hint="0 = on the day">{num('balance_due_hours_before', 0, 720)}</Field>
          </div>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Regular menu &amp; weekend orders</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <Field label="Minimum notice (hours)" hint={`Customers must order at least ${hrs(s.advance_notice_hours)} ahead`}>{num('advance_notice_hours', 0, 720)}</Field>
            <Field label="Furthest ahead (days)">{num('advance_max_days', 1, 365)}</Field>
            <Field label="Max orders per day" hint="Leave empty for no limit. Per-slot limits are under Collection / Delivery.">{num('max_orders_per_day', 1, 1000, true)}</Field>
          </div>
          <p className="mt-2 text-xs text-ink/55">Dishes can need longer notice (set per dish in Menu Management); the longest notice in the basket applies.</p>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Special orders</h2>
          <Toggle checked={s.special_orders_enabled} onChange={(v) => set({ special_orders_enabled: v })} label="Accept special order requests" hint="Bespoke requests for any available date, weekday or weekend." />
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Field label="Minimum notice (hours)" hint={hrs(s.special_notice_hours)}>{num('special_notice_hours', 0, 2160)}</Field>
            <Field label="Furthest ahead (days)">{num('special_max_days', 1, 730)}</Field>
          </div>
          <Field label="Intro text (optional)"><textarea rows={2} className="input" value={s.special_intro ?? ''} onChange={(e) => set({ special_intro: e.target.value })} /></Field>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Event catering &amp; bulk orders</h2>
          <Toggle checked={s.event_orders_enabled} onChange={(v) => set({ event_orders_enabled: v })} label="Accept event catering requests" hint="Customers choose dishes by piece, portion, tray or platter. Set these up per dish in Menu Management → Bulk & catering." />
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            <Field label="Minimum notice (hours)" hint={hrs(s.event_notice_hours)}>{num('event_notice_hours', 0, 2160)}</Field>
            <Field label="Furthest ahead (days)">{num('event_max_days', 1, 730)}</Field>
            <Field label="Max event orders per day" hint="Empty = no limit">{num('event_max_per_day', 1, 100, true)}</Field>
            <Field label="Max guests per day (all events)" hint="Empty = no limit">{num('event_max_guests_per_day', 1, 100000, true)}</Field>
          </div>
          <Field label="Intro text (optional)"><textarea rows={2} className="input" value={s.event_intro ?? ''} onChange={(e) => set({ event_intro: e.target.value })} /></Field>
        </section>

        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Customer emails</h2>
          <p className="mt-1 text-sm">Status: <strong>{s.customer_emails_enabled ? 'On' : 'Off'}</strong>. {s.customer_emails_enabled ? 'Messages are emailed when the email service is connected.' : "Every message is still saved on the order and shown on the customer's order page, and marked “Not sent: email is switched off”. You can copy it or send it on WhatsApp."}</p>
          <p className="mt-2 text-xs text-ink/55">Email needs an email provider and your domain set up first. This switch is turned on during launch, with your approval.</p>
        </section>
        <div className="flex flex-wrap gap-2 text-sm"><Link to="/admin/hours" className="btn-ghost">Blocked dates &amp; opening hours</Link><Link to="/admin/collection" className="btn-ghost">Time slots &amp; slot limits</Link><Link to="/admin/menu" className="btn-ghost">Dish deposits, notice &amp; bulk options</Link></div>
      </div>
      {toast.node}
    </div>
  )
}
