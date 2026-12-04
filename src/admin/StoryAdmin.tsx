import { useCallback, useEffect, useState } from 'react'
import { Plus, Pencil, Trash2, Upload, ExternalLink, Eye, EyeOff } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { EVIDENCE, type StoryPageRow, type StorySection } from '@/pages/StoryPage'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'

type Toast = ReturnType<typeof useToast>
type Kind = StorySection['kind']

const KINDS: { kind: Kind; label: string; hint: string }[] = [
  { kind: 'tradition', label: 'Food traditions', hint: 'Sinhala, Tamil, Sri Lankan Muslim and Malay kitchens.' },
  { kind: 'influence', label: 'Cultural influences', hint: 'India, Arabia, the Malay world, Portugal, the Netherlands, Britain, China. Put the place name in “Kicker”.' },
  { kind: 'home_cooking', label: 'Muslim home cooking', hint: 'The dedicated Sri Lankan Muslim home cooking section. The heading goes in “Kicker”.' },
  { kind: 'dish', label: 'Dish photography', hint: 'Large photo cards for pittu, babath curry, string hoppers, kottu, lamprais, rice and curry, watalappam, coconut toffee.' },
  { kind: 'timeline', label: 'Timeline', hint: 'Put the date or era in “Period”.' },
]

async function uploadImage(file: File, prefix: string, toast: Toast): Promise<string | null> {
  if (file.size > 6 * 1024 * 1024) { toast.fail({ message: 'Image must be under 6 MB' }); return null }
  const path = `story/${prefix}-${Date.now()}.${file.name.split('.').pop()?.toLowerCase() ?? 'jpg'}`
  const { error } = await supabase.storage.from('menu-images').upload(path, file, { cacheControl: '31536000' })
  if (error) { toast.fail(error); return null }
  return supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl
}

