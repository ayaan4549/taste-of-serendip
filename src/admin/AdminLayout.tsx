import { useState, type FormEvent } from 'react'
import { NavLink, Outlet, Link } from 'react-router-dom'
import { LayoutDashboard, ClipboardList, UtensilsCrossed, Truck, Clock, Tag, BarChart3, Settings, FileText, BookOpen, LogOut, Menu as MenuIcon, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Logo } from '@/components/Logo'
import { useAdminSession } from './shared'

const NAV = [
  { to: '/admin', label: 'Overview', Icon: LayoutDashboard, end: true },
  { to: '/admin/orders', label: 'Orders', Icon: ClipboardList },
  { to: '/admin/menu', label: 'Menu', Icon: UtensilsCrossed, adminOnly: true },
  { to: '/admin/delivery', label: 'Delivery & Slots', Icon: Truck, adminOnly: true },
  { to: '/admin/hours', label: 'Opening Hours', Icon: Clock, adminOnly: true },
  { to: '/admin/promotions', label: 'Promotions', Icon: Tag, adminOnly: true },
  { to: '/admin/reports', label: 'Reports', Icon: BarChart3 },
  { to: '/admin/story', label: 'Our Story', Icon: BookOpen, adminOnly: true },
  { to: '/admin/content', label: 'Pages & Reviews', Icon: FileText, adminOnly: true },
  { to: '/admin/settings', label: 'Settings', Icon: Settings, adminOnly: true },
]

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError('Incorrect email or password.')
    setBusy(false)
  }
  return (
    <div className="pattern-bg flex min-h-screen items-center justify-center p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6 sm:p-8">
        <div className="flex justify-center"><Logo /></div>
        <h1 className="text-center font-display text-2xl font-semibold text-emerald-900">Kitchen dashboard</h1>
        <div><label htmlFor="e" className="label">Email</label><input id="e" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="input" /></div>
        <div><label htmlFor="p" className="label">Password</label><input id="p" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input" /></div>
        {error && <p className="text-sm text-chilli" role="alert">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="text-center text-xs text-ink/50"><Link to="/" className="underline">Back to website</Link></p>
      </form>
    </div>
  )
}

export default function AdminLayout() {
  const { session, role, loading } = useAdminSession()
  const [open, setOpen] = useState(false)

  if (loading) return <div className="flex min-h-screen items-center justify-center text-ink/60">Loading…</div>
  if (!session) return <Login />
  if (!role) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">This account doesn't have access to the kitchen dashboard.</p>
        <button onClick={() => supabase.auth.signOut()} className="btn-outline">Sign out</button>
      </div>
    )
  }

  const nav = NAV.filter((n) => role === 'admin' || !n.adminOnly)
  const links = (
    <nav className="space-y-1 p-3">
      {nav.map(({ to, label, Icon, end }) => (
        <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
          className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? 'bg-gold-500 text-emerald-950' : 'text-cream-100/85 hover:bg-white/10'}`}>
          <Icon className="h-5 w-5" />{label}
        </NavLink>
      ))}
      <button onClick={() => supabase.auth.signOut()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-cream-100/70 hover:bg-white/10"><LogOut className="h-5 w-5" /> Sign out</button>
    </nav>
  )

  return (
    <div className="min-h-screen bg-cream-100 lg:flex">
      <aside className="pattern-bg hidden w-64 shrink-0 lg:block no-print">
        <div className="p-5"><Link to="/"><Logo light /></Link></div>
        {links}
      </aside>
      <div className="pattern-bg flex items-center justify-between p-3 lg:hidden no-print">
        <Logo light />
        <button onClick={() => setOpen(!open)} className="p-2 text-cream-50" aria-label="Menu">{open ? <X /> : <MenuIcon />}</button>
      </div>
      {open && <div className="pattern-bg lg:hidden no-print">{links}</div>}
      <main className="min-w-0 flex-1 p-4 sm:p-8"><Outlet context={{ role }} /></main>
    </div>
  )
}
