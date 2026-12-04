import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Search, ShoppingBag } from 'lucide-react'
import { useMenu, useSettings } from '@/lib/data'
import { DishCard } from '@/components/DishCard'
import { useSeo } from '@/components/Seo'
import { useCart, cartCount, cartSubtotal } from '@/store/cart'
import { gbp } from '@/lib/format'

export default function MenuPage({ ordering = false }: { ordering?: boolean }) {
  useSeo(ordering ? 'Order Online' : 'Our Menu', 'Sri Lankan menu in Glasgow: short eats, kottu roti, rice and curry, Muslim and Malay specials, string hoppers, roti, desserts and Ceylon tea.')
  const { data, loading, error, reload } = useMenu()
  const { data: s } = useSettings()
  const [q, setQ] = useState('')
  const location = useLocation()
  const lines = useCart((st) => st.lines)
  const openCart = useCart((st) => st.open)
  const orderingOpen = !!s?.online_ordering_enabled && !s.kitchen_closed

  useEffect(() => {
    if (!data || !location.hash) return
    const el = document.getElementById(location.hash.slice(1))
    if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }, [data, location.hash])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (data?.items ?? []).filter((i) => !term || i.name.toLowerCase().includes(term) || (i.description ?? '').toLowerCase().includes(term))
  }, [data, q])

  return (
    <div>
      <section className="pattern-bg py-14 text-center text-cream-50 sm:py-20">
        <div className="container-x">
          <p className="eyebrow !text-gold-400">{ordering ? 'Order Online' : 'Our Menu'}</p>
          <h1 className="mt-3 text-4xl font-semibold sm:text-6xl">{ordering ? 'What would you like today?' : 'The Taste of Serendip Menu'}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-cream-200/85">Freshly cooked Sri Lankan dishes for collection or local delivery in Glasgow. Allergen information is shown on every dish.</p>
        </div>
      </section>

      {/* Category bar */}
      <div className="sticky top-16 z-30 border-b border-emerald-900/10 bg-cream-100/95 backdrop-blur sm:top-20">
        <div className="container-x flex items-center gap-3 py-3">
          <div className="relative hidden sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="input w-56 py-2 pl-9" aria-label="Search dishes" />
          </div>
          <nav className="-mx-1 flex flex-1 gap-1 overflow-x-auto px-1 [scrollbar-width:none]" aria-label="Menu categories">
            {(data?.categories ?? []).map((c) => (
              <a key={c.id} href={`#cat-${c.slug}`} className="whitespace-nowrap rounded-full border border-emerald-900/15 bg-white px-3.5 py-1.5 text-sm text-emerald-900 hover:border-emerald-700">{c.name}</a>
            ))}
          </nav>
        </div>
        <div className="container-x pb-3 sm:hidden">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" className="input py-2" aria-label="Search dishes" />
        </div>
      </div>

      <div className="container-x py-10">
        {s?.allergen_notice && <p className="mb-8 rounded-xl border border-gold-500/40 bg-gold-300/20 p-4 text-sm text-ink/80"><strong>Allergies:</strong> {s.allergen_notice}</p>}
        {loading && <p className="py-20 text-center text-ink/60">Loading the menu…</p>}
        {error && <div className="py-20 text-center"><p className="text-chilli">We couldn't load the menu.</p><button onClick={reload} className="btn-outline mt-4">Try again</button></div>}
        {data?.categories.map((c) => {
          const items = filtered.filter((i) => i.category_id === c.id)
          if (!items.length) return null
          return (
            <section key={c.id} id={`cat-${c.slug}`} className="mb-14 scroll-mt-40">
              <h2 className="section-title">{c.name}</h2>
              {c.description && <p className="mt-2 text-ink/70">{c.description}</p>}
              <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((item) => <DishCard key={item.id} item={item} orderingOpen={orderingOpen} />)}
              </div>
            </section>
          )
        })}
        {data && filtered.length === 0 && <p className="py-12 text-center text-ink/60">No dishes match “{q}”.</p>}
      </div>

      {lines.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 p-3 sm:hidden no-print">
          <button onClick={openCart} className="btn-primary w-full justify-between py-4 text-base">
            <span className="flex items-center gap-2"><ShoppingBag className="h-5 w-5" /> View basket ({cartCount(lines)})</span>
            <span>{gbp(cartSubtotal(lines))}</span>
          </button>
        </div>
      )}
    </div>
  )
}
