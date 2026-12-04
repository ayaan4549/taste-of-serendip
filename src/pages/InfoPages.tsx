import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, Mail, MapPin, MessageCircle, Phone } from 'lucide-react'
import { PageHero } from './ContentPage'
import ContentPage from './ContentPage'
import { useMenu, usePage, useSettings } from '@/lib/data'
import { Markdown } from '@/components/Markdown'
import { OpeningHoursList } from '@/components/OpeningHours'
import { SocialLinks } from '@/components/Layout'
import { useSeo } from '@/components/Seo'
import { whatsappLink } from '@/lib/format'

export function ContactPage() {
  useSeo('Contact Us', 'Contact Taste of Serendip, Sri Lankan cloud kitchen in Glasgow.')
  const { data: s } = useSettings()
  const wa = whatsappLink(s?.whatsapp_number, 'Hi Taste of Serendip, ')
  return (
    <>
      <PageHero eyebrow="Get in touch" title="Contact Us" intro="Questions about the menu, allergens or an order? We're happy to help." />
      <div className="container-x grid gap-6 py-12 md:grid-cols-2">
        <div className="card space-y-4 p-6 sm:p-8">
          <h2 className="font-display text-2xl font-semibold text-emerald-900">Contact details</h2>
          {s?.contact_phone && <a href={`tel:${s.contact_phone}`} className="flex items-center gap-3 text-ink/80"><Phone className="h-5 w-5 text-gold-600" /> {s.contact_phone}</a>}
          {s?.contact_email && <a href={`mailto:${s.contact_email}`} className="flex items-center gap-3 text-ink/80"><Mail className="h-5 w-5 text-gold-600" /> {s.contact_email}</a>}
          {s?.address && <p className="flex items-start gap-3 text-ink/80"><MapPin className="mt-0.5 h-5 w-5 text-gold-600" /> {s.address}</p>}
          {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="btn bg-[#25D366] text-white"><MessageCircle className="h-5 w-5" /> Message us on WhatsApp</a>}
          {!s?.contact_phone && !s?.contact_email && !wa && <p className="text-ink/60">Contact details coming soon.</p>}
          <div className="pt-2"><p className="mb-2 text-sm font-semibold text-emerald-900">Follow us</p><div className="[&_a]:bg-emerald-800 [&_a]:text-gold-300"><SocialLinks /></div></div>
        </div>
        <div className="card p-6 sm:p-8">
          <h2 className="mb-4 font-display text-2xl font-semibold text-emerald-900">Opening hours</h2>
          <OpeningHoursList />
          <p className="mt-6 text-sm text-ink/65">Want to check on an order? <Link to="/track" className="font-semibold text-emerald-800 underline">Track your order</Link>.</p>
        </div>
      </div>
    </>
  )
}

const FAQS: { q: string; a: React.ReactNode }[] = [
  { q: 'How do I order?', a: <>Choose your dishes on our <Link to="/order" className="underline">Order Online</Link> page, select collection or delivery, pick a time and pay securely by card.</> },
  { q: 'Do I need an account?', a: 'No. You can order as a guest. We just need your name, phone number and email to send your confirmation.' },
  { q: 'Where do you deliver?', a: <>We deliver to selected Glasgow postcodes. Enter your postcode at checkout to check. See <Link to="/delivery" className="underline">Delivery & Collection</Link>.</> },
  { q: 'How do I know about allergens?', a: <>Allergen information is shown on every dish, at checkout and on your order confirmation. Read our <Link to="/allergens" className="underline">allergen information</Link> and contact us before ordering if you have an allergy.</> },
  { q: 'Is my payment secure?', a: 'Yes. Card payments are processed on Stripe’s secure checkout. We never see or store your card details.' },
  { q: 'How do I track my order?', a: <>Use the link in your confirmation email, or go to <Link to="/track" className="underline">Track an Order</Link> and enter your order number and email.</> },
  { q: 'Can I cancel or change my order?', a: <>Please call us as soon as possible. See our <Link to="/refunds" className="underline">refund and cancellation policy</Link>.</> },
  { q: 'Can I order by WhatsApp?', a: 'WhatsApp is for questions about the menu and allergens. To place an order, please use the website checkout.' },
]

