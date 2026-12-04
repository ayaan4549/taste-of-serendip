import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, Compass, Landmark, Sparkles, Info } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { useMenu, usePage } from '@/lib/data'
import { Markdown } from '@/components/Markdown'
import { LogoMark } from '@/components/Logo'
import { useSeo } from '@/components/Seo'

export interface StorySection {
  id: string
  kind: 'tradition' | 'influence' | 'home_cooking' | 'dish' | 'timeline'
  sort_order: number
  kicker: string | null
  title: string
  body: string
  period_label: string | null
  evidence: 'documented' | 'influence' | 'debated' | 'modern' | null
  image_url: string | null
  image_alt: string | null
  menu_item_slugs: string[]
  is_published: boolean
}

export interface StoryPageRow {
  hero_image_url: string | null
  hero_image_alt: string | null
  headline: string
  subheadline: string | null
  cta_heading: string
  cta_button: string
  seo_description: string | null
}

export const EVIDENCE: Record<NonNullable<StorySection['evidence']>, { label: string; cls: string; help: string }> = {
  documented: { label: 'Documented history', cls: 'bg-emerald-100 text-emerald-800 ring-emerald-700/20', help: 'Supported by well-established historical records.' },
  influence: { label: 'Cultural influence', cls: 'bg-gold-300/40 text-gold-700 ring-gold-600/30', help: 'A shared or blended tradition. It shaped the food, but no single origin can be claimed.' },
  debated: { label: 'Origins debated', cls: 'bg-orange-50 text-orange-800 ring-orange-700/20', help: 'Historians and communities tell different stories about where this began.' },
  modern: { label: 'Modern adaptation', cls: 'bg-sky-50 text-sky-800 ring-sky-700/20', help: 'A more recent creation or reinvention, mostly from the 20th century onwards.' },
}

function useStory() {
  const [page, setPage] = useState<StoryPageRow | null>(null)
  const [sections, setSections] = useState<StorySection[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    Promise.all([
      supabase.from('story_page').select('*').eq('id', 1).single(),
      supabase.from('story_sections').select('*').eq('is_published', true).order('sort_order'),
    ]).then(([p, s]) => {
      setPage(p.data as StoryPageRow)
      setSections((s.data ?? []) as StorySection[])
      setLoading(false)
    })
  }, [])
  return { page, sections, loading }
}

/** Fades content up as it scrolls into view (respects reduced-motion). */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) { setShown(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setShown(true); io.disconnect() } }, { rootMargin: '0px 0px -10% 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} style={{ transitionDelay: `${delay}ms` }}
      className={`transition-all duration-700 ease-out ${shown ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0'} ${className}`}>
      {children}
    </div>
  )
}

export function EvidenceBadge({ evidence }: { evidence: StorySection['evidence'] }) {
  if (!evidence) return null
  const e = EVIDENCE[evidence]
  return <span className={`chip ring-1 ${e.cls}`} title={e.help}>{e.label}</span>
}

function Photo({ src, alt, label, className = '' }: { src: string | null; alt: string | null; label: string; className?: string }) {
  if (src) return <img src={src} alt={alt || label} loading="lazy" className={`h-full w-full object-cover ${className}`} />
  return (
    <div className={`pattern-bg flex h-full w-full items-center justify-center ${className}`} role="img" aria-label={`${label}: photograph coming soon`}>
      <div className="text-center">
        <LogoMark className="mx-auto h-14 w-14 opacity-90" />
        <p className="mt-3 px-6 font-display text-2xl italic text-gold-300">{label}</p>
      </div>
    </div>
  )
}

