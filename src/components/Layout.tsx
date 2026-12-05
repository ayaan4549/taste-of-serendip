import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Menu as MenuIcon, ShoppingBag, X, Phone, Mail, MapPin, ChevronDown, UserRound } from 'lucide-react'
import { Logo } from './Logo'
import { CartDrawer } from './CartDrawer'
import { WhatsAppButton } from './WhatsAppButton'
import { StructuredData } from './Seo'
import { NewsletterForm } from './NewsletterForm'
import { OpeningHoursList } from './OpeningHours'
import { useCart, cartCount } from '@/store/cart'
import { useSettings } from '@/lib/data'

const NAV = [
  { to: '/', label: 'Home' },
  { to: '/menu', label: 'Menu' },
  { to: '/our-story', label: 'Our Story' },
  { to: '/contact', label: 'Contact' },
]

function Instagram({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  )
}

function Facebook({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M14 8.5V6.8c0-.8.5-1 .9-1H17V2.2L14.1 2C10.9 2 10.2 4.4 10.2 6v2.5H8V12h2.2v10H14V12h2.8l.4-3.5H14z" />
    </svg>
  )
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.7a5.7 5.7 0 1 0 4.9 5.7V9.1a7.4 7.4 0 0 0 4.3 1.4V7.4a4.3 4.3 0 0 1-3.2-1.6z" />
    </svg>
  )
}

export function SocialLinks({ className = '' }: { className?: string }) {
  const { data: s } = useSettings()
  const links = [
    { href: s?.instagram_url, label: 'Instagram', Icon: Instagram },
    { href: s?.facebook_url, label: 'Facebook', Icon: Facebook },
    { href: s?.tiktok_url, label: 'TikTok', Icon: TikTokIcon },
  ].filter((l) => l.href)
  if (!links.length) return null
  return (
    <div className={`flex gap-3 ${className}`}>
      {links.map(({ href, label, Icon }) => (
        <a key={label} href={href!} target="_blank" rel="noopener noreferrer" aria-label={label}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-cream-50/10 text-gold-300 transition hover:bg-gold-500 hover:text-emerald-950">
          <Icon className="h-5 w-5" />
        </a>
      ))}
    </div>
  )
}

export const ORDER_ROUTES = [
  { to: '/order', label: 'Regular Menu', note: 'Order from our menu, at least a day ahead' },
  { to: '/order#weekend-feasts', label: 'Weekend Specials', note: 'Saturday & Sunday feasts' },
  { to: '/special-orders', label: 'Special Orders', note: 'Bespoke food for any date' },
  { to: '/catering', label: 'Event Catering & Bulk Orders', note: 'Trays, platters and pieces for groups' },
]

function OrderMenu() {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  useEffect(() => { setOpen(false) }, [location.pathname, location.hash])
  return (
    <div className="relative" onMouseLeave={() => setOpen(false)}>
      <button onClick={() => setOpen(!open)} onMouseEnter={() => setOpen(true)} aria-expanded={open} aria-haspopup="true" className="flex items-center gap-1 rounded-full px-4 py-2 text-sm font-medium text-ink/70 hover:text-emerald-800">
        Order <ChevronDown className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 w-72 pt-1">
          <ul className="rounded-2xl border border-emerald-900/10 bg-white p-2 shadow-lg">
            {ORDER_ROUTES.map((r) => (
              <li key={r.to}><Link to={r.to} className="block rounded-xl px-3 py-2 hover:bg-emerald-50"><span className="block text-sm font-semibold text-emerald-900">{r.label}</span><span className="block text-xs text-ink/55">{r.note}</span></Link></li>
            ))}
            <li className="mt-1 border-t border-emerald-900/10 pt-1"><Link to="/track" className="block rounded-xl px-3 py-2 text-sm hover:bg-emerald-50">Track an order</Link></li>
          </ul>
        </div>
      )}
    </div>
  )
}

function Header() {
  const [open, setOpen] = useState(false)
  const count = useCart((s) => cartCount(s.lines))
  const openCart = useCart((s) => s.open)
  const location = useLocation()
  useEffect(() => { setOpen(false) }, [location.pathname])

  return (
    <header className="sticky top-0 z-40 border-b border-emerald-900/10 bg-cream-100/95 backdrop-blur no-print">
      <div className="container-x flex h-16 items-center justify-between sm:h-20">
        <Link to="/" aria-label="Taste of Serendip home"><Logo /></Link>
        <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}
              className={({ isActive }) => `rounded-full px-4 py-2 text-sm font-medium transition ${isActive ? 'text-emerald-800 bg-emerald-800/5' : 'text-ink/70 hover:text-emerald-800'}`}>
              {n.label}
            </NavLink>
          ))}
          <OrderMenu />
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/account" className="flex h-11 w-11 items-center justify-center rounded-full text-emerald-900 hover:bg-emerald-800/5" aria-label="My account"><UserRound className="h-6 w-6" /></Link>
          <Link to="/order" className="btn-primary hidden sm:inline-flex">Order Online</Link>
          <button onClick={openCart} className="relative flex h-11 w-11 items-center justify-center rounded-full text-emerald-900 hover:bg-emerald-800/5" aria-label={`Basket, ${count} items`}>
            <ShoppingBag className="h-6 w-6" />
            {count > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold-500 px-1 text-[11px] font-bold text-emerald-950">{count}</span>
            )}
          </button>
          <button onClick={() => setOpen(!open)} className="flex h-11 w-11 items-center justify-center rounded-full text-emerald-900 hover:bg-emerald-800/5 md:hidden" aria-label="Menu" aria-expanded={open}>
            {open ? <X className="h-6 w-6" /> : <MenuIcon className="h-6 w-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="border-t border-emerald-900/10 bg-cream-100 md:hidden" aria-label="Mobile">
          <div className="container-x flex flex-col py-3">
            <p className="px-3 pt-2 text-xs font-semibold uppercase tracking-wide text-ink/45">Order</p>
            {ORDER_ROUTES.map((r) => <Link key={r.to} to={r.to} className="rounded-xl px-3 py-3 text-base font-medium text-ink/80">{r.label}</Link>)}
            <p className="mt-2 border-t border-emerald-900/10 px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-ink/45">Explore</p>
            {[...NAV, { to: '/account', label: 'My Account' }, { to: '/heritage', label: 'Sri Lankan Food Heritage' }, { to: '/delivery', label: 'Delivery & Collection' }, { to: '/faq', label: 'FAQs' }, { to: '/track', label: 'Track an Order' }].map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `rounded-xl px-3 py-3 text-base font-medium ${isActive ? 'bg-emerald-800/5 text-emerald-800' : 'text-ink/80'}`}>
                {n.label}
              </NavLink>
            ))}
            <Link to="/order" className="btn-primary mt-3">Order Online</Link>
          </div>
        </nav>
      )}
    </header>
  )
}

