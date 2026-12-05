import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, BellOff, Bike, Printer, ShoppingBag, Wifi, WifiOff } from 'lucide-react'
import { callFunction, supabase } from '@/lib/supabase'
import { formatDate, gbp, londonToday } from '@/lib/format'
import { ORDER_TYPE_LABELS, PAYMENT_LABELS, STATUS_LABELS, UNIT_LABELS, type OrderStatus, type OrderType, type PaymentStatus } from '@/lib/types'
import { PageHeader, statusColour, useToast } from './shared'
import { playChime, setSoundWanted, soundWanted, useOrdersRealtime } from './realtime'

interface LiveOrder {
  id: string; order_number: string; order_type: OrderType; is_test: boolean; amount_paid_pence: number; customer_name: string; customer_phone: string
  fulfilment: 'collection' | 'delivery'; scheduled_date: string; slot_start: string; slot_end: string
  total_pence: number; status: OrderStatus; payment_status: PaymentStatus; order_notes: string | null; postcode: string | null; created_at: string
  order_items: { item_name: string; variant_name: string | null; unit: string | null; quantity: number; special_instructions: string | null }[]
}

const LIVE_PAYMENT = ['paid', 'pay_on_collection', 'partially_refunded']
const ACTIVE: OrderStatus[] = ['pending_approval', 'info_requested', 'confirmed', 'new', 'accepted', 'preparing', 'ready_for_collection', 'out_for_delivery']
const COLUMNS: { title: string; statuses: OrderStatus[] }[] = [
  { title: 'New requests (not confirmed)', statuses: ['pending_approval', 'info_requested'] },
  { title: 'Confirmed: deposit paid', statuses: ['confirmed', 'new', 'accepted'] },
  { title: 'Preparing', statuses: ['preparing'] },
  { title: 'Ready / On the way', statuses: ['ready_for_collection', 'out_for_delivery'] },
]

function nextActions(o: LiveOrder): { to: OrderStatus; label: string }[] {
  switch (o.status) {
    case 'confirmed': return [{ to: 'preparing', label: 'Start preparing' }]
    case 'preparing': return [o.fulfilment === 'delivery' ? { to: 'out_for_delivery', label: 'Out for delivery' } : { to: 'ready_for_collection', label: 'Ready for collection' }]
    case 'ready_for_collection':
    case 'out_for_delivery': return [{ to: 'completed', label: 'Complete' }]
    default: return []
  }
}