function DishLinks({ slugs, light = false, right = false }: { slugs: string[]; light?: boolean; right?: boolean }) {
  const { data } = useMenu()
  const items = slugs.map((s) => data?.items.find((i) => i.slug === s)).filter(Boolean)
  if (!items.length) return null
  return (
    <div className="mt-5">
      <p className={`mb-2 text-xs font-semibold uppercase tracking-[0.18em] ${light ? 'text-gold-300' : 'text-gold-600'}`}>On our menu</p>
      <div className={`flex flex-wrap gap-2 ${right ? 'md:justify-end' : ''}`}>
        {items.map((i) => (
          <Link key={i!.id} to={`/menu#${i!.slug}`}
            className={`group inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition ${light ? 'bg-cream-50/10 text-cream-50 ring-1 ring-cream-50/25 hover:bg-gold-500 hover:text-emerald-950' : 'bg-white text-emerald-900 ring-1 ring-emerald-900/15 hover:bg-emerald-800 hover:text-cream-50'}`}>
            {i!.name}<ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </div>
  )
}

function ChapterHeading({ id, eyebrow, title, intro, light = false }: { id: string; eyebrow: string; title: string; intro?: string; light?: boolean }) {
  return (
    <Reveal className="mx-auto max-w-3xl text-center">
      <p className={`eyebrow ${light ? '!text-gold-400' : ''}`}>{eyebrow}</p>
      <h2 id={id} className={`mt-3 font-display text-4xl font-semibold leading-tight sm:text-5xl ${light ? 'text-cream-50' : 'text-emerald-900'}`}>{title}</h2>
      <div className="mx-auto mt-5 flex items-center justify-center gap-3" aria-hidden="true">
        <span className="h-px w-12 bg-gold-500/60" /><span className="h-2 w-2 rotate-45 bg-gold-500" /><span className="h-px w-12 bg-gold-500/60" />
      </div>
      {intro && <p className={`mt-5 text-lg leading-relaxed ${light ? 'text-cream-200/85' : 'text-ink/70'}`}>{intro}</p>}
    </Reveal>
  )
}

export default function StoryPage({ mode = 'story' }: { mode?: 'story' | 'heritage' }) {
  const { page, sections, loading } = useStory()
  const { data: ownerStory } = usePage('our-story')
  const isStory = mode === 'story'
  useSeo(isStory ? 'Our Story' : 'Sri Lankan Food Heritage',
    isStory ? page?.seo_description ?? undefined : 'Sri Lankan food heritage: Sinhala, Tamil, Sri Lankan Muslim and Malay traditions, and the Indian, Arab, Malay, Portuguese, Dutch, British and Chinese influences on the cuisine.')

  const by = (k: StorySection['kind']) => sections.filter((s) => s.kind === k)
  const traditions = by('tradition'), influences = by('influence'), home = by('home_cooking'), dishes = by('dish'), timeline = by('timeline')

  const chapters = [
    isStory && { id: 'story', label: 'Our Story', Icon: BookOpen },
    traditions.length && { id: 'traditions', label: 'Four Traditions', Icon: Landmark },
    influences.length && { id: 'influences', label: 'Influences', Icon: Compass },
    home.length && { id: 'home-cooking', label: 'Muslim Home Cooking', Icon: Sparkles },
    dishes.length && { id: 'dishes', label: 'The Dishes', Icon: BookOpen },
    timeline.length && { id: 'timeline', label: 'Timeline', Icon: Landmark },
  ].filter(Boolean) as { id: string; label: string; Icon: typeof BookOpen }[]

  return (
    <article className="bg-cream-100">
      {/* 1. Hero */}
      <header className="pattern-bg relative flex min-h-[78vh] items-end overflow-hidden text-cream-50 sm:min-h-[86vh]">
        {page?.hero_image_url && <img src={page.hero_image_url} alt={page.hero_image_alt || 'Sri Lanka'} className="absolute inset-0 h-full w-full object-cover" />}
        <div className="absolute inset-0 bg-gradient-to-t from-emerald-950 via-emerald-950/55 to-emerald-950/10" />
        <div className="container-x relative pb-14 pt-32 sm:pb-20">
          <p className="eyebrow !text-gold-400 animate-fade-up">{isStory ? 'Our Story' : 'Sri Lankan Food Heritage'}</p>
          <h1 className="mt-4 max-w-4xl font-display text-5xl font-semibold leading-[1.02] sm:text-7xl lg:text-8xl animate-fade-up">
            {isStory ? (page?.headline ?? 'A Taste of Sri Lanka. A Journey Through Its Cultures.') : 'One island. Many kitchens.'}
          </h1>
          {(isStory ? page?.subheadline : true) && (
            <p className="mt-6 max-w-2xl text-lg text-cream-200/90 sm:text-xl animate-fade-up">
              {isStory ? page?.subheadline : 'How Sinhala, Tamil, Sri Lankan Muslim and Malay cooking, and centuries of travellers and traders, came together on the Sri Lankan table.'}
            </p>
          )}
          {chapters.length > 0 && (
            <nav aria-label="Chapters" className="mt-10 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
              {chapters.map(({ id, label }) => (
                <a key={id} href={`#${id}`} className="whitespace-nowrap rounded-full border border-cream-50/30 px-4 py-2 text-sm text-cream-50 backdrop-blur transition hover:bg-gold-500 hover:text-emerald-950">{label}</a>
              ))}
            </nav>
          )}
        </div>
      </header>
      <div className="border-pattern bg-emerald-950 opacity-80" aria-hidden="true" />

      {loading && <p className="py-24 text-center text-ink/60">Loading the story…</p>}

      {/* 2. Owner's story */}
      {isStory && ownerStory && (
        <section aria-labelledby="story" className="container-x py-20 sm:py-28">
          <Reveal className="mx-auto max-w-2xl">
            <p className="eyebrow">In our own words</p>
            <h2 id="story" className="mt-3 font-display text-4xl font-semibold text-emerald-900 sm:text-5xl">{ownerStory.title}</h2>
            <Markdown source={ownerStory.body} className="mt-8 text-[19px] leading-[1.8] text-ink/85 [&>p:first-child]:first-letter:float-left [&>p:first-child]:first-letter:mr-3 [&>p:first-child]:first-letter:font-display [&>p:first-child]:first-letter:text-7xl [&>p:first-child]:first-letter:leading-[0.8] [&>p:first-child]:first-letter:text-gold-600" />
          </Reveal>
        </section>
      )}

      {/* 3. Four traditions */}
      {traditions.length > 0 && (
        <section aria-labelledby="traditions" className="bg-cream-200/40 py-20 sm:py-28">
          <div className="container-x">
            <ChapterHeading id="traditions" eyebrow="Chapter one" title="Four kitchens, one island" intro="Sri Lanka's food is not one cuisine but many: each community has its own dishes, techniques and celebrations, and they have influenced each other for centuries." />
            <div className="mt-16 space-y-20 sm:space-y-28">
              {traditions.map((t, i) => (
                <div key={t.id} className={`grid items-center gap-8 lg:grid-cols-2 lg:gap-16 ${i % 2 ? 'lg:[&>*:first-child]:order-2' : ''}`}>
                  <Reveal className="aspect-[4/3] overflow-hidden rounded-3xl shadow-card sm:aspect-[5/4]">
                    <Photo src={t.image_url} alt={t.image_alt} label={t.kicker ?? t.title} className="transition duration-700 hover:scale-[1.03]" />
                  </Reveal>
                  <Reveal delay={120}>
                    <p className="font-display text-6xl italic text-gold-500/50">0{i + 1}</p>
                    <p className="eyebrow mt-1">{t.kicker}</p>
                    <h3 className="mt-2 font-display text-3xl font-semibold leading-tight text-emerald-900 sm:text-4xl">{t.title}</h3>
                    <div className="mt-3"><EvidenceBadge evidence={t.evidence} /></div>
                    <Markdown source={t.body} className="mt-5 text-[17px] leading-relaxed text-ink/80" />
                    <DishLinks slugs={t.menu_item_slugs} />
                  </Reveal>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 4. Influences */}
      {influences.length > 0 && (
        <section aria-labelledby="influences" className="container-x py-20 sm:py-28">
          <ChapterHeading id="influences" eyebrow="Chapter two" title="Flavours carried by the monsoon winds" intro="Traders, settlers and empires all left traces in Sri Lankan cooking. Some origins are well documented; many are shared, blended or still debated, and we say which is which." />
          <div className="mt-14 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
            {influences.map((f, i) => (
              <Reveal key={f.id} delay={(i % 3) * 90} className="h-full">
                <div className="card flex h-full flex-col overflow-hidden">
                  {f.image_url && <div className="aspect-[16/9] overflow-hidden"><Photo src={f.image_url} alt={f.image_alt} label={f.kicker ?? f.title} /></div>}
                  <div className="flex flex-1 flex-col p-6">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="font-display text-3xl font-semibold text-emerald-900">{f.kicker}</p>
                      <span className="font-display text-2xl italic text-gold-500/60">{String(i + 1).padStart(2, '0')}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold uppercase tracking-wide text-gold-700">{f.title}</h3>
                    <div className="mt-3"><EvidenceBadge evidence={f.evidence} /></div>
                    <Markdown source={f.body} className="mt-4 text-[15px] leading-relaxed text-ink/75 [&_p]:mb-3" />
                    <div className="mt-auto"><DishLinks slugs={f.menu_item_slugs} /></div>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 5. Sri Lankan Muslim home cooking */}
      {home.map((h) => (
        <section key={h.id} aria-labelledby="home-cooking" className="pattern-bg relative overflow-hidden py-20 text-cream-50 sm:py-28">
          <div className="container-x grid items-center gap-10 lg:grid-cols-[1fr_1.1fr] lg:gap-16">
            <Reveal className="aspect-[4/5] overflow-hidden rounded-[2rem] ring-1 ring-gold-400/40 sm:aspect-[4/3] lg:aspect-[4/5]">
              <Photo src={h.image_url} alt={h.image_alt} label={h.title} />
            </Reveal>
            <Reveal delay={120}>
              <p className="eyebrow !text-gold-400">Chapter three</p>
              <h2 id="home-cooking" className="mt-3 font-display text-4xl font-semibold leading-tight sm:text-5xl">{h.kicker}</h2>
              <p className="mt-3 font-display text-2xl italic text-gold-300">{h.title}</p>
              <Markdown source={h.body} className="mt-6 text-[17px] leading-relaxed text-cream-100/90 [&_strong]:!text-gold-300" />
              <DishLinks slugs={h.menu_item_slugs} light />
            </Reveal>
          </div>
        </section>
      ))}

      {/* 6. Dishes */}
      {dishes.length > 0 && (
        <section aria-labelledby="dishes" className="container-x py-20 sm:py-28">
          <ChapterHeading id="dishes" eyebrow="Chapter four" title="The dishes behind the story" />
          <div className="mt-14 grid gap-6 sm:grid-cols-2">
            {dishes.map((d, i) => (
              <Reveal key={d.id} delay={(i % 2) * 100} className={i === 0 || i === 5 ? 'sm:col-span-2' : ''}>
                <figure className="group overflow-hidden rounded-3xl bg-cream-50 shadow-card">
                  <div className={`overflow-hidden ${i === 0 || i === 5 ? 'aspect-[16/9] sm:aspect-[21/9]' : 'aspect-[4/3]'}`}>
                    <Photo src={d.image_url} alt={d.image_alt} label={d.title} className="transition duration-700 group-hover:scale-[1.04]" />
                  </div>
                  <figcaption className="p-6 sm:p-7">
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="eyebrow">{d.kicker}</p>
                      <EvidenceBadge evidence={d.evidence} />
                    </div>
                    <h3 className="mt-2 font-display text-3xl font-semibold text-emerald-900">{d.title}</h3>
                    <Markdown source={d.body} className="mt-3 text-[16px] leading-relaxed text-ink/75 [&_p]:mb-0" />
                    <DishLinks slugs={d.menu_item_slugs} />
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* 7. Timeline */}
      {timeline.length > 0 && (
        <section aria-labelledby="timeline" className="bg-cream-200/40 py-20 sm:py-28">
          <div className="container-x">
            <ChapterHeading id="timeline" eyebrow="Chapter five" title="A food heritage timeline" intro="How different influences became part of Sri Lankan cooking, roughly in the order they arrived." />
            <ol className="relative mx-auto mt-16 max-w-5xl">
              <span className="absolute bottom-0 left-4 top-0 w-px bg-gradient-to-b from-gold-500/0 via-gold-500 to-gold-500/0 md:left-1/2" aria-hidden="true" />
              {timeline.map((t, i) => (
                <li key={t.id} className={`relative mb-12 pl-12 md:w-1/2 md:pl-0 ${i % 2 ? 'md:ml-auto md:pl-12' : 'md:pr-12 md:text-right'}`}>
                  <span className={`absolute left-4 top-2 flex h-4 w-4 -translate-x-1/2 items-center justify-center rounded-full bg-emerald-800 ring-4 ring-gold-400/60 ${i % 2 ? 'md:left-0' : 'md:left-auto md:right-0 md:translate-x-1/2'}`} aria-hidden="true" />
                  <Reveal delay={60}>
                    <p className="font-display text-xl italic text-gold-600">{t.period_label}</p>
                    <h3 className="mt-1 font-display text-2xl font-semibold text-emerald-900">{t.title}</h3>
                    <div className={`mt-2 flex ${i % 2 ? '' : 'md:justify-end'}`}><EvidenceBadge evidence={t.evidence} /></div>
                    <Markdown source={t.body} className="mt-3 text-[15px] leading-relaxed text-ink/75 [&_p]:mb-0" />
                    {t.image_url && <div className="mt-4 aspect-[16/9] overflow-hidden rounded-2xl"><Photo src={t.image_url} alt={t.image_alt} label={t.title} /></div>}
                    <DishLinks slugs={t.menu_item_slugs} right={!(i % 2)} />
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {/* How we tell the story */}
      {sections.length > 0 && (
        <section className="container-x py-16">
          <Reveal className="mx-auto max-w-4xl rounded-3xl border border-gold-500/30 bg-cream-50 p-6 sm:p-8">
            <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-emerald-900"><Info className="h-5 w-5 text-gold-600" /> How we tell this story</h2>
            <p className="mt-2 text-ink/70">Food history is rarely simple. Few dishes have one definite foreign origin, so we label each part of the story:</p>
            <dl className="mt-5 grid gap-4 sm:grid-cols-2">
              {Object.entries(EVIDENCE).map(([k, v]) => (
                <div key={k}><dt><span className={`chip ring-1 ${v.cls}`}>{v.label}</span></dt><dd className="mt-1.5 text-sm text-ink/65">{v.help}</dd></div>
              ))}
            </dl>
          </Reveal>
        </section>
      )}

      {/* 8. Call to action */}
      <section className="pattern-bg relative overflow-hidden py-20 text-center text-cream-50 sm:py-28">
        <div className="border-pattern absolute inset-x-0 top-0 opacity-50" aria-hidden="true" />
        <Reveal className="container-x">
          <LogoMark className="mx-auto h-16 w-16" />
          <h2 className="mx-auto mt-6 max-w-3xl font-display text-4xl font-semibold leading-tight sm:text-6xl">
            {page?.cta_heading ?? 'Discover the Flavours of Serendip'}
          </h2>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/menu" className="btn-gold px-8 py-4 text-base">{page?.cta_button ?? 'Explore Our Menu'} <ArrowRight className="h-5 w-5" /></Link>
            <Link to="/order" className="btn border border-cream-50/40 px-8 py-4 text-base text-cream-50 hover:bg-cream-50/10">Order Online</Link>
          </div>
          {!isStory && <p className="mt-8 text-sm text-cream-200/75"><Link to="/our-story" className="underline">Read our story</Link></p>}
        </Reveal>
      </section>
    </article>
  )
}