export default function StoryAdmin() {
  const toast = useToast()
  const [page, setPage] = useState<StoryPageRow | null>(null)
  const [owner, setOwner] = useState<{ title: string; body: string } | null>(null)
  const [sections, setSections] = useState<StorySection[]>([])
  const [dishes, setDishes] = useState<{ slug: string; name: string }[]>([])
  const [tab, setTab] = useState<Kind>('tradition')
  const [edit, setEdit] = useState<StorySection | 'new' | null>(null)

  const load = useCallback(async () => {
    const [p, o, s, d] = await Promise.all([
      supabase.from('story_page').select('*').eq('id', 1).single(),
      supabase.from('site_pages').select('title, body').eq('slug', 'our-story').single(),
      supabase.from('story_sections').select('*').order('sort_order'),
      supabase.from('menu_items').select('slug, name').order('name'),
    ])
    setPage(p.data as StoryPageRow); setOwner(o.data); setSections((s.data ?? []) as StorySection[]); setDishes(d.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  async function savePage() {
    if (!page || !owner) return
    const [a, b] = await Promise.all([
      supabase.from('story_page').update({ ...page }).eq('id', 1),
      supabase.from('site_pages').update({ title: owner.title, body: owner.body, is_draft: owner.body.includes('[Owner') }).eq('slug', 'our-story'),
    ])
    if (a.error || b.error) return toast.fail(a.error ?? b.error)
    invalidate('page:our-story'); toast.ok('Story saved')
  }

  async function togglePublish(s: StorySection) {
    const { error } = await supabase.from('story_sections').update({ is_published: !s.is_published }).eq('id', s.id)
    if (error) return toast.fail(error)
    void load()
  }

  if (!page || !owner) return <p className="text-ink/60">Loading…</p>
  const list = sections.filter((s) => s.kind === tab)
  const meta = KINDS.find((k) => k.kind === tab)!

  return (
    <div className="max-w-5xl">
      <PageHeader title="Our Story">
        <a href="/our-story" target="_blank" rel="noopener noreferrer" className="btn-outline"><ExternalLink className="h-4 w-4" /> View page</a>
        <button onClick={savePage} className="btn-primary">Save story</button>
      </PageHeader>

      <section className="card mb-6 space-y-4 p-5">
        <h2 className="font-display text-xl font-semibold text-emerald-900">Page header</h2>
        <div>
          <p className="label">Hero photograph of Sri Lanka</p>
          <div className="flex flex-wrap items-center gap-4">
            {page.hero_image_url ? <img src={page.hero_image_url} alt="" className="h-28 w-48 rounded-xl object-cover" /> : <div className="pattern-bg h-28 w-48 rounded-xl" />}
            <div className="space-y-2">
              <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const url = await uploadImage(f, 'hero', toast); if (url) { setPage({ ...page, hero_image_url: url }); toast.ok('Uploaded. Remember to save.') } }} /></label>
              {page.hero_image_url && <button onClick={() => setPage({ ...page, hero_image_url: null })} className="block text-sm text-chilli">Remove</button>}
              <p className="text-xs text-ink/50">Wide landscape photo, at least 2000px wide. Only use photos you own or have a licence for.</p>
            </div>
          </div>
        </div>
        <Field label="Photo description (for screen readers and Google)"><input className="input" value={page.hero_image_alt ?? ''} onChange={(e) => setPage({ ...page, hero_image_alt: e.target.value })} /></Field>
        <Field label="Headline"><input className="input" value={page.headline} onChange={(e) => setPage({ ...page, headline: e.target.value })} /></Field>
        <Field label="Introduction"><textarea className="input" rows={2} value={page.subheadline ?? ''} onChange={(e) => setPage({ ...page, subheadline: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Final call-to-action heading"><input className="input" value={page.cta_heading} onChange={(e) => setPage({ ...page, cta_heading: e.target.value })} /></Field>
          <Field label="Button text"><input className="input" value={page.cta_button} onChange={(e) => setPage({ ...page, cta_button: e.target.value })} /></Field>
        </div>
        <Field label="Search engine description" hint="Shown in Google results. About 150 characters."><textarea className="input" rows={2} maxLength={300} value={page.seo_description ?? ''} onChange={(e) => setPage({ ...page, seo_description: e.target.value })} /></Field>
      </section>

      <section className="card mb-6 space-y-4 p-5">
        <h2 className="font-display text-xl font-semibold text-emerald-900">Your story</h2>
        <p className="rounded-lg bg-gold-300/25 p-3 text-sm">Write this in your own words. Only include things that are true: no invented family history, memories, awards or restaurant history.</p>
        <Field label="Section title"><input className="input" value={owner.title} onChange={(e) => setOwner({ ...owner, title: e.target.value })} /></Field>
        <Field label="Story" hint="Leave a blank line between paragraphs. **bold**, *italic*."><textarea className="input text-[15px] leading-relaxed" rows={14} value={owner.body} onChange={(e) => setOwner({ ...owner, body: e.target.value })} /></Field>
        <button onClick={savePage} className="btn-primary">Save story</button>
      </section>

      <section className="card p-5">
        <div className="mb-4 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <button key={k.kind} onClick={() => setTab(k.kind)} className={`rounded-full px-4 py-2 text-sm font-medium ${tab === k.kind ? 'bg-emerald-800 text-cream-50' : 'bg-cream-200/60 text-ink/70'}`}>
              {k.label} <span className="opacity-60">({sections.filter((s) => s.kind === k.kind).length})</span>
            </button>
          ))}
        </div>
        <p className="mb-4 text-sm text-ink/60">{meta.hint}</p>
        <div className="divide-y divide-emerald-900/5">
          {list.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 py-3">
              {s.image_url ? <img src={s.image_url} alt="" className="h-14 w-20 rounded-lg object-cover" /> : <div className="pattern-bg h-14 w-20 rounded-lg" title="No photo yet" />}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{s.kicker ? `${s.kicker}: ` : ''}{s.title} {!s.is_published && <span className="chip bg-ink/10">Hidden</span>}</p>
                <p className="text-xs text-ink/55">{s.period_label && `${s.period_label} · `}{s.evidence ? EVIDENCE[s.evidence].label : 'No label'} · {s.menu_item_slugs.length} menu links{!s.image_url && ' · no photo yet'}</p>
              </div>
              <button onClick={() => togglePublish(s)} className="btn-ghost py-2" aria-label={s.is_published ? 'Hide' : 'Show'}>{s.is_published ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}</button>
              <button onClick={() => setEdit(s)} className="btn-outline py-2"><Pencil className="h-4 w-4" /> Edit</button>
            </div>
          ))}
        </div>
        <button onClick={() => setEdit('new')} className="btn-ghost mt-3"><Plus className="h-4 w-4" /> Add {meta.label.toLowerCase()} section</button>
      </section>

      {edit && <SectionEditor section={edit === 'new' ? null : edit} kind={tab} count={list.length} dishes={dishes} toast={toast} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void load(); toast.ok('Saved') }} />}
      {toast.node}
    </div>
  )
}

