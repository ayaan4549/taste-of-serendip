import { useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { AlertCircle, LogOut, MapPin, Package, Plus, Star, Trash2, UserRound } from 'lucide-react'
import { callFunction, supabase } from '@/lib/supabase'
import { formatDate, gbp } from '@/lib/format'
import { useSeo } from '@/components/Seo'
import { ORDER_TYPE_LABELS, STATUS_LABELS, type OrderStatus, type OrderType } from '@/lib/types'
import { OrderPanel, type OrderView } from '@/pages/OrderStatus'
import { ORDER_ROUTES } from '@/components/Layout'

function AuthForms() {
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null)
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'up') {
        if (password.length < 8) throw new Error('Please use a password of at least 8 characters.')
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: `${location.origin}/account` } })
        if (error) throw error
        setMsg({ ok: true, text: data.session ? 'Account created.' : 'Account created. Please check your email to confirm your address, then sign in.' })
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/account/password` })
        if (error) throw error
        setMsg({ ok: true, text: "If there's an account for that email, we've sent a link to reset your password." })
      }
    } catch (err) {
      const t = err instanceof Error ? err.message : 'Something went wrong'
      setMsg({ ok: false, text: /signups not allowed|signup is disabled/i.test(t) ? "New accounts can't be created online yet. You can still order as a guest." : /invalid login/i.test(t) ? 'Email or password not recognised.' : t })
    }
    setBusy(false)
  }

  return (
    <div className="card mx-auto max-w-md p-6">
      <h1 className="font-display text-3xl font-semibold text-emerald-900">{mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create an account' : 'Reset your password'}</h1>
      <p className="mt-2 text-sm text-ink/65">{mode === 'up' ? 'Save your details and addresses, and see all your orders in one place.' : mode === 'in' ? 'See your orders, pay deposits and reorder favourites.' : "We'll email you a link."}</p>
      <form onSubmit={submit} className="mt-5 space-y-3">
        {mode === 'up' && <div><label htmlFor="nm" className="label">Full name</label><input id="nm" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></div>}
        <div><label htmlFor="em" className="label">Email</label><input id="em" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></div>
        {mode !== 'reset' && <div><label htmlFor="pw" className="label">Password</label><input id="pw" type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'up' ? 8 : 1} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} /></div>}
        {msg && <p className={`rounded-lg p-3 text-sm ${msg.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-chilli'}`} role="status">{msg.text}</p>}
        <button disabled={busy} className="btn-primary w-full">{busy ? 'Please wait…' : mode === 'in' ? 'Sign in' : mode === 'up' ? 'Create account' : 'Send reset link'}</button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm">
        {mode !== 'in' ? <button onClick={() => setMode('in')} className="underline">Sign in instead</button> : <button onClick={() => setMode('up')} className="underline">Create an account</button>}
        {mode === 'in' && <button onClick={() => setMode('reset')} className="text-ink/60 underline">Forgot password?</button>}
      </div>
      <p className="mt-5 border-t border-emerald-900/10 pt-4 text-center text-sm text-ink/60">No account needed to order: you can check out as a guest. <Link to="/track" className="underline">Track a guest order</Link></p>
    </div>
  )
}

function NewPassword() {
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const navigate = useNavigate()
  return (
    <form onSubmit={async (e) => { e.preventDefault(); const { error } = await supabase.auth.updateUser({ password: pw }); if (error) setMsg(error.message); else navigate('/account') }} className="card mx-auto max-w-md space-y-3 p-6">
      <h1 className="font-display text-2xl font-semibold text-emerald-900">Choose a new password</h1>
      <input type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} className="input" autoComplete="new-password" aria-label="New password" />
      {msg && <p className="text-sm text-chilli">{msg}</p>}
      <button className="btn-primary w-full">Save password</button>
    </form>
  )
}

interface MyOrder { order_number: string; order_type: OrderType; status: OrderStatus; scheduled_date: string; slot_start: string; fulfilment: string; total_pence: number; amount_paid_pence: number }

