import { Link } from 'react-router-dom'
import { usePage } from '@/lib/data'
import { Markdown } from '@/components/Markdown'
import { useSeo } from '@/components/Seo'

export function PageHero({ eyebrow, title, intro }: { eyebrow?: string; title: string; intro?: string }) {
  return (
    <section className="pattern-bg py-14 text-center text-cream-50 sm:py-20">
      <div className="container-x">
        {eyebrow && <p className="eyebrow !text-gold-400">{eyebrow}</p>}
        <h1 className="mt-3 text-4xl font-semibold sm:text-5xl">{title}</h1>
        {intro && <p className="mx-auto mt-4 max-w-2xl text-cream-200/85">{intro}</p>}
      </div>
    </section>
  )
}

export default function ContentPage({ slug, eyebrow, description, children }: { slug: string; eyebrow?: string; description?: string; children?: React.ReactNode }) {
  const { data, loading } = usePage(slug)
  useSeo(data?.title ?? '', description)
  return (
    <>
      <PageHero eyebrow={eyebrow} title={data?.title ?? (loading ? '' : 'Page not found')} />
      <div className="container-x max-w-3xl py-12">
        {loading && <p className="text-ink/60">Loading…</p>}
        {data && <Markdown source={data.body} className="text-[17px] text-ink/85" />}
        {!loading && !data && <p>This page isn't available. <Link to="/" className="text-emerald-800 underline">Go home</Link></p>}
        {children}
        {data && <p className="mt-10 text-xs text-ink/45">Last updated {new Date(data.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p>}
      </div>
    </>
  )
}
