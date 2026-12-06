import { useEffect, useState, type FormEvent } from 'react'
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom'
import { LayoutDashboard, ClipboardList, UtensilsCrossed, Truck, Clock, Tag, BarChart3, Settings, FileText, LogOut, Menu as MenuIcon, X, Radio, FolderTree, CalendarHeart, Users, ShoppingBag, CreditCard, Wheat, ShieldCheck, ChefHat, Wallet, SlidersHorizontal, Calculator, Briefcase } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { Logo } from '@/components/Logo'
import { useAdminSession } from './shared'
import { PauseOrdersButton } from './OrderingSettings'
import { OrderAlerts } from './OrderAlerts'

// Staff see only the order screens; everything that changes prices, payments, delivery, content or accounts is admin-only.
const NAV = [
  { to: '/admin', label: 'Dashboard Overview', Icon: LayoutDashboard, end: true, group: 'Orders' },
  { to: '/admin/live', label: 'Live Orders', Icon: Radio, group: 'Orders' },
  { to: '/admin/orders', label: 'Orders & Requests', Icon: ClipboardList, group: 'Orders' },
  { to: '/admin/kitchen', label: 'Kitchen Prep', Icon: ChefHat, group: 'Orders' },
  { to: '/admin/balances', label: 'Outstanding Balances', Icon: Wallet, adminOnly: true, group: 'Orders' },
  { to: '/admin/menu', label: 'Menu Management', Icon: UtensilsCrossed, adminOnly: true, group: 'Menu' },
  { to: '/admin/prices', label: 'Prices & Availability', Icon: Tag, adminOnly: true, group: 'Menu' },
  { to: '/admin/costing', label: 'Food Costing', Icon: Calculator, adminOnly: true, group: 'Menu' },
  { to: '/admin/categories', label: 'Categories', Icon: FolderTree, adminOnly: true, group: 'Menu' },
  { to: '/admin/weekend', label: 'Weekend Set Menus', Icon: CalendarHeart, adminOnly: true, group: 'Menu' },
  { to: '/admin/office-lunch', label: 'Office Lunch', Icon: Briefcase, adminOnly: true, group: 'Menu' },
  { to: '/admin/offers', label: 'Special Offers', Icon: Tag, adminOnly: true, group: 'Menu' },
  { to: '/admin/allergens', label: 'Allergens & Ingredients', Icon: Wheat, adminOnly: true, group: 'Menu' },
  { to: '/admin/customers', label: 'Customers', Icon: Users, adminOnly: true, group: 'Business' },
  { to: '/admin/delivery', label: 'Delivery Management', Icon: Truck, adminOnly: true, group: 'Business' },
  { to: '/admin/collection', label: 'Collection Management', Icon: ShoppingBag, adminOnly: true, group: 'Business' },
  { to: '/admin/hours', label: 'Opening Hours', Icon: Clock, adminOnly: true, group: 'Business' },
  { to: '/admin/payments', label: 'Payments', Icon: CreditCard, adminOnly: true, group: 'Business' },
  { to: '/admin/reports', label: 'Sales & Reports', Icon: BarChart3, adminOnly: true, group: 'Business' },
  { to: '/admin/content', label: 'Website Content', Icon: FileText, adminOnly: true, group: 'Settings' },
  { to: '/admin/ordering', label: 'Ordering & Deposits', Icon: SlidersHorizontal, adminOnly: true, group: 'Settings' },
  { to: '/admin/settings', label: 'Restaurant Settings', Icon: Settings, adminOnly: true, group: 'Settings' },
  { to: '/admin/accounts', label: 'Administrator Accounts', Icon: ShieldCheck, adminOnly: true, group: 'Settings' },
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

const adminOnlyPath = (p: string) => NAV.some((n) => n.adminOnly && (p === n.to || p.startsWith(`${n.to}/`))) || p.startsWith('/admin/story')

export default function AdminLayout() {
  const { session, role, loading } = useAdminSession()
  const { pathname } = useLocation()
  // Lets the dashboard be added to a phone's home screen as "Serendip Kitchen" (needed for iPhone notifications)
  useEffect(() => {
    const link = document.createElement('link')
    link.rel = 'manifest'; link.href = '/admin.webmanifest'
    document.head.appendChild(link)
    document.title = 'Kitchen dashboard | Taste of Serendip'
    let robots = document.querySelector('meta[name="robots"]')
    if (!robots) { robots = document.createElement('meta'); robots.setAttribute('name', 'robots'); document.head.appendChild(robots) }
    robots.setAttribute('content', 'noindex, nofollow')
    return () => link.remove()
  }, [])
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
  const groups = [...new Set(nav.map((n) => n.group))]
  const links = (
    <nav className="space-y-4 p-3">
      {groups.map((g) => (
        <div key={g} className="space-y-0.5">
          <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-gold-400/80">{g}</p>
          {nav.filter((n) => n.group === g).map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium ${isActive ? 'bg-gold-500 text-emerald-950' : 'text-cream-100/85 hover:bg-white/10'}`}>
              <Icon className="h-[18px] w-[18px] shrink-0" />{label}
            </NavLink>
          ))}
        </div>
      ))}
      <button onClick={() => supabase.auth.signOut()} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-cream-100/70 hover:bg-white/10"><LogOut className="h-5 w-5" /> Sign out</button>
    </nav>
  )

  return (
    <div className="min-h-screen bg-cream-100 lg:flex">
      <aside className="pattern-bg sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto lg:block no-print">
        <div className="p-5"><Link to="/"><Logo light /></Link></div>
        {links}
      </aside>
      <div className="pattern-bg flex items-center justify-between p-3 lg:hidden no-print">
        <Logo light />
        <button onClick={() => setOpen(!open)} className="p-2 text-cream-50" aria-label="Menu">{open ? <X /> : <MenuIcon />}</button>
      </div>
      {open && <div className="pattern-bg lg:hidden no-print">{links}</div>}
      <div className="fixed right-16 top-2.5 z-40 rounded-full bg-white shadow-md ring-1 ring-emerald-900/10 lg:right-6 lg:top-4 no-print"><OrderAlerts /></div>
      <main className="min-w-0 flex-1 p-4 sm:p-8 lg:pr-20">
        <div className="mb-3 flex justify-end no-print"><PauseOrdersButton role={role} /></div>
        {role === 'staff' && adminOnlyPath(pathname) ? <p className="card p-6">This section is for administrators only.</p> : <Outlet context={{ role }} />}
      </main>
    </div>
  )
}