function MyOrders() {
  const [orders, setOrders] = useState<MyOrder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { callFunction<{ orders: MyOrder[] }>('customer-order', { action: 'my_orders' }, true).then((r) => setOrders(r.orders)).catch((e) => setError(e.message)) }, [])
  const active = (orders ?? []).filter((o) => !['completed', 'declined', 'cancelled', 'refunded'].includes(o.status))
  const past = (orders ?? []).filter((o) => ['completed', 'declined', 'cancelled', 'refunded'].includes(o.status))
  if (error) return <p className="text-chilli">{error}</p>
  if (!orders) return <p className="text-ink/60">Loading…</p>
  if (!orders.length) return (
    <div className="card p-6"><p>You haven't placed any orders with this account yet.</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">{ORDER_ROUTES.map((r) => <Link key={r.to} to={r.to} className="rounded-xl border border-emerald-900/10 p-3 hover:bg-emerald-50"><span className="font-semibold text-emerald-900">{r.label}</span><span className="block text-xs text-ink/55">{r.note}</span></Link>)}</div>
    </div>
  )
  const List = ({ list, title }: { list: MyOrder[]; title: string }) => list.length ? (
    <section><h2 className="mb-2 font-display text-xl font-semibold text-emerald-900">{title}</h2>
      <ul className="space-y-2">{list.map((o) => (
        <li key={o.order_number}><Link to={`/account/orders/${o.order_number}`} className="card flex flex-wrap items-center justify-between gap-2 p-4 hover:ring-2 hover:ring-emerald-700/20">
          <span><span className="block font-semibold">{o.order_number}</span><span className="text-sm text-ink/60">{ORDER_TYPE_LABELS[o.order_type]} · {formatDate(o.scheduled_date)} · {o.fulfilment}</span></span>
          <span className="text-right"><span className="chip bg-cream-200">{STATUS_LABELS[o.status]}</span><span className="mt-1 block text-sm">{o.total_pence ? gbp(o.total_pence) : 'Quote pending'}</span></span>
        </Link></li>
      ))}</ul>
    </section>
  ) : null
  return <div className="space-y-6"><List list={active} title="Current orders" /><List list={past} title="Order history" /></div>
}

function MyOrderDetail() {
  const { num = '' } = useParams()
  const [o, setO] = useState<OrderView | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { callFunction<OrderView>('customer-order', { action: 'get', order_number: num }, true).then(setO).catch((e) => setError(e.message)) }, [num])
  return <div><Link to="/account" className="text-sm underline">← All orders</Link><div className="mt-4">{error ? <p className="text-chilli">{error}</p> : o ? <OrderPanel o={o} access={{ order_number: num }} onChange={setO} /> : <p className="text-ink/60">Loading…</p>}</div></div>
}

function Profile({ user }: { user: User }) {
  const [p, setP] = useState({ full_name: '', phone: '', email_updates: false })
  const [saved, setSaved] = useState<string | null>(null)
  useEffect(() => { void supabase.from('profiles').select('full_name, phone, email_updates').eq('id', user.id).maybeSingle().then(({ data }) => data && setP({ full_name: data.full_name ?? '', phone: data.phone ?? '', email_updates: !!data.email_updates })) }, [user.id])
  async function save(e: FormEvent) {
    e.preventDefault(); setSaved(null)
    const { error } = await supabase.from('profiles').update({ full_name: p.full_name.trim() || null, phone: p.phone.trim() || null, email_updates: p.email_updates }).eq('id', user.id)
    setSaved(error ? `Could not save: ${error.message}` : 'Saved.')
  }
  return (
    <form onSubmit={save} className="card max-w-lg space-y-3 p-6">
      <p className="text-sm text-ink/60">Signed in as <strong>{user.email}</strong></p>
      <div><label htmlFor="fn" className="label">Full name</label><input id="fn" className="input" value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} autoComplete="name" /></div>
      <div><label htmlFor="ph" className="label">Phone</label><input id="ph" type="tel" className="input" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} autoComplete="tel" /></div>
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={p.email_updates} onChange={(e) => setP({ ...p, email_updates: e.target.checked })} className="mt-0.5" />Email me order updates when email is available</label>
      {saved && <p className="text-sm" role="status">{saved}</p>}
      <button className="btn-primary">Save details</button>
    </form>
  )
}

