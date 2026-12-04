import { useCallback, useEffect, useState } from 'react'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { gbp, londonToday } from '@/lib/format'
import type { Settings } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'

// ---------------- Reports ----------------
interface Row { period: string; orders: number; revenue_pence: number; collection_orders: number; delivery_orders: number }
interface Best { item_name: string; quantity: number; revenue_pence: number }

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10) }

export function ReportsAdmin() {
  const [bucket, setBucket] = useState<'day' | 'week' | 'month'>('day')
  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(londonToday())
  const [rows, setRows] = useState<Row[]>([])
  const [best, setBest] = useState<Best[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [r, b] = await Promise.all([
      supabase.rpc('admin_sales_report', { _from: from, _to: to, _bucket: bucket }),
      supabase.rpc('admin_best_sellers', { _from: from, _to: to, _limit: 10 }),
    ])
    if (r.error || b.error) { setError((r.error ?? b.error)!.message); return }
    setError(null); setRows((r.data ?? []) as Row[]); setBest((b.data ?? []) as Best[])
  }, [from, to, bucket])
  useEffect(() => { void load() }, [load])

  const total = rows.reduce((a, r) => a + Number(r.revenue_pence), 0)
  const count = rows.reduce((a, r) => a + Number(r.orders), 0)
  const coll = rows.reduce((a, r) => a + Number(r.collection_orders), 0)
  const del = rows.reduce((a, r) => a + Number(r.delivery_orders), 0)
  const max = Math.max(1, ...rows.map((r) => Number(r.revenue_pence)))

  function exportCsv() {
    const csv = ['Period,Orders,Revenue (GBP),Collection,Delivery', ...rows.map((r) => `${r.period},${r.orders},${(Number(r.revenue_pence) / 100).toFixed(2)},${r.collection_orders},${r.delivery_orders}`)].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `sales-${from}-to-${to}.csv`; a.click()
  }

  return (
    <div>
      <PageHeader title="Reports"><button onClick={exportCsv} className="btn-outline"><Download className="h-4 w-4" /> Export CSV</button></PageHeader>
      <div className="card mb-6 flex flex-wrap items-end gap-3 p-4">
        <Field label="Group by"><select className="input" value={bucket} onChange={(e) => setBucket(e.target.value as typeof bucket)}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></Field>
        <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Sales', gbp(total)], ['Orders', count], ['Average order', count ? gbp(Math.round(total / count)) : '–'], ['Collection / Delivery', `${coll} / ${del}`]].map(([l, v]) => (
          <div key={l as string} className="card p-4"><p className="text-xs text-ink/60">{l}</p><p className="mt-1 font-display text-3xl font-semibold text-emerald-900">{v}</p></div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="card p-5">
          <h2 className="mb-4 font-display text-xl font-semibold text-emerald-900">Sales by {bucket}</h2>
          {rows.length === 0 ? <p className="text-sm text-ink/50">No paid orders in this period.</p> : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.period} className="grid grid-cols-[90px_1fr_80px] items-center gap-3 text-sm">
                  <span className="text-ink/60">{new Date(r.period).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                  <span className="h-5 rounded bg-emerald-700" style={{ width: `${(Number(r.revenue_pence) / max) * 100}%`, minWidth: 4 }} title={`${r.orders} orders`} />
                  <span className="text-right font-medium">{gbp(Number(r.revenue_pence))}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-5">
          <h2 className="mb-4 font-display text-xl font-semibold text-emerald-900">Best-selling dishes</h2>
          <ol className="space-y-2 text-sm">
            {best.map((b, i) => <li key={b.item_name} className="flex justify-between gap-2"><span>{i + 1}. {b.item_name}</span><span className="text-ink/60">{b.quantity} sold · {gbp(Number(b.revenue_pence))}</span></li>)}
            {!best.length && <li className="text-ink/50">No sales yet.</li>}
          </ol>
        </div>
      </div>
      <p className="mt-4 text-xs text-ink/50">Reports include paid and pay-on-collection orders, excluding cancelled and refunded orders.</p>
    </div>
  )
}

