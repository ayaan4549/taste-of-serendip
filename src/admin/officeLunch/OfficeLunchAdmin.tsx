import { createContext, lazy, Suspense, useContext, type ReactNode } from 'react'
import { NavLink, Route, Routes, Link } from 'react-router-dom'
import { AlertTriangle, CalendarRange, Database, Lock } from 'lucide-react'
import { loadAdminData, useOlLoad, type AdminData } from '@/lib/officeLunch/api'
import { londonToday, rotationWeek } from '@/lib/officeLunch/logic'
import { gbp } from '@/lib/format'
import { PageHeader } from '../shared'

const Planner = lazy(() => import('./Planner'))
const DayEditor = lazy(() => import('./DayEditor'))
const Pricing = lazy(() => import('./Pricing'))
const Availability = lazy(() => import('./Availability'))
const RotationSettings = lazy(() => import('./Settings').then((m) => ({ default: m.RotationSettings })))
const DeliverySettings = lazy(() => import('./Settings').then((m) => ({ default: m.DeliverySettings })))
const CollectionSettings = lazy(() => import('./Settings').then((m) => ({ default: m.CollectionSettings })))
const DailyOrders = lazy(() => import('./Reports').then((m) => ({ default: m.DailyOrders })))
const KitchenSheet = lazy(() => import('./Reports').then((m) => ({ default: m.KitchenSheet })))
const PackingLabels = lazy(() => import('./Reports').then((m) => ({ default: m.PackingLabels })))
const OfficeLunchHistory = lazy(() => import('./History'))
const OfficeLunchSales = lazy(() => import('./Reports').then((m) => ({ default: m.OfficeLunchSales })))

interface Ctx { data: AdminData; reload: () => Promise<void> }
const OlContext = createContext<Ctx | null>(null)
export function useOl(): Ctx {
  const c = useContext(OlContext)
  if (!c) throw new Error('Office Lunch data not loaded')
  return c
}

const TABS = [
  { to: '/admin/office-lunch', label: 'Overview', end: true },
  { to: '/admin/office-lunch/planner', label: 'Four-week Planner' },
  { to: '/admin/office-lunch/pricing', label: 'Meal Types & Prices' },
  { to: '/admin/office-lunch/availability', label: 'Calendar & Overrides' },
  { to: '/admin/office-lunch/delivery', label: 'Delivery' },
  { to: '/admin/office-lunch/collection', label: 'Collection' },
  { to: '/admin/office-lunch/settings', label: 'Rotation Settings' },
  { to: '/admin/office-lunch/orders', label: 'Daily Orders' },
  { to: '/admin/office-lunch/kitchen', label: 'Kitchen Sheet' },
  { to: '/admin/office-lunch/labels', label: 'Labels' },
  { to: '/admin/office-lunch/sales', label: 'Sales' },
  { to: '/admin/office-lunch/history', label: 'History' },
]

export function OlSubNav() {
  return (
    <nav className="no-print mb-6 flex flex-wrap gap-1 rounded-2xl bg-cream-50 p-1 ring-1 ring-emerald-900/5" aria-label="Office Lunch sections">
      {TABS.map((t) => (
        <NavLink key={t.to} to={t.to} end={t.end}
          className={({ isActive }) => `whitespace-nowrap rounded-xl px-3 py-2 text-sm font-medium ${isActive ? 'bg-emerald-800 text-cream-50' : 'text-emerald-900 hover:bg-emerald-800/5'}`}>{t.label}</NavLink>
      ))}
    </nav>
  )
}

/** Shown on every Office Lunch screen until Stage 3a has been approved and run. */
export function NotInstalledNotice() {
  return (
    <div className="card flex gap-4 border-l-4 border-gold-500 p-5" role="status">
      <Database className="mt-0.5 h-6 w-6 shrink-0 text-gold-600" />
      <div className="space-y-2 text-sm">
        <p className="font-display text-xl font-semibold text-emerald-900">The Office Lunch database isn't installed yet</p>
        <p>These screens are built and ready, but the Office Lunch tables don't exist on the shared database. They are created by Stage 3a, which is waiting for your separate approval. Nothing here can be saved until then, and nothing on your existing website has changed.</p>
        <p className="text-ink/60">When Stage 3a is run, this page will show your Office Lunch settings, the four agreed meal prices and an empty four-week planner, ready for your menus.</p>
      </div>
    </div>
  )
}