export default function LiveOrders() {
  const [orders, setOrders] = useState<LiveOrder[]>([])
  const [scope, setScope] = useState<'today' | 'upcoming'>('today')
  const [sound, setSound] = useState(soundWanted())
  const [connected, setConnected] = useState(true)
  const [flash, setFlash] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const seen = useRef<Set<string> | null>(null)
  const toast = useToast()
  const today = londonToday()

  const load = useCallback(async () => {
    let q = supabase.from('orders')
      .select('id, order_number, order_type, is_test, amount_paid_pence, customer_name, customer_phone, fulfilment, scheduled_date, slot_start, slot_end, total_pence, status, payment_status, order_notes, postcode, created_at, order_items(item_name, variant_name, unit, quantity, special_instructions)')
      .in('status', ACTIVE)
      .order('scheduled_date').order('slot_start')
    q = scope === 'today' ? q.lte('scheduled_date', today) : q.gte('scheduled_date', today)
    const { data, error } = await q
    if (error) { setConnected(false); return }
    setConnected(true)
    // Legacy 'new'/'accepted' orders only count if they were paid under the old checkout
    const rows = ((data ?? []) as LiveOrder[]).filter((o) => !['new', 'accepted'].includes(o.status) || LIVE_PAYMENT.includes(o.payment_status))
    // Chime for orders we haven't seen before (not on first load)
    const newIds = rows.filter((o) => o.status === 'pending_approval').map((o) => o.id)
    if (seen.current) {
      const fresh = newIds.filter((id) => !seen.current!.has(id))
      if (fresh.length) {
        const o = rows.find((r) => r.id === fresh[0])
        setFlash(`New request ${o?.order_number ?? ''} from ${o?.customer_name ?? ''}`)
      }
    }
    seen.current = new Set([...(seen.current ?? []), ...newIds])
    setOrders(rows)
  }, [scope, today])

  useEffect(() => { seen.current = null; void load() }, [load])
  useOrdersRealtime(() => { void load() })
  // Safety net in case the live connection drops (e.g. tablet sleeps)
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  async function move(o: LiveOrder, to: OrderStatus) {
    setBusy(o.id)
    try { await callFunction('admin-orders', { action: 'set_status', order_id: o.id, status: to }, true) } catch (e) { setBusy(null); return toast.fail(e) }
    setBusy(null)
    toast.ok(`${o.order_number}: ${STATUS_LABELS[to]}`)
    void load()
  }

  return (
    <div>
      <PageHeader title="Live Orders">
        <span className={`chip gap-1 ${connected ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-chilli'}`}>{connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}{connected ? 'Live' : 'Reconnecting…'}</span>
        <div className="flex rounded-full bg-white p-1 ring-1 ring-emerald-900/10">
          {(['today', 'upcoming'] as const).map((s) => (
            <button key={s} onClick={() => setScope(s)} className={`rounded-full px-4 py-1.5 text-sm font-medium ${scope === s ? 'bg-emerald-800 text-cream-50' : 'text-ink/70'}`}>{s === 'today' ? 'Today' : 'Upcoming'}</button>
          ))}
        </div>
        <button onClick={() => { const v = !sound; setSound(v); setSoundWanted(v); if (v) playChime() }} className={sound ? 'btn-primary' : 'btn-outline'}>
          {sound ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}{sound ? 'Sound on' : 'Turn on sound'}
        </button>
      </PageHeader>
      {!sound && <p className="mb-4 text-sm text-ink/60">Tap <strong>Turn on sound</strong> to hear a chime for new orders on this device. For alerts when the dashboard is closed, tap the bell (top right) and turn on notifications.</p>}
      {flash && (
        <button onClick={() => setFlash(null)} className="mb-4 flex w-full items-center gap-3 rounded-xl bg-gold-400 p-4 text-left font-semibold text-emerald-950 animate-pulse">
          <Bell className="h-5 w-5" /> {flash} (tap to dismiss)
        </button>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((col) => {
          const list = orders.filter((o) => col.statuses.includes(o.status))
          return (
            <section key={col.title} className="rounded-2xl bg-cream-200/60 p-3">
              <h2 className="mb-3 flex items-center justify-between px-1 font-semibold text-emerald-900">{col.title}<span className="chip bg-white">{list.length}</span></h2>
              <div className="space-y-3">
                {list.map((o) => (
                  <article key={o.id} className={`card p-3 text-sm ${o.status === 'pending_approval' ? 'ring-2 ring-gold-500' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <Link to={`/admin/orders/${o.id}`} className="font-semibold text-emerald-800 underline">{o.order_number}</Link>
                      <span className={`chip ${statusColour[o.status]}`}>{STATUS_LABELS[o.status]}</span>
                    </div>
                    <p className="mt-1 flex flex-wrap gap-1 text-xs"><span className="chip bg-cream-200">{ORDER_TYPE_LABELS[o.order_type]}</span>{o.is_test && <span className="chip bg-sky-100 text-sky-800">TEST</span>}</p>
                    <p className="mt-1 flex items-center gap-1.5 font-medium">
                      {o.fulfilment === 'delivery' ? <Bike className="h-4 w-4 text-indigo-700" /> : <ShoppingBag className="h-4 w-4 text-emerald-700" />}
                      {o.scheduled_date !== today && `${formatDate(o.scheduled_date)} · `}{o.slot_start.slice(0, 5)}–{o.slot_end.slice(0, 5)}
                      {o.fulfilment === 'delivery' && o.postcode && <span className="text-ink/60">· {o.postcode}</span>}
                    </p>
                    <p className="text-ink/70">{o.customer_name} · <a href={`tel:${o.customer_phone}`} className="underline">{o.customer_phone}</a></p>
                    <ul className="mt-2 space-y-0.5 border-t border-emerald-900/10 pt-2">
                      {o.order_items.map((i, k) => (
                        <li key={k}><strong>{i.quantity}{i.unit ? ` ${UNIT_LABELS[i.unit] ?? i.unit}` : '×'}</strong> {i.item_name}{i.variant_name ? ` (${i.variant_name})` : ''}{i.special_instructions && <span className="block text-xs font-semibold text-chilli">Note: {i.special_instructions}</span>}</li>
                      ))}
                    </ul>
                    {o.order_notes && <p className="mt-1 rounded bg-gold-300/30 px-2 py-1 text-xs font-semibold">{o.order_notes}</p>}
                    <p className="mt-2 text-xs text-ink/60">{o.total_pence ? gbp(o.total_pence) : 'Quote needed'} · {PAYMENT_LABELS[o.payment_status]}{o.total_pence > o.amount_paid_pence && o.amount_paid_pence > 0 ? ` · collect ${gbp(o.total_pence - o.amount_paid_pence)}` : ''}</p>
                    {(o.status === 'pending_approval' || o.status === 'info_requested') && <p className="mt-1 text-xs font-semibold text-amber-800">Do not prepare: not confirmed yet.</p>}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(o.status === 'pending_approval' || o.status === 'info_requested') && <Link to={`/admin/orders/${o.id}`} className="btn-primary !px-3 !py-1.5">Review request</Link>}
                      {nextActions(o).map((a) => (
                        <button key={a.to} disabled={busy === o.id} onClick={() => move(o, a.to)} className={a.to === 'cancelled' ? 'btn-outline !border-chilli/40 !px-3 !py-1.5 !text-chilli' : 'btn-primary !px-3 !py-1.5'}>{a.label}</button>
                      ))}
                      <Link to={`/admin/orders/${o.id}`} className="btn-ghost !px-2 !py-1.5" title="Open and print"><Printer className="h-4 w-4" /></Link>
                    </div>
                  </article>
                ))}
                {!list.length && <p className="px-1 py-4 text-center text-xs text-ink/45">No orders</p>}
              </div>
            </section>
          )
        })}
      </div>
      <p className="mt-4 text-xs text-ink/50">Only confirmed orders (deposit verified) go to the kitchen columns. Requests are shown first so you can review them; never prepare a request before it's confirmed.</p>
      {toast.node}
    </div>
  )
}