// ---------------- Settings ----------------
export function SettingsAdmin() {
  const toast = useToast()
  const [s, setS] = useState<Settings | null>(null)
  const [halalConfirm, setHalalConfirm] = useState(false)
  useEffect(() => { supabase.from('restaurant_settings').select('*').eq('id', 1).single().then(({ data }) => setS(data as Settings)) }, [])
  if (!s) return <p className="text-ink/60">Loading…</p>
  const set = (p: Partial<Settings>) => setS({ ...s, ...p })

  async function save() {
    if (s!.halal_statement_enabled && !s!.halal_statement_text?.trim()) return toast.fail({ message: 'Add the halal statement text, or switch it off.' })
    const { business_name, contact_phone, contact_email, address, whatsapp_number, instagram_url, facebook_url, tiktok_url, hero_image_url, online_payments_enabled, pay_on_collection_enabled, halal_statement_enabled, halal_statement_text, allergen_notice } = s!
    const { error } = await supabase.from('restaurant_settings').update({ business_name, contact_phone: contact_phone || null, contact_email: contact_email || null, address: address || null, whatsapp_number: whatsapp_number || null, instagram_url: instagram_url || null, facebook_url: facebook_url || null, tiktok_url: tiktok_url || null, hero_image_url: hero_image_url || null, online_payments_enabled, pay_on_collection_enabled, halal_statement_enabled, halal_statement_text: halal_statement_text || null, allergen_notice }).eq('id', 1)
    if (error) return toast.fail(error)
    invalidate('settings'); toast.ok('Settings saved')
  }

  async function uploadHero(file: File) {
    const path = `site/hero-${Date.now()}.${file.name.split('.').pop()}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file)
    if (error) return toast.fail(error)
    set({ hero_image_url: supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl })
    toast.ok('Uploaded. Remember to save.')
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings"><button onClick={save} className="btn-primary">Save settings</button></PageHeader>
      <div className="space-y-6">
        <section className="card space-y-4 p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Business details</h2>
          <p className="text-xs text-ink/55">Only enter real, accurate details. These appear on the website and in search results.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name"><input className="input" value={s.business_name} onChange={(e) => set({ business_name: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" value={s.contact_phone ?? ''} onChange={(e) => set({ contact_phone: e.target.value })} /></Field>
            <Field label="Email"><input className="input" type="email" value={s.contact_email ?? ''} onChange={(e) => set({ contact_email: e.target.value })} /></Field>
            <Field label="WhatsApp number" hint="Include country code, e.g. +44 7700 900000"><input className="input" value={s.whatsapp_number ?? ''} onChange={(e) => set({ whatsapp_number: e.target.value })} /></Field>
          </div>
          <Field label="Collection address" hint="Leave blank until confirmed."><textarea className="input" rows={2} value={s.address ?? ''} onChange={(e) => set({ address: e.target.value })} /></Field>
        </section>
        <section className="card space-y-4 p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Social media</h2>
          <Field label="Instagram URL"><input className="input" value={s.instagram_url ?? ''} onChange={(e) => set({ instagram_url: e.target.value })} placeholder="https://instagram.com/…" /></Field>
          <Field label="Facebook URL"><input className="input" value={s.facebook_url ?? ''} onChange={(e) => set({ facebook_url: e.target.value })} placeholder="https://facebook.com/…" /></Field>
          <Field label="TikTok URL"><input className="input" value={s.tiktok_url ?? ''} onChange={(e) => set({ tiktok_url: e.target.value })} placeholder="https://tiktok.com/@…" /></Field>
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Homepage photo</h2>
          <div className="flex items-center gap-4">
            {s.hero_image_url ? <img src={s.hero_image_url} alt="" className="h-24 w-40 rounded-xl object-cover" /> : <div className="pattern-bg h-24 w-40 rounded-xl" />}
            <div className="space-y-2">
              <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Upload<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && uploadHero(e.target.files[0])} /></label>
              {s.hero_image_url && <button onClick={() => set({ hero_image_url: null })} className="block text-sm text-chilli">Remove</button>}
            </div>
          </div>
        </section>
        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Payments</h2>
          <Toggle checked={s.online_payments_enabled} onChange={(v) => set({ online_payments_enabled: v })} label="Accept card payments online (Stripe)" hint="Requires Stripe keys to be set up on the server." />
          <Toggle checked={s.pay_on_collection_enabled} onChange={(v) => set({ pay_on_collection_enabled: v })} label="Allow pay on collection" hint="Collection orders only. You take payment in person." />
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Allergen notice</h2>
          <textarea className="input" rows={3} value={s.allergen_notice ?? ''} onChange={(e) => set({ allergen_notice: e.target.value })} />
        </section>
        <section className="card space-y-3 p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Halal statement</h2>
          <p className="rounded-lg bg-gold-300/25 p-3 text-sm">Only switch this on after you have checked <strong>every ingredient, supplier and preparation process</strong> (and any certification you rely on). Making a halal claim that isn't accurate can break trading standards law.</p>
          <Field label="Statement text"><textarea className="input" rows={3} value={s.halal_statement_text ?? ''} onChange={(e) => set({ halal_statement_text: e.target.value })} placeholder="Describe exactly what is halal and how it is verified, e.g. all meat is supplied by …" /></Field>
          {!s.halal_statement_enabled && (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={halalConfirm} onChange={(e) => setHalalConfirm(e.target.checked)} className="mt-0.5" /> I confirm the ingredients, suppliers and preparation have been verified.</label>
          )}
          <Toggle checked={s.halal_statement_enabled} onChange={(v) => { if (v && !halalConfirm) return toast.fail({ message: 'Please tick the confirmation first.' }); set({ halal_statement_enabled: v }) }} label="Show halal statement on the website" />
        </section>
        <button onClick={save} className="btn-primary">Save settings</button>
      </div>
      {toast.node}
    </div>
  )
}

// ---------------- Pages & reviews ----------------
interface Page { slug: string; title: string; body: string; is_draft: boolean; updated_at: string }
interface Review { id: string; customer_name: string; rating: number; body: string; source: string | null; is_published: boolean }

export function ContentAdmin() {
  const toast = useToast()
  const [pages, setPages] = useState<Page[]>([])
  const [reviews, setReviews] = useState<Review[]>([])
  const [subs, setSubs] = useState<{ email: string; consented_at: string; unsubscribed_at: string | null }[]>([])
  const [editPage, setEditPage] = useState<Page | null>(null)
  const [editReview, setEditReview] = useState<Review | 'new' | null>(null)

  const load = useCallback(async () => {
    const [p, r, n] = await Promise.all([
      supabase.from('site_pages').select('*').order('slug'),
      supabase.from('reviews').select('*').order('created_at', { ascending: false }),
      supabase.from('newsletter_subscribers').select('email, consented_at, unsubscribed_at').order('consented_at', { ascending: false }),
    ])
    setPages((p.data ?? []) as Page[]); setReviews((r.data ?? []) as Review[]); setSubs(n.data ?? [])
  }, [])
  useEffect(() => { void load() }, [load])

  function exportSubs() {
    const csv = ['Email,Consented', ...subs.filter((s) => !s.unsubscribed_at).map((s) => `${s.email},${s.consented_at}`)].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'newsletter-subscribers.csv'; a.click()
  }

  return (
    <div>
      <PageHeader title="Pages & Reviews" />
      <h2 className="mb-1 font-display text-2xl font-semibold text-emerald-900">Website pages</h2>
      <p className="mb-3 text-sm text-ink/60">Our Story and the food heritage content are edited under <a href="/admin/story" className="underline">Our Story</a>.</p>
      <div className="card mb-8 divide-y divide-emerald-900/5">
        {pages.filter((p) => p.slug !== 'our-story' && p.slug !== 'heritage').map((p) => (
          <div key={p.slug} className="flex items-center justify-between gap-3 p-3">
            <div><p className="font-medium">{p.title}</p><p className="text-xs text-ink/50">Updated {new Date(p.updated_at).toLocaleDateString('en-GB')}{p.body.includes('DRAFT') || p.body.includes('[Owner') ? <span className="ml-2 text-amber-700">Needs your review</span> : null}</p></div>
            <button onClick={() => setEditPage(p)} className="btn-outline py-2">Edit</button>
          </div>
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold text-emerald-900">Customer reviews</h2><button onClick={() => setEditReview('new')} className="btn-primary"><Plus className="h-4 w-4" /> Add review</button></div>
      <p className="mb-3 text-sm text-ink/60">Only add genuine reviews from real customers (with their permission). Published reviews appear on the homepage.</p>
      <div className="card mb-8 divide-y divide-emerald-900/5">
        {reviews.map((r) => (
          <div key={r.id} className="flex items-start justify-between gap-3 p-3">
            <div className="text-sm"><p className="font-medium">{r.customer_name} · {'★'.repeat(r.rating)} {!r.is_published && <span className="chip bg-ink/10">Hidden</span>}</p><p className="text-ink/70">{r.body}</p></div>
            <button onClick={() => setEditReview(r)} className="btn-outline py-2">Edit</button>
          </div>
        ))}
        {!reviews.length && <p className="p-3 text-sm text-ink/50">No reviews yet. The reviews section stays hidden until you publish one.</p>}
      </div>

      <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold text-emerald-900">Newsletter subscribers ({subs.filter((s) => !s.unsubscribed_at).length})</h2><button onClick={exportSubs} className="btn-outline"><Download className="h-4 w-4" /> Export</button></div>

      {editPage && (
        <Modal title={`Edit: ${editPage.title}`} onClose={() => setEditPage(null)} wide>
          <PageEditor page={editPage} onSaved={() => { setEditPage(null); invalidate(`page:${editPage.slug}`); void load(); toast.ok('Page saved') }} toast={toast} />
        </Modal>
      )}
      {editReview && (
        <Modal title={editReview === 'new' ? 'Add review' : 'Edit review'} onClose={() => setEditReview(null)}>
          <ReviewEditor review={editReview === 'new' ? null : editReview} onSaved={() => { setEditReview(null); invalidate('reviews'); void load(); toast.ok('Saved') }} toast={toast} />
        </Modal>
      )}
      {toast.node}
    </div>
  )
}

function PageEditor({ page, onSaved, toast }: { page: Page; onSaved: () => void; toast: ReturnType<typeof useToast> }) {
  const [title, setTitle] = useState(page.title)
  const [body, setBody] = useState(page.body)
  async function save() {
    const { error } = await supabase.from('site_pages').update({ title, body, is_draft: body.includes('DRAFT') }).eq('slug', page.slug)
    if (error) return toast.fail(error)
    onSaved()
  }
  return (
    <div className="space-y-4">
      <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Content" hint="Leave a blank line between paragraphs. **bold**, *italic*, lines starting with '- ' make a list, '1. ' a numbered list, '## ' a heading."><textarea className="input font-mono text-sm" rows={16} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <div className="flex justify-end"><button onClick={save} className="btn-primary">Save page</button></div>
    </div>
  )
}

function ReviewEditor({ review, onSaved, toast }: { review: Review | null; onSaved: () => void; toast: ReturnType<typeof useToast> }) {
  const [f, setF] = useState({ customer_name: review?.customer_name ?? '', rating: review?.rating ?? 5, body: review?.body ?? '', source: review?.source ?? '', is_published: review?.is_published ?? true })
  async function save() {
    const payload = { ...f, source: f.source || null }
    const { error } = review ? await supabase.from('reviews').update(payload).eq('id', review.id) : await supabase.from('reviews').insert(payload)
    if (error) return toast.fail(error)
    onSaved()
  }
  async function remove() {
    if (!review || !confirm('Delete this review?')) return
    await supabase.from('reviews').delete().eq('id', review.id)
    onSaved()
  }
  return (
    <div className="space-y-4">
      <Field label="Customer name (as they agreed to be shown)"><input className="input" value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} /></Field>
      <Field label="Rating"><select className="input" value={f.rating} onChange={(e) => setF({ ...f, rating: Number(e.target.value) })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} stars</option>)}</select></Field>
      <Field label="Review"><textarea className="input" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
      <Field label="Source (optional)"><input className="input" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="e.g. Google, Instagram" /></Field>
      <Toggle checked={f.is_published} onChange={(v) => setF({ ...f, is_published: v })} label="Published" />
      <div className="flex justify-between">{review ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}<button onClick={save} disabled={!f.customer_name || !f.body} className="btn-primary">Save</button></div>
    </div>
  )
}