function SectionEditor({ section, kind, count, dishes, toast, onClose, onSaved }: { section: StorySection | null; kind: Kind; count: number; dishes: { slug: string; name: string }[]; toast: Toast; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    kicker: section?.kicker ?? '', title: section?.title ?? '', body: section?.body ?? '', period_label: section?.period_label ?? '',
    evidence: section?.evidence ?? '', image_url: section?.image_url ?? '', image_alt: section?.image_alt ?? '',
    menu_item_slugs: section?.menu_item_slugs ?? [], sort_order: section?.sort_order ?? count + 1, is_published: section?.is_published ?? true,
  })
  const [filter, setFilter] = useState('')

  async function save() {
    if (!f.title.trim()) return toast.fail({ message: 'Please add a title' })
    const payload = { ...f, kind: section?.kind ?? kind, kicker: f.kicker || null, period_label: f.period_label || null, evidence: f.evidence || null, image_url: f.image_url || null, image_alt: f.image_alt || null }
    const { error } = section ? await supabase.from('story_sections').update(payload).eq('id', section.id) : await supabase.from('story_sections').insert(payload)
    if (error) return toast.fail(error)
    onSaved()
  }
  async function remove() {
    if (!section || !confirm(`Delete “${section.title}”?`)) return
    const { error } = await supabase.from('story_sections').delete().eq('id', section.id)
    if (error) return toast.fail(error)
    onSaved()
  }

  return (
    <Modal title={section ? 'Edit section' : 'New section'} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Kicker (small heading above)"><input className="input" value={f.kicker} onChange={(e) => setF({ ...f, kicker: e.target.value })} /></Field>
          <Field label="Title"><input className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          {(section?.kind ?? kind) === 'timeline' && <Field label="Period" hint="e.g. 1658–1796"><input className="input" value={f.period_label} onChange={(e) => setF({ ...f, period_label: e.target.value })} /></Field>}
          <Field label="Display order"><input type="number" className="input" value={f.sort_order} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
        </div>
        <Field label="Text" hint="Blank line between paragraphs. **bold**, *italic*."><textarea className="input text-[15px]" rows={8} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <Field label="How certain is this history?" hint="Be honest: most dishes don't have one definite foreign origin.">
          <select className="input" value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value as typeof f.evidence })}>
            <option value="">No label</option>
            {Object.entries(EVIDENCE).map(([k, v]) => <option key={k} value={k}>{v.label}: {v.help}</option>)}
          </select>
        </Field>
        <div>
          <p className="label">Photo</p>
          <div className="flex flex-wrap items-center gap-4">
            {f.image_url ? <img src={f.image_url} alt="" className="h-24 w-36 rounded-xl object-cover" /> : <div className="pattern-bg h-24 w-36 rounded-xl" />}
            <div className="space-y-2">
              <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const url = await uploadImage(file, section?.kind ?? kind, toast); if (url) setF((s) => ({ ...s, image_url: url })) }} /></label>
              {f.image_url && <button onClick={() => setF({ ...f, image_url: '' })} className="block text-sm text-chilli">Remove photo</button>}
            </div>
          </div>
          <div className="mt-3"><Field label="Photo description"><input className="input" value={f.image_alt} onChange={(e) => setF({ ...f, image_alt: e.target.value })} placeholder="e.g. Babath curry served with pittu" /></Field></div>
        </div>
        <div>
          <p className="label">Link to dishes on the menu ({f.menu_item_slugs.length} selected)</p>
          <input className="input mb-2" placeholder="Filter dishes" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="grid max-h-48 gap-1 overflow-y-auto rounded-xl border border-emerald-900/10 bg-white p-2 sm:grid-cols-2">
            {dishes.filter((d) => d.name.toLowerCase().includes(filter.toLowerCase())).map((d) => (
              <label key={d.slug} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-cream-100">
                <input type="checkbox" checked={f.menu_item_slugs.includes(d.slug)} onChange={(e) => setF({ ...f, menu_item_slugs: e.target.checked ? [...f.menu_item_slugs, d.slug] : f.menu_item_slugs.filter((x) => x !== d.slug) })} />{d.name}
              </label>
            ))}
          </div>
        </div>
        <Toggle checked={f.is_published} onChange={(v) => setF({ ...f, is_published: v })} label="Show on the website" />
        <div className="flex justify-between border-t border-emerald-900/10 pt-4">
          {section ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}
          <div className="flex gap-2"><button onClick={onClose} className="btn-ghost">Cancel</button><button onClick={save} className="btn-primary">Save section</button></div>
        </div>
      </div>
    </Modal>
  )
}