export function FaqPage() {
  useSeo('Frequently Asked Questions', 'Answers about ordering, delivery, allergens and payment at Taste of Serendip, Glasgow.')
  const [open, setOpen] = useState<number | null>(0)
  return (
    <>
      <PageHero eyebrow="Help" title="Frequently Asked Questions" />
      <div className="container-x max-w-3xl py-12">
        <div className="space-y-3">
          {FAQS.map((f, i) => (
            <div key={f.q} className="card overflow-hidden">
              <button onClick={() => setOpen(open === i ? null : i)} className="flex w-full items-center justify-between gap-4 p-5 text-left font-semibold text-emerald-900" aria-expanded={open === i}>
                {f.q}<ChevronDown className={`h-5 w-5 shrink-0 transition ${open === i ? 'rotate-180' : ''}`} />
              </button>
              {open === i && <div className="px-5 pb-5 text-ink/75">{f.a}</div>}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function DeliveryPage() {
  useSeo('Delivery & Collection', 'Sri Lankan takeaway in Glasgow: local delivery to selected postcodes, or collect from our kitchen.')
  const { data: delivery } = usePage('delivery-policy')
  const { data: collection } = usePage('collection-policy')
  const { data: s } = useSettings()
  return (
    <>
      <PageHero eyebrow="Getting your food" title="Delivery & Collection" />
      <div className="container-x grid gap-6 py-12 md:grid-cols-2">
        <div className="card p-6 sm:p-8">
          <h2 className="mb-4 font-display text-2xl font-semibold text-emerald-900">Local delivery</h2>
          {s && !s.delivery_enabled && <p className="mb-3 rounded-lg bg-gold-300/30 p-3 text-sm">Delivery is currently unavailable.</p>}
          {delivery && <Markdown source={delivery.body} className="text-ink/80" />}
        </div>
        <div className="card p-6 sm:p-8">
          <h2 className="mb-4 font-display text-2xl font-semibold text-emerald-900">Collection</h2>
          {collection && <Markdown source={collection.body} className="text-ink/80" />}
          {s?.address && <p className="flex items-start gap-2 text-ink/80"><MapPin className="mt-0.5 h-5 w-5 text-gold-600" /> {s.address}</p>}
        </div>
        <div className="card p-6 sm:p-8 md:col-span-2">
          <h2 className="mb-4 font-display text-2xl font-semibold text-emerald-900">Opening hours</h2>
          <div className="max-w-sm"><OpeningHoursList /></div>
          <Link to="/order" className="btn-primary mt-6">Order Online</Link>
        </div>
      </div>
    </>
  )
}

export function AllergensPage() {
  const { data } = useMenu()
  return (
    <ContentPage slug="allergens" eyebrow="Food safety" description="Allergen information for every Taste of Serendip dish.">
      {data && (
        <div className="mt-10">
          <h2 className="font-display text-2xl font-semibold text-emerald-900">Allergens by dish</h2>
          <p className="mt-1 text-sm text-ink/60">C = contains · M = may contain. Dishes marked “being confirmed” have not yet been verified. Please contact us before ordering.</p>
          <div className="mt-4 overflow-x-auto rounded-xl border border-emerald-900/10 bg-white">
            <table className="w-full min-w-[900px] text-xs">
              <thead className="bg-emerald-800 text-cream-50">
                <tr>
                  <th className="sticky left-0 bg-emerald-800 p-2 text-left">Dish</th>
                  {data.allergens.map((a) => <th key={a.id} className="p-2 text-center font-medium" title={a.name}>{a.name.replace('Cereals containing gluten', 'Gluten').replace('Sulphur dioxide and sulphites', 'Sulphites')}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.items.map((item, idx) => (
                  <tr key={item.id} className={idx % 2 ? 'bg-cream-100/60' : ''}>
                    <td className="sticky left-0 bg-inherit p-2 font-medium">{item.name}</td>
                    {item.allergens_verified
                      ? data.allergens.map((a) => {
                          const m = item.item_allergens.find((x) => x.allergen_id === a.id)
                          return <td key={a.id} className="p-2 text-center font-semibold text-chilli">{m ? (m.presence === 'contains' ? 'C' : 'M') : ''}</td>
                        })
                      : <td colSpan={data.allergens.length} className="p-2 italic text-amber-800">Being confirmed</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ContentPage>
  )
}

export function NotFound() {
  useSeo('Page not found')
  return (
    <div className="container-x py-24 text-center">
      <h1 className="section-title">Page not found</h1>
      <p className="mt-3 text-ink/70">Sorry, we couldn't find that page.</p>
      <Link to="/" className="btn-primary mt-6">Back to home</Link>
    </div>
  )
}
