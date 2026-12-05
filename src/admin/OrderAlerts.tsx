import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, BellRing, Smartphone, Volume2, VolumeX, X } from 'lucide-react'
import { supabase, callFunction } from '@/lib/supabase'
import { gbp } from '@/lib/format'
import { enableSound, playChime, setSoundWanted, soundWanted, useOrdersRealtime } from './realtime'

interface NewOrder { id: string; order_number: string; customer_name: string; fulfilment: string; slot_start: string; scheduled_date: string; total_pence: number }

const LIVE_PAYMENT = ['paid', 'pay_on_collection', 'partially_refunded']

/** Bell in the dashboard header: counts new orders, pops up an alert and chimes on every admin page. */
export function OrderAlerts() {
  const [orders, setOrders] = useState<NewOrder[]>([])
  const [popup, setPopup] = useState<NewOrder | null>(null)
  const [open, setOpen] = useState(false)
  const [sound, setSound] = useState(soundWanted())
  const seen = useRef<Set<string> | null>(null)
  const baseTitle = useRef(document.title)

  const load = useCallback(async () => {
    const { data } = await supabase.from('orders')
      .select('id, order_number, customer_name, fulfilment, slot_start, scheduled_date, total_pence')
      .or(`status.in.(pending_approval,cancellation_requested),and(status.eq.new,payment_status.in.(${LIVE_PAYMENT.join(',')}))`)
      .order('created_at', { ascending: false }).limit(50)
    const rows = (data ?? []) as NewOrder[]
    if (seen.current) {
      const fresh = rows.filter((o) => !seen.current!.has(o.id))
      if (fresh.length) { setPopup(fresh[0]); playChime() }
    }
    seen.current = new Set([...(seen.current ?? []), ...rows.map((o) => o.id)])
    setOrders(rows)
  }, [])

  useEffect(() => { void load() }, [load])
  useOrdersRealtime(() => { void load() })
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  // Browsers only allow sound after a tap: unlock it on the first tap if this device wants sound
  useEffect(() => {
    const unlock = () => { if (soundWanted()) enableSound() }
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  // Show the count in the browser tab, e.g. "(2) Taste of Serendip"
  useEffect(() => {
    const t = document.title.replace(/^\(\d+\)\s*/, '') || baseTitle.current
    document.title = orders.length ? `(${orders.length}) ${t}` : t
  }, [orders.length])

  // Repeat the chime every 30s while a new order hasn't been accepted
  useEffect(() => {
    if (!orders.length) return
    const t = setInterval(() => playChime(), 30000)
    return () => clearInterval(t)
  }, [orders.length])

  return (
    <>
      <div className="relative">
        <button onClick={() => setOpen((v) => !v)} className={`relative rounded-full p-2 ${orders.length ? 'bg-gold-400 text-emerald-950' : 'text-ink/70 hover:bg-emerald-900/5'}`} aria-label={`${orders.length} requests waiting`}>
          {orders.length ? <BellRing className="h-5 w-5 animate-pulse" /> : <Bell className="h-5 w-5" />}
          {orders.length > 0 && <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-chilli px-1 text-[11px] font-bold text-white">{orders.length}</span>}
        </button>
        {open && (
          <div className="absolute right-0 z-50 mt-2 w-[min(92vw,360px)] rounded-2xl bg-white p-4 text-sm shadow-xl ring-1 ring-emerald-900/10">
            <div className="mb-2 flex items-center justify-between"><p className="font-semibold text-emerald-900">Waiting for you</p><button onClick={() => setOpen(false)} aria-label="Close"><X className="h-4 w-4" /></button></div>
            {orders.length ? (
              <ul className="mb-3 max-h-60 space-y-2 overflow-y-auto">
                {orders.map((o) => (
                  <li key={o.id}><Link to={`/admin/orders/${o.id}`} onClick={() => setOpen(false)} className="block rounded-lg bg-gold-300/25 p-2 hover:bg-gold-300/40">
                    <strong>{o.order_number}</strong> · {o.customer_name}<br /><span className="text-xs text-ink/65 capitalize">{o.fulfilment} {o.slot_start.slice(0, 5)} · {gbp(o.total_pence)}</span>
                  </Link></li>
                ))}
              </ul>
            ) : <p className="mb-3 text-ink/55">Nothing waiting.</p>}
            <Link to="/admin/live" onClick={() => setOpen(false)} className="btn-primary mb-3 w-full justify-center">Open Live Orders</Link>
            <div className="space-y-3 border-t border-emerald-900/10 pt-3">
              <button onClick={() => { const v = !sound; setSound(v); setSoundWanted(v); if (v) playChime() }} className="flex w-full items-center gap-2 text-left">
                {sound ? <Volume2 className="h-4 w-4 text-emerald-700" /> : <VolumeX className="h-4 w-4 text-ink/45" />}
                <span className="flex-1">Sound on this device</span><span className={`chip ${sound ? 'bg-emerald-100 text-emerald-800' : 'bg-ink/10'}`}>{sound ? 'On' : 'Off'}</span>
              </button>
              <PushSettings />
            </div>
          </div>
        )}
      </div>
      {popup && (
        <div className="fixed bottom-4 right-4 z-[60] w-[min(92vw,360px)] rounded-2xl bg-emerald-900 p-4 text-cream-50 shadow-2xl no-print" role="alert">
          <div className="flex items-start gap-3">
            <BellRing className="mt-0.5 h-6 w-6 shrink-0 text-gold-400" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">New request {popup.order_number}</p>
              <p className="text-sm text-cream-100/85">{popup.customer_name} · <span className="capitalize">{popup.fulfilment}</span> {popup.slot_start.slice(0, 5)} · {gbp(popup.total_pence)}</p>
              <div className="mt-3 flex gap-2">
                <Link to={`/admin/orders/${popup.id}`} onClick={() => setPopup(null)} className="rounded-full bg-gold-400 px-4 py-1.5 text-sm font-semibold text-emerald-950">View order</Link>
                <button onClick={() => setPopup(null)} className="rounded-full px-3 py-1.5 text-sm text-cream-100/80 hover:bg-white/10">Dismiss</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

// ---------------- Phone / computer notifications (Web Push) ----------------
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function b64ToUint8(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)))
}

export function PushSettings() {
  const [state, setState] = useState<'loading' | 'unsupported' | 'ios-install' | 'blocked' | 'off' | 'on'>('loading')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!supported()) return setState(isIOS() && !isStandalone() ? 'ios-install' : 'unsupported')
    if (Notification.permission === 'denied') return setState('blocked')
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    setState(sub ? 'on' : 'off')
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  async function turnOn() {
    setBusy(true); setMsg(null)
    try {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') { setState(perm === 'denied' ? 'blocked' : 'off'); return }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      const { public_key } = await callFunction<{ public_key: string }>('push', { action: 'public_key' }, true)
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(public_key) })
      const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
      const { data: { user } } = await supabase.auth.getUser()
      const label = `${isIOS() ? 'iPhone/iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computer'} · ${new Date().toLocaleDateString('en-GB')}`
      const { error } = await supabase.from('push_subscriptions').upsert({ user_id: user!.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, device_label: label }, { onConflict: 'endpoint' })
      if (error) throw error
      setState('on')
      await callFunction('push', { action: 'test' }, true)
      setMsg('Done. A test notification is on its way.')
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not turn on notifications.')
    } finally { setBusy(false) }
  }

  async function turnOff() {
    setBusy(true); setMsg(null)
    const reg = await navigator.serviceWorker.getRegistration('/')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
      await sub.unsubscribe()
    }
    setState('off'); setBusy(false)
  }

  async function test() {
    setBusy(true); setMsg(null)
    try {
      const r = await callFunction<{ sent: number }>('push', { action: 'test' }, true)
      setMsg(r.sent ? 'Test sent. It should appear in a few seconds.' : 'No devices found. Turn notifications off and on again.')
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Test failed') }
    setBusy(false)
  }

  return (
    <div>
      <div className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-emerald-700" /><span className="flex-1">Notifications on this device</span>
        {state === 'on' && <span className="chip bg-emerald-100 text-emerald-800">On</span>}
      </div>
      <p className="mt-1 text-xs text-ink/60">Get an alert for every new order, even when the dashboard is closed.</p>
      <div className="mt-2">
        {state === 'off' && <button onClick={turnOn} disabled={busy} className="btn-primary w-full justify-center !py-2">{busy ? 'Turning on…' : 'Turn on notifications'}</button>}
        {state === 'on' && <div className="flex gap-2"><button onClick={test} disabled={busy} className="btn-outline flex-1 justify-center !py-2">Send test</button><button onClick={turnOff} disabled={busy} className="btn-ghost !py-2">Turn off</button></div>}
        {state === 'ios-install' && <p className="rounded-lg bg-gold-300/25 p-2 text-xs">On iPhone: tap the <strong>Share</strong> button, choose <strong>Add to Home Screen</strong>, open the dashboard from the new icon, then turn notifications on here.</p>}
        {state === 'blocked' && <p className="rounded-lg bg-red-50 p-2 text-xs text-chilli">Notifications are blocked for this site. Allow them in your browser or phone settings, then reload this page.</p>}
        {state === 'unsupported' && <p className="text-xs text-ink/55">This browser can't show notifications. Try Chrome, Edge, Firefox or Safari.</p>}
      </div>
      {msg && <p className="mt-2 text-xs text-emerald-800">{msg}</p>}
    </div>
  )
}
