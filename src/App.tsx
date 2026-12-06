import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from '@/components/Layout'
import Home from '@/pages/Home'
import MenuPage from '@/pages/Menu'
import ContentPage from '@/pages/ContentPage'
import StoryPage from '@/pages/StoryPage'
import Checkout from '@/pages/Checkout'
import { OrderConfirmation, OrderViewPage, TrackOrder } from '@/pages/OrderStatus'
import { EventCateringPage, SpecialOrderPage } from '@/pages/Catering'
import AccountPage from '@/pages/Account'
import { AllergensPage, ContactPage, DeliveryPage, FaqPage, NotFound } from '@/pages/InfoPages'

// The admin dashboard is loaded separately so customers never download it.
const AdminLayout = lazy(() => import('@/admin/AdminLayout'))
const Overview = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.Overview })))
const OrdersList = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.OrdersList })))
const OrderDetail = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.OrderDetail })))
const MenuAdmin = lazy(() => import('@/admin/MenuAdmin'))
const DeliveryAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.DeliveryAdmin })))
const CollectionAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.CollectionAdmin })))
const KitchenPrep = lazy(() => import('@/admin/Kitchen').then((m) => ({ default: m.KitchenPrep })))
const Balances = lazy(() => import('@/admin/Kitchen').then((m) => ({ default: m.Balances })))
const CostingSection = lazy(() => import('@/admin/costing/Costing'))
const Prices = lazy(() => import('@/admin/Prices'))
const OrderingSettings = lazy(() => import('@/admin/OrderingSettings'))
const LiveOrders = lazy(() => import('@/admin/LiveOrders'))
const Categories = lazy(() => import('@/admin/Categories'))
const WeekendMenus = lazy(() => import('@/admin/WeekendMenus'))
const Customers = lazy(() => import('@/admin/Customers'))
const Payments = lazy(() => import('@/admin/Payments'))
const AllergensAdmin = lazy(() => import('@/admin/AllergensAdmin'))
const Accounts = lazy(() => import('@/admin/Accounts'))
const HoursAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.HoursAdmin })))
const PromotionsAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.PromotionsAdmin })))
const ReportsAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.ReportsAdmin })))
const SettingsAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.SettingsAdmin })))
const StoryAdmin = lazy(() => import('@/admin/StoryAdmin'))
const ContentAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.ContentAdmin })))
const OfficeLunchAdmin = lazy(() => import('@/admin/officeLunch/OfficeLunchAdmin'))
// Office Lunch: reachable at /office-lunch but not linked from the site's navigation until launch.
const OfficeLunchPage = lazy(() => import('@/pages/OfficeLunch'))
const OfficeLunchCheckout = lazy(() => import('@/pages/OfficeLunchCheckout'))
const OfficeLunchConfirmation = lazy(() => import('@/pages/OfficeLunchCheckout').then((m) => ({ default: m.OfficeLunchConfirmation })))

const Loading = () => <div className="flex min-h-[50vh] items-center justify-center text-ink/50">Loading…</div>

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="menu" element={<MenuPage />} />
            <Route path="order" element={<MenuPage ordering />} />
            <Route path="checkout" element={<Checkout />} />
            <Route path="order/confirmation" element={<OrderConfirmation />} />
            <Route path="order/view" element={<OrderViewPage />} />
            <Route path="track" element={<TrackOrder />} />
            <Route path="special-orders" element={<SpecialOrderPage />} />
            <Route path="catering" element={<EventCateringPage />} />
            <Route path="office-lunch" element={<OfficeLunchPage />} />
            <Route path="office-lunch/checkout" element={<OfficeLunchCheckout />} />
            <Route path="office-lunch/confirmation" element={<OfficeLunchConfirmation />} />
            <Route path="account/*" element={<AccountPage />} />
            <Route path="our-story" element={<StoryPage />} />
            <Route path="heritage" element={<StoryPage mode="heritage" />} />
            <Route path="delivery" element={<DeliveryPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="faq" element={<FaqPage />} />
            <Route path="allergens" element={<AllergensPage />} />
            <Route path="privacy" element={<ContentPage key="privacy" slug="privacy" eyebrow="Legal" description="How Taste of Serendip collects, uses and protects your personal information." />} />
            <Route path="terms" element={<ContentPage key="terms" slug="terms" eyebrow="Legal" description="Terms and conditions for ordering from Taste of Serendip, Glasgow." />} />
            <Route path="refunds" element={<ContentPage key="refunds" slug="refunds" eyebrow="Legal" description="Refund and cancellation policy for Taste of Serendip orders." />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="live" element={<LiveOrders />} />
            <Route path="orders" element={<OrdersList />} />
            <Route path="orders/:id" element={<OrderDetail />} />
            <Route path="kitchen" element={<KitchenPrep />} />
            <Route path="balances" element={<Balances />} />
            <Route path="ordering" element={<OrderingSettings />} />
            <Route path="prices" element={<Prices />} />
            <Route path="costing/*" element={<CostingSection />} />
            <Route path="menu" element={<MenuAdmin />} />
            <Route path="categories" element={<Categories />} />
            <Route path="weekend" element={<WeekendMenus />} />
            <Route path="allergens" element={<AllergensAdmin />} />
            <Route path="customers" element={<Customers />} />
            <Route path="delivery" element={<DeliveryAdmin />} />
            <Route path="collection" element={<CollectionAdmin />} />
            <Route path="payments" element={<Payments />} />
            <Route path="accounts" element={<Accounts />} />
            <Route path="hours" element={<HoursAdmin />} />
            <Route path="offers" element={<PromotionsAdmin />} />
            <Route path="promotions" element={<PromotionsAdmin />} />
            <Route path="reports" element={<ReportsAdmin />} />
            <Route path="settings" element={<SettingsAdmin />} />
            <Route path="content" element={<ContentAdmin />} />
            <Route path="story" element={<StoryAdmin />} />
            <Route path="office-lunch/*" element={<OfficeLunchAdmin />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
