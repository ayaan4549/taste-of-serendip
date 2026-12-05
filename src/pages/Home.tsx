import { Link } from 'react-router-dom'
import { ArrowRight, ChefHat, ShoppingBag, Clock, Truck, Store, Star, ShieldCheck } from 'lucide-react'
import { useMenu, useReviews, useSettings, useSiteContent, useWeekendDates } from '@/lib/data'
import { DishCard } from '@/components/DishCard'
import { OpeningHoursList } from '@/components/OpeningHours'
import { ORDER_ROUTES, SocialLinks } from '@/components/Layout'
import { useSeo } from '@/components/Seo'

const FEATURED_CATEGORIES = [
  { slug: 'kottu-street-food', title: 'Kottu & Street Food' },
  { slug: 'rice-curry', title: 'Rice & Curry' },
  { slug: 'roti-hoppers', title: 'Roti & Hoppers' },
  { slug: 'muslim-malay-specials', title: 'Sri Lankan Muslim Specials' },
  { slug: 'starters-short-eats', title: 'Starters & Short Eats' },
  { slug: 'desserts', title: 'Traditional Desserts' },
]

export default function Home() {
  useSeo('', 'Sri Lankan food in Glasgow: kottu roti, rice and curry, string hoppers, short eats and desserts. Order online for collection or local delivery.')
  const { data: s } = useSettings()
  const { data: menu } = useMenu()
  const { data: reviews } = useReviews()
  const { data: content } = useSiteContent()
  const { data: weekend } = useWeekendDates()
  // Editable homepage text (Website Content in the dashboard), with the original wording as a fallback
  const t = (key: string, fallback: string) => (content?.[key]?.trim() ? content[key] : fallback)
  const orderingOpen = !!s?.online_ordering_enabled && !s.kitchen_closed
  const weekendCat = menu?.categories.find((c) => c.slug === 'weekend-feasts')
  const isFeast = (i: { id: string; category_id: string }) => (weekendCat && i.category_id === weekendCat.id) || !!weekend?.menuIds.includes(i.id)
  const feasts = (menu?.items ?? []).filter(isFeast)
  const featured = (menu?.items ?? []).filter((i) => i.is_featured && !isFeast(i)).slice(0, 6)

  return (
    <>
      {/* Hero */}
      <section className="pattern-bg relative overflow-hidden text-cream-50">
        {s?.hero_image_url && <img src={s.hero_image_url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />}
        <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-emerald-900/30" />
        <div className="container-x relative grid items-center gap-10 py-20 sm:py-28 lg:grid-cols-[1.2fr_1fr]">
          <div className="animate-fade-up">
            <p className="eyebrow !text-gold-400">{t('hero_eyebrow', 'One Island · Many Cultures')}</p>
            <h1 className="mt-4 text-5xl font-semibold leading-[1.05] sm:text-6xl lg:text-7xl">{t('hero_title', 'Discover the Taste of')} <span className="italic text-gold-400">{t('hero_title_highlight', 'Sri Lanka')}</span></h1>
            <p className="mt-6 max-w-xl text-lg text-cream-200/90">{t('hero_text', "From traditional home cooking to the vibrant flavours of Colombo's street food, experience the island one dish at a time.")}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/order" className="btn-gold px-7 py-3.5 text-base"><ShoppingBag className="h-5 w-5" /> Order Online</Link>
              <Link to="/menu" className="btn border border-cream-50/40 px-7 py-3.5 text-base text-cream-50 hover:bg-cream-50/10">Explore Our Menu</Link>
            </div>
            <p className="mt-6 text-sm text-cream-200/75">{t('hero_note', 'Collection and local delivery across Glasgow')}</p>
          </div>
          <div className="hidden justify-center lg:flex">
            <div className="relative">
              <div className="absolute inset-0 rounded-full bg-gold-500/25 blur-3xl" />
              <div className="relative flex h-[26rem] w-[26rem] items-center justify-center rounded-full bg-cream-50 shadow-2xl ring-4 ring-gold-400/70">
                <picture>
                  <source srcSet="/logo-hero.webp" type="image/webp" />
                  <img src="/logo-hero.png" alt="Taste of Serendip logo" width={720} height={574} className="w-[21rem]" />
                </picture>
              </div>
            </div>
          </div>
        </div>
        <div className="border-pattern opacity-50" />
      </section>

      {/* Weekend feasts */}
      {feasts.length > 0 && (
        <section className="relative overflow-hidden bg-cream-200/60 py-16 sm:py-20">
          <div className="container-x">
            <div className="mx-auto max-w-2xl text-center">
              <p className="eyebrow">{t('weekend_eyebrow', 'Saturday & Sunday')}</p>
              <h2 className="section-title mt-2">{t('weekend_title', 'The Weekend Sri Lankan Feast')}</h2>
              <p className="mt-3 text-lg text-ink/70">{t('weekend_text', 'Bring the flavours of Sri Lanka to your weekend.')}</p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {feasts.map((item) => <DishCard key={item.id} item={item} orderingOpen={orderingOpen} />)}
            </div>
            <p className="mt-8 text-center text-sm text-ink/60">{t('weekend_note', 'Weekend orders subject to availability. Advance ordering recommended.')}</p>
          </div>
        </section>
      )}

      {/* Categories */}
      <section className="container-x pt-16 sm:pt-20" aria-labelledby="ways-to-order">
        <p className="eyebrow text-center">Order ahead</p>
        <h2 id="ways-to-order" className="section-title mt-2 text-center">Ways to order</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-ink/70">Every order is a request we review personally. Once we accept it, a deposit confirms your booking.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {ORDER_ROUTES.map((r) => (
            <Link key={r.to} to={r.to} className="card group p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
              <p className="font-display text-xl font-semibold text-emerald-900">{r.label}</p>
              <p className="mt-1 text-sm text-ink/65">{r.note}</p>
              <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-emerald-800">Start <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" /></span>
            </Link>
          ))}
        </div>
      </section>

      <section className="container-x py-16 sm:py-20">
        <div className="text-center">
          <p className="eyebrow">The Menu</p>
          <h2 className="section-title mt-2">A journey across the island</h2>
        </div>
        <div className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {FEATURED_CATEGORIES.map((c, i) => (
            <Link key={c.slug} to={`/menu#cat-${c.slug}`} className="pattern-bg group relative flex aspect-[4/3] items-end overflow-hidden rounded-2xl p-4 shadow-card sm:aspect-[16/10] sm:p-6">
              <div className="absolute inset-0 bg-gradient-to-t from-emerald-950/90 to-transparent" />
              <span className="absolute right-4 top-4 font-display text-5xl italic text-gold-400/30">{String(i + 1).padStart(2, '0')}</span>
              <div className="relative">
                <h3 className="font-display text-xl font-semibold text-cream-50 sm:text-2xl">{c.title}</h3>
                <span className="mt-1 inline-flex items-center gap-1 text-sm text-gold-300 transition group-hover:gap-2">View dishes <ArrowRight className="h-4 w-4" /></span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Popular dishes */}
      {featured.length > 0 && (
        <section className="bg-cream-200/50 py-16 sm:py-20">
          <div className="container-x">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">Popular Dishes</p>
                <h2 className="section-title mt-2">Island favourites</h2>
              </div>
              <Link to="/menu" className="btn-outline">Full menu <ArrowRight className="h-4 w-4" /></Link>
            </div>
            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((item) => <DishCard key={item.id} item={item} orderingOpen={orderingOpen} />)}
            </div>
          </div>
        </section>
      )}

      {/* Story */}
      <section className="container-x grid items-center gap-10 py-16 sm:py-20 lg:grid-cols-2">
        <div className="pattern-bg relative aspect-[4/3] overflow-hidden rounded-3xl shadow-card">
          <div className="absolute inset-6 rounded-2xl border border-gold-400/40" />
          <div className="absolute inset-0 flex items-center justify-center p-10 text-center">
            <p className="font-display text-3xl italic leading-snug text-cream-50 sm:text-4xl">“One Island. Many Cultures. One Unforgettable Food Journey.”</p>
          </div>
        </div>
        <div>
          <p className="eyebrow">Our Food Story</p>
          <h2 className="section-title mt-2">{t('story_teaser_title', 'The many kitchens of Sri Lanka')}</h2>
          <p className="mt-4 leading-relaxed text-ink/75">{t('story_teaser_text', 'Our menu brings together Sinhala, Tamil, Sri Lankan Muslim and Malay cooking, shaped by centuries of Indian, Arab, Portuguese, Dutch, British and Chinese influence. Every dish is cooked to order in our Glasgow kitchen.')}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/our-story" className="btn-primary">Our Story</Link>
            <Link to="/heritage" className="btn-outline">Sri Lankan Food Heritage</Link>
          </div>
        </div>
      </section>

      {/* Halal promise: only shown once the owner has verified and enabled it */}
      {s?.halal_statement_enabled && s.halal_statement_text && (
        <section className="container-x">
          <div className="card flex flex-col items-start gap-4 border-l-4 border-gold-500 p-6 sm:flex-row sm:items-center sm:p-8">
            <ShieldCheck className="h-10 w-10 shrink-0 text-gold-600" />
            <div>
              <h2 className="font-display text-2xl font-semibold text-emerald-900">Our halal promise</h2>
              <p className="mt-1 text-ink/75">{s.halal_statement_text}</p>
            </div>
          </div>
        </section>
      )}

      {/* How it works */}
      <section className="container-x py-16 sm:py-20">
        <div className="text-center">
          <p className="eyebrow">How Ordering Works</p>
          <h2 className="section-title mt-2">Fresh food in four easy steps</h2>
        </div>
        <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { Icon: ChefHat, t: 'Choose your dishes', d: 'Browse the menu, pick portions and extras.' },
            { Icon: Truck, t: 'Collection or delivery', d: 'Collect from our kitchen or get local delivery.' },
            { Icon: Clock, t: 'Pick a time', d: 'Choose an available time slot that suits you.' },
            { Icon: ShieldCheck, t: 'Pay securely', d: 'Card payments are handled securely by Stripe.' },
          ].map(({ Icon, t, d }, i) => (
            <li key={t} className="card p-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-800 text-gold-400"><Icon className="h-5 w-5" /></span>
                <span className="font-display text-3xl italic text-gold-500">{i + 1}</span>
              </div>
              <h3 className="mt-4 font-display text-xl font-semibold text-emerald-900">{t}</h3>
              <p className="mt-1 text-sm text-ink/70">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Reviews: real, admin-approved reviews only */}
      {reviews && reviews.length > 0 && (
        <section className="bg-cream-200/50 py-16 sm:py-20">
          <div className="container-x">
            <div className="text-center">
              <p className="eyebrow">Customer Reviews</p>
              <h2 className="section-title mt-2">What our customers say</h2>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {reviews.map((r) => (
                <figure key={r.id} className="card p-6">
                  <div className="flex gap-0.5 text-gold-500" aria-label={`${r.rating} out of 5 stars`}>
                    {Array.from({ length: 5 }).map((_, i) => <Star key={i} className={`h-4 w-4 ${i < r.rating ? 'fill-current' : 'opacity-30'}`} />)}
                  </div>
                  <blockquote className="mt-3 text-ink/80">“{r.body}”</blockquote>
                  <figcaption className="mt-3 text-sm font-semibold text-emerald-900">{r.customer_name}{r.source && <span className="font-normal text-ink/50"> · {r.source}</span>}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Info strip */}
      <section className="container-x py-16 sm:py-20">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="card p-6">
            <h3 className="flex items-center gap-2 font-display text-2xl font-semibold text-emerald-900"><Clock className="h-5 w-5 text-gold-600" /> Opening hours</h3>
            <div className="mt-4"><OpeningHoursList /></div>
          </div>
          <div className="card p-6">
            <h3 className="flex items-center gap-2 font-display text-2xl font-semibold text-emerald-900"><Truck className="h-5 w-5 text-gold-600" /> Delivery & collection</h3>
            <p className="mt-4 text-sm text-ink/75">We deliver to selected Glasgow postcodes. Check your postcode at checkout. If we don't deliver to you yet, you can collect instead.</p>
            <Link to="/delivery" className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-emerald-800">More information <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="pattern-bg rounded-2xl p-6 text-cream-50 shadow-card">
            <h3 className="flex items-center gap-2 font-display text-2xl font-semibold"><Store className="h-5 w-5 text-gold-400" /> Ready to order?</h3>
            <p className="mt-4 text-sm text-cream-200/85">Freshly cooked Sri Lankan food, ready when you are.</p>
            <Link to="/order" className="btn-gold mt-5">Order Online</Link>
            <SocialLinks className="mt-5" />
          </div>
        </div>
      </section>
    </>
  )
}