function Footer() {
  const { data: s } = useSettings()
  return (
    <footer className="pattern-bg mt-20 text-cream-100 no-print">
      <div className="border-pattern opacity-60" />
      <div className="container-x grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo light size="lg" />
          <p className="mt-4 text-sm text-cream-200/80">One Island. Many Cultures. One Unforgettable Food Journey.</p>
          <SocialLinks className="mt-5" />
        </div>
        <div>
          <h3 className="mb-3 font-display text-xl text-gold-300">Explore</h3>
          <ul className="space-y-2 text-sm text-cream-200/85">
            <li><Link to="/menu" className="hover:text-gold-300">Our Menu</Link></li>
            <li><Link to="/order" className="hover:text-gold-300">Order Online</Link></li>
            <li><Link to="/our-story" className="hover:text-gold-300">Our Story</Link></li>
            <li><Link to="/heritage" className="hover:text-gold-300">Sri Lankan Food Heritage</Link></li>
            <li><Link to="/delivery" className="hover:text-gold-300">Delivery & Collection</Link></li>
            <li><Link to="/track" className="hover:text-gold-300">Track an Order</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="mb-3 font-display text-xl text-gold-300">Opening Hours</h3>
          <OpeningHoursList dark />
          <div className="mt-4 space-y-1.5 text-sm text-cream-200/85">
            {s?.contact_phone && <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-gold-400" /> <a href={`tel:${s.contact_phone}`}>{s.contact_phone}</a></p>}
            {s?.contact_email && <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-gold-400" /> <a href={`mailto:${s.contact_email}`}>{s.contact_email}</a></p>}
            {s?.address && <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gold-400" /> {s.address}</p>}
          </div>
        </div>
        <div>
          <h3 className="mb-3 font-display text-xl text-gold-300">Stay in touch</h3>
          <p className="mb-3 text-sm text-cream-200/80">Hear about new dishes and offers. No spam, unsubscribe any time.</p>
          <NewsletterForm dark />
        </div>
      </div>
      <div className="border-t border-cream-50/10">
        <div className="container-x flex flex-col gap-3 py-6 text-xs text-cream-200/70 sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Taste of Serendip · Powered by GNEI AI Labs Ltd</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <Link to="/faq" className="hover:text-gold-300">FAQs</Link>
            <Link to="/allergens" className="hover:text-gold-300">Allergens</Link>
            <Link to="/privacy" className="hover:text-gold-300">Privacy</Link>
            <Link to="/terms" className="hover:text-gold-300">Terms</Link>
            <Link to="/refunds" className="hover:text-gold-300">Refunds & Cancellations</Link>
          </div>
        </div>
      </div>
    </footer>
  )
}

function OrderingBanner() {
  const { data: s } = useSettings()
  if (!s) return null
  let msg: string | null = null
  if (!s.online_ordering_enabled) msg = 'Online ordering is not open yet. Browse the menu and check back soon.'
  else if (s.kitchen_closed) msg = s.kitchen_closed_message || 'The kitchen is closed right now.'
  const announce = s.announcement_enabled && s.announcement_text?.trim() ? s.announcement_text.trim() : null
  if (!msg && !announce) return null
  const link = s.announcement_link?.trim()
  return (
    <>
      {msg && <div className="bg-gold-400 px-4 py-2 text-center text-sm font-medium text-emerald-950 no-print">{msg}</div>}
      {announce && (
        <div className="bg-emerald-800 px-4 py-2 text-center text-sm font-medium text-cream-50 no-print">
          {link ? (link.startsWith('/') ? <Link to={link} className="underline decoration-gold-400 underline-offset-2">{announce}</Link> : <a href={link} className="underline decoration-gold-400 underline-offset-2" rel="noopener noreferrer">{announce}</a>) : announce}
        </div>
      )}
    </>
  )
}

export function Layout() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <OrderingBanner />
      <Header />
      <main id="main" className="flex-1"><Outlet /></main>
      <Footer />
      <CartDrawer />
      <WhatsAppButton />
      <StructuredData />
    </div>
  )
}

