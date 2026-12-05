import { useEffect } from 'react'
import { useOpeningHours, useSettings } from '@/lib/data'

const BASE = 'Taste of Serendip'

/** Set the page title and meta description. */
// The site-wide description from index.html, used when a page doesn't set its own
const DEFAULT_DESCRIPTION = typeof document !== 'undefined' ? document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '' : ''

export function useSeo(title: string, description?: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${BASE}` : `${BASE} | Sri Lankan Food in Glasgow`
    let m = document.querySelector('meta[name="description"]')
    if (!m) { m = document.createElement('meta'); m.setAttribute('name', 'description'); document.head.appendChild(m) }
    m.setAttribute('content', description || DEFAULT_DESCRIPTION)
  }, [title, description])
}

/** schema.org Restaurant data built ONLY from details the owner has entered (nothing invented). */
export function StructuredData() {
  const { data: s } = useSettings()
  const { data: hours } = useOpeningHours()
  useEffect(() => {
    if (!s) return
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const json: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: s.business_name,
      servesCuisine: ['Sri Lankan'],
      url: window.location.origin,
      areaServed: 'Glasgow',
      hasMenu: `${window.location.origin}/menu`,
      acceptsReservations: false,
    }
    if (s.contact_phone) json.telephone = s.contact_phone
    if (s.contact_email) json.email = s.contact_email
    if (s.address) json.address = { '@type': 'PostalAddress', streetAddress: s.address, addressLocality: 'Glasgow', addressCountry: 'GB' }
    const sameAs = [s.instagram_url, s.facebook_url, s.tiktok_url].filter(Boolean)
    if (sameAs.length) json.sameAs = sameAs
    const open = (hours ?? []).filter((h) => !h.is_closed)
    if (open.length) json.openingHoursSpecification = open.map((h) => ({
      '@type': 'OpeningHoursSpecification', dayOfWeek: days[h.day_of_week], opens: h.opens_at?.slice(0, 5), closes: h.closes_at?.slice(0, 5),
    }))
    let el = document.getElementById('ld-restaurant')
    if (!el) { el = document.createElement('script'); el.id = 'ld-restaurant'; el.setAttribute('type', 'application/ld+json'); document.head.appendChild(el) }
    el.textContent = JSON.stringify(json)
  }, [s, hours])
  return null
}
