import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Layout } from '@/components/Layout'
import Home from '@/pages/Home'
import MenuPage from '@/pages/Menu'
import ContentPage from '@/pages/ContentPage'
import Checkout from '@/pages/Checkout'
import { OrderConfirmation, TrackOrder } from '@/pages/OrderStatus'
import { AllergensPage, ContactPage, DeliveryPage, FaqPage, NotFound } from '@/pages/InfoPages'

// The admin dashboard is loaded separately so customers never download it.
const AdminLayout = lazy(() => import('@/admin/AdminLayout'))
const Overview = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.Overview })))
const OrdersList = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.OrdersList })))
const OrderDetail = lazy(() => import('@/admin/Orders').then((m) => ({ default: m.OrderDetail })))
const MenuAdmin = lazy(() => import('@/admin/MenuAdmin'))
const DeliveryAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.DeliveryAdmin })))
const HoursAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.HoursAdmin })))
const PromotionsAdmin = lazy(() => import('@/admin/Operations').then((m) => ({ default: m.PromotionsAdmin })))
const ReportsAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.ReportsAdmin })))
const SettingsAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.SettingsAdmin })))
const ContentAdmin = lazy(() => import('@/admin/ReportsSettings').then((m) => ({ default: m.ContentAdmin })))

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
            <Route path="track" element={<TrackOrder />} />
            <Route path="our-story" element={<ContentPage slug="our-story" eyebrow="About us" description="The story behind Taste of Serendip, a Sri Lankan cloud kitchen in Glasgow." />} />
            <Route path="heritage" element={<ContentPage slug="heritage" eyebrow="Food culture" description="Sri Lanka's diverse culinary heritage: Sinhala, Tamil, Sri Lankan Muslim and Malay traditions." />} />
            <Route path="delivery" element={<DeliveryPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="faq" element={<FaqPage />} />
            <Route path="allergens" element={<AllergensPage />} />
            <Route path="privacy" element={<ContentPage slug="privacy" eyebrow="Legal" />} />
            <Route path="terms" element={<ContentPage slug="terms" eyebrow="Legal" />} />
            <Route path="refunds" element={<ContentPage slug="refunds" eyebrow="Legal" />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="orders" element={<OrdersList />} />
            <Route path="orders/:id" element={<OrderDetail />} />
            <Route path="menu" element={<MenuAdmin />} />
            <Route path="delivery" element={<DeliveryAdmin />} />
            <Route path="hours" element={<HoursAdmin />} />
            <Route path="promotions" element={<PromotionsAdmin />} />
            <Route path="reports" element={<ReportsAdmin />} />
            <Route path="settings" element={<SettingsAdmin />} />
            <Route path="content" element={<ContentAdmin />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