export function OrderingLockedNotice() {
  return (
    <div className="flex items-start gap-3 rounded-xl bg-emerald-900/5 p-3 text-sm text-emerald-900">
      <Lock className="mt-0.5 h-4 w-4 shrink-0" />
      <p>Office Lunch ordering is <strong>OFF</strong>. It can only be switched on after the separately approved database, checkout and go-live steps, including confirming that the older checkout has been retired. The database enforces this.</p>
    </div>
  )
}

function Section({ children }: { children: ReactNode }) {
  return <Suspense fallback={<p className="text-ink/50">Loading…</p>}>{children}</Suspense>
}

export default function OfficeLunchAdmin() {
  const { data, error, notInstalled, loading, reload } = useOlLoad(loadAdminData)
  return (
    <div>
      <PageHeader title="Office Lunch" />
      <OlSubNav />
      {loading && !data ? <p className="text-ink/50">Loading…</p>
        : notInstalled ? <NotInstalledNotice />
        : error ? <p className="rounded-xl bg-chilli/10 p-4 text-chilli" role="alert">{error}</p>
        : data && (
          <OlContext.Provider value={{ data, reload }}>
            <Section>
              <Routes>
                <Route index element={<Overview />} />
                <Route path="planner" element={<Planner />} />
                <Route path="day/:id" element={<DayEditor />} />
                <Route path="pricing" element={<Pricing />} />
                <Route path="availability" element={<Availability />} />
                <Route path="delivery" element={<DeliverySettings />} />
                <Route path="collection" element={<CollectionSettings />} />
                <Route path="settings" element={<RotationSettings />} />
                <Route path="orders" element={<DailyOrders />} />
                <Route path="kitchen" element={<KitchenSheet />} />
                <Route path="labels" element={<PackingLabels />} />
                <Route path="sales" element={<OfficeLunchSales />} />
                <Route path="history" element={<OfficeLunchHistory />} />
              </Routes>
            </Section>
          </OlContext.Provider>
        )}
    </div>
  )
}

function Overview() {
  const { data } = useOl()
  const { settings: s, templates, mealTypes } = data
  const rotation = templates.filter((t) => t.kind === 'rotation')
  const published = rotation.filter((t) => t.is_published).length
  const today = londonToday()
  const missing: string[] = []
  if (!s.rotation_start_monday) missing.push('rotation start Monday')
  if (s.daily_meal_capacity === null) missing.push('daily meal capacity')
  if (!s.delivery_enabled && !s.collection_enabled) missing.push('delivery or collection')
  return (
    <div className="space-y-6">
      <OrderingLockedNotice />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Daily menus created" value={`${rotation.length} of 20`} />
        <Stat label="Published" value={`${published} of 20`} hint="Menus stay unpublished until you approve every dish" />
        <Stat label="This week" value={s.rotation_start_monday ? (rotationWeek(today, s.rotation_start_monday) ? `Week ${rotationWeek(today, s.rotation_start_monday)}` : 'Before rotation start') : 'Not set'} />
        <Stat label="Ordering" value="OFF" hint="Locked until go-live" />
      </div>
      <div className="card p-5">
        <h2 className="mb-3 font-display text-xl font-semibold text-emerald-900">Meal prices</h2>
        <ul className="grid gap-2 sm:grid-cols-4">
          {mealTypes.map((m) => <li key={m.code} className="rounded-xl bg-white p-3 ring-1 ring-emerald-900/10"><span className="block text-sm text-ink/60">{m.name}</span><span className="text-lg font-semibold">{gbp(m.default_price_pence)}</span></li>)}
        </ul>
      </div>
      {missing.length > 0 && (
        <div className="flex items-start gap-3 rounded-xl bg-gold-500/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-gold-600" />
          <p>Still to configure before Office Lunch can open: {missing.join(', ')}. <Link to="/admin/office-lunch/settings" className="font-semibold underline">Rotation Settings</Link></p>
        </div>
      )}
      <Link to="/admin/office-lunch/planner" className="btn-primary"><CalendarRange className="h-4 w-4" /> Open the four-week planner</Link>
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="card p-4"><p className="text-sm text-ink/60">{label}</p><p className="font-display text-2xl font-semibold text-emerald-900">{value}</p>{hint && <p className="mt-1 text-xs text-ink/50">{hint}</p>}</div>
}