interface Address { id: string; label: string | null; line1: string; line2: string | null; city: string; postcode: string; is_default: boolean }
function Addresses({ user }: { user: User }) {
  const [list, setList] = useState<Address[]>([])
  const [f, setF] = useState({ label: '', line1: '', line2: '', city: 'Glasgow', postcode: '' })
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = () => void supabase.from('customer_addresses').select('*').order('is_default', { ascending: false }).order('created_at').then(({ data }) => setList((data ?? []) as Address[]))
  useEffect(load, [user.id])
  async function add(e: FormEvent) {
    e.preventDefault(); setError(null)
    const { error: err } = await supabase.from('customer_addresses').insert({ user_id: user.id, label: f.label.trim() || null, line1: f.line1.trim(), line2: f.line2.trim() || null, city: f.city.trim() || 'Glasgow', postcode: f.postcode.trim().toUpperCase(), is_default: list.length === 0 })
    if (err) { setError(err.message); return }
    setF({ label: '', line1: '', line2: '', city: 'Glasgow', postcode: '' }); setAdding(false); load()
  }
  async function makeDefault(id: string) {
    await supabase.from('customer_addresses').update({ is_default: false }).eq('user_id', user.id)
    await supabase.from('customer_addresses').update({ is_default: true }).eq('id', id); load()
  }
  async function remove(id: string) { await supabase.from('customer_addresses').delete().eq('id', id); load() }
  return (
    <div className="max-w-xl space-y-3">
      {list.map((a) => (
        <div key={a.id} className="card flex items-start justify-between gap-3 p-4">
          <p className="text-sm"><MapPin className="mr-1 inline h-4 w-4 text-emerald-700" /><strong>{a.label || 'Address'}</strong>{a.is_default && <span className="chip ml-2 bg-emerald-50 text-emerald-800">Default</span>}<span className="block text-ink/70">{[a.line1, a.line2, a.city, a.postcode].filter(Boolean).join(', ')}</span></p>
          <div className="flex gap-1">{!a.is_default && <button onClick={() => makeDefault(a.id)} className="btn-ghost !px-2" aria-label="Make default"><Star className="h-4 w-4" /></button>}<button onClick={() => remove(a.id)} className="btn-ghost !px-2" aria-label="Delete address"><Trash2 className="h-4 w-4" /></button></div>
        </div>
      ))}
      {!list.length && !adding && <p className="text-sm text-ink/60">No saved addresses yet.</p>}
      {adding ? (
        <form onSubmit={add} className="card grid gap-3 p-4 sm:grid-cols-2">
          <input className="input sm:col-span-2" placeholder="Label (e.g. Home, Work)" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} aria-label="Label" />
          <input className="input sm:col-span-2" placeholder="Address line 1" required minLength={3} value={f.line1} onChange={(e) => setF({ ...f, line1: e.target.value })} aria-label="Address line 1" />
          <input className="input" placeholder="Address line 2" value={f.line2} onChange={(e) => setF({ ...f, line2: e.target.value })} aria-label="Address line 2" />
          <input className="input" placeholder="Town / city" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} aria-label="Town or city" />
          <input className="input" placeholder="Postcode" required value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} aria-label="Postcode" />
          {error && <p className="text-sm text-chilli sm:col-span-2">{error}</p>}
          <div className="flex gap-2 sm:col-span-2"><button className="btn-primary">Save address</button><button type="button" onClick={() => setAdding(false)} className="btn-ghost">Cancel</button></div>
        </form>
      ) : <button onClick={() => setAdding(true)} className="btn-outline"><Plus className="h-4 w-4" />Add an address</button>}
    </div>
  )
}

export default function AccountPage() {
  useSeo('My account')
  const [user, setUser] = useState<User | null | undefined>(undefined)
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => setUser(data.user ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setUser(s?.user ?? null))
    return () => sub.subscription.unsubscribe()
  }, [])
  if (user === undefined) return <div className="container-x py-10 text-ink/60">Loading…</div>
  return (
    <div className="container-x max-w-4xl py-10">
      {!user ? (
        <Routes><Route path="password" element={<NewPassword />} /><Route path="*" element={<AuthForms />} /></Routes>
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h1 className="section-title">My account</h1>
            <button onClick={() => supabase.auth.signOut()} className="btn-ghost"><LogOut className="h-4 w-4" />Sign out</button>
          </div>
          <nav className="mb-6 flex gap-2 overflow-x-auto" aria-label="Account">
            {[['/account', 'Orders', Package], ['/account/profile', 'Profile', UserRound], ['/account/addresses', 'Addresses', MapPin]].map(([to, label, Icon]) => {
              const I = Icon as typeof Package
              return <NavLink key={to as string} to={to as string} end className={({ isActive }) => `chip gap-1 px-4 py-2 ${isActive ? 'bg-emerald-800 text-white' : 'bg-cream-200'}`}><I className="h-4 w-4" />{label as string}</NavLink>
            })}
          </nav>
          <Routes>
            <Route index element={<MyOrders />} />
            <Route path="orders/:num" element={<MyOrderDetail />} />
            <Route path="profile" element={<Profile user={user} />} />
            <Route path="addresses" element={<Addresses user={user} />} />
            <Route path="password" element={<NewPassword />} />
            <Route path="*" element={<p className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />Page not found. <Link to="/account" className="underline">Back to your account</Link></p>} />
          </Routes>
        </>
      )}
    </div>
  )
}
