import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { invalidate } from '@/lib/data'
import { gbp, londonToday } from '@/lib/format'
import type { Settings } from '@/lib/types'
import { Field, Modal, PageHeader, Toggle, useToast } from './shared'
interface Summary {
  requests: number; pending: number; accepted: number; declined: number; awaiting_deposit: number
  confirmed_orders: number; confirmed_value_pence: number; average_order_pence: number; collection_orders: number; delivery_orders: number
  menu_orders: number; weekend_orders: number; special_orders: number
  deposits_received_pence: number; balances_received_pence: number; stripe_received_pence: number; manual_received_pence: number
  refunds_pence: number; outstanding_balance_pence: number; cancelled: number; demand: { item_name: string; quantity: number }[]
}

// ---------------- Reports ----------------
interface Row { period: string; orders: number; revenue_pence: number; collection_orders: number; delivery_orders: number }
interface Best { item_name: string; quantity: number; revenue_pence: number }

const isoDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDay(d) }
const weekStart = () => { const d = new Date(); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); return isoDay(d) }
const monthStart = () => `${londonToday().slice(0, 8)}01`

export function ReportsAdmin() {
  const [bucket, setBucket] = useState<'day' | 'week' | 'month'>('day')
  const [from, setFrom] = useState(daysAgo(29))
  const [to, setTo] = useState(londonToday())
  const [rows, setRows] = useState<Row[]>([])
  const [best, setBest] = useState<Best[]>([])
  const [sum, setSum] = useState<Summary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [r, b, s] = await Promise.all([
      supabase.rpc('admin_sales_report_v2', { _from: from, _to: to, _bucket: bucket }),
      supabase.rpc('admin_best_sellers_v2', { _from: from, _to: to, _limit: 10 }),
      supabase.rpc('admin_report_v2', { _from: from, _to: to }),
    ])
    const err = r.error ?? b.error ?? s.error
    if (err) { setError(err.message); return }
    setError(null); setRows((r.data ?? []) as Row[]); setBest((b.data ?? []) as Best[]); setSum(s.data as Summary)
  }, [from, to, bucket])
  useEffect(() => { void load() }, [load])

  const total = rows.reduce((a, r) => a + Number(r.revenue_pence), 0)
  const count = rows.reduce((a, r) => a + Number(r.orders), 0)
  const max = Math.max(1, ...rows.map((r) => Number(r.revenue_pence)))

  function exportCsv() {
    const csv = ['Period,Orders,Sales (GBP),Collection,Delivery', ...rows.map((r) => `${r.period},${r.orders},${(Number(r.revenue_pence) / 100).toFixed(2)},${r.collection_orders},${r.delivery_orders}`)].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `sales-${from}-to-${to}.csv`; a.click()
  }

  const quick: [string, () => void][] = [
    ['Today', () => { setFrom(londonToday()); setTo(londonToday()); setBucket('day') }],
    ['This week', () => { setFrom(weekStart()); setTo(londonToday()); setBucket('day') }],
    ['This month', () => { setFrom(monthStart()); setTo(londonToday()); setBucket('day') }],
    ['Last 30 days', () => { setFrom(daysAgo(29)); setTo(londonToday()); setBucket('day') }],
    ['Last 12 months', () => { setFrom(daysAgo(364)); setTo(londonToday()); setBucket('month') }],
  ]

  const n = (v: unknown) => Number(v ?? 0)
  const cards: [string, string, string?][] = sum ? [
    ['Confirmed orders', String(sum.confirmed_orders), `${gbp(n(sum.confirmed_value_pence))} order value · placed in this period`],
    ['Average order value', sum.confirmed_orders ? gbp(n(sum.average_order_pence)) : '–'],
    ['Requests received', String(sum.requests), `${sum.accepted} accepted · ${sum.declined} declined · ${sum.pending} still pending`],
    ['Awaiting deposit', String(sum.awaiting_deposit), 'Accepted but not yet confirmed'],
    ['Deposits received', gbp(n(sum.deposits_received_pence))],
    ['Balances received', gbp(n(sum.balances_received_pence))],
    ['Card (confirmed by Stripe)', gbp(n(sum.stripe_received_pence))],
    ['Cash / bank (manually verified)', gbp(n(sum.manual_received_pence)), 'Recorded by an administrator'],
    ['Refunds', gbp(n(sum.refunds_pence)), `${sum.cancelled} cancelled orders`],
    ['Balances outstanding now', gbp(n(sum.outstanding_balance_pence)), 'All confirmed orders, any date'],
    ['Collection / Delivery', `${sum.collection_orders} / ${sum.delivery_orders}`],
    ['By category', `${sum.menu_orders} menu · ${sum.weekend_orders} weekend · ${sum.special_orders} special · ${Math.max(0, sum.confirmed_orders - sum.menu_orders - sum.weekend_orders - sum.special_orders)} event`],
  ] : []

  return (
    <div>
      <PageHeader title="Sales & Reports"><button onClick={exportCsv} disabled={!rows.length} className="btn-outline"><Download className="h-4 w-4" /> Export CSV</button><button onClick={() => window.print()} className="btn-outline no-print">Print</button></PageHeader>
      <div className="card mb-6 p-4 no-print">
        <div className="mb-3 flex flex-wrap gap-2">{quick.map(([l, fn]) => <button key={l} onClick={fn} className="btn-ghost !py-1.5 text-sm">{l}</button>)}</div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Group by"><select className="input" value={bucket} onChange={(e) => setBucket(e.target.value as typeof bucket)}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></Field>
          <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
      </div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([l, v, h]) => (
          <div key={l} className="card p-4"><p className="text-xs text-ink/60">{l}</p><p className="mt-1 font-display text-3xl font-semibold text-emerald-900">{v}</p>{h && <p className="mt-1 text-xs text-ink/50">{h}</p>}</div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="card p-5">
          <h2 className="mb-4 font-display text-xl font-semibold text-emerald-900">{bucket === 'day' ? 'Daily' : bucket === 'week' ? 'Weekly' : 'Monthly'} sales</h2>
          {rows.length === 0 ? <p className="text-sm text-ink/50">No confirmed orders in this period.</p> : (
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.period} className="grid grid-cols-[90px_1fr_110px] items-center gap-3 text-sm">
                  <span className="text-ink/60">{new Date(r.period).toLocaleDateString('en-GB', bucket === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' })}</span>
                  <span className="h-5 rounded bg-emerald-700" style={{ width: `${(Number(r.revenue_pence) / max) * 100}%`, minWidth: 4 }} title={`${r.orders} orders`} />
                  <span className="text-right font-medium">{gbp(Number(r.revenue_pence))} <span className="text-xs font-normal text-ink/50">· {r.orders}</span></span>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && <p className="mt-3 text-xs text-ink/50">Total {gbp(total)} from {count} orders.</p>}
        </div>
        <div className="space-y-6">
          <div className="card p-5">
            <h2 className="mb-4 font-display text-xl font-semibold text-emerald-900">Best-selling dishes (confirmed)</h2>
            <ol className="space-y-2 text-sm">
              {best.map((b, i) => <li key={b.item_name} className="flex justify-between gap-2"><span>{i + 1}. {b.item_name}</span><span className="text-ink/60">{b.quantity} sold · {gbp(Number(b.revenue_pence))}</span></li>)}
              {!best.length && <li className="text-ink/50">No sales yet.</li>}
            </ol>
          </div>
          <div className="card p-5">
            <h2 className="mb-1 font-display text-xl font-semibold text-emerald-900">Most requested dishes</h2>
            <p className="mb-3 text-xs text-ink/55">Includes requests not yet confirmed: useful for spotting demand.</p>
            <ol className="space-y-2 text-sm">
              {(sum?.demand ?? []).map((d, i) => <li key={d.item_name} className="flex justify-between gap-2"><span>{i + 1}. {d.item_name}</span><span className="text-ink/60">{d.quantity}</span></li>)}
              {!sum?.demand?.length && <li className="text-ink/50">No requests in this period.</li>}
            </ol>
          </div>
        </div>
      </div>
      <p className="mt-4 text-xs text-ink/50">Sales charts count only confirmed orders (deposit verified) by the date they are for, and exclude requests, declined and cancelled orders. Payment figures use the date money was received. Test orders are always excluded. Card payments are only counted once Stripe confirms them; cash and bank transfers are counted when an administrator records them.</p>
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
  async function quick(p: Partial<Settings>, msg: string) {
    const { error } = await supabase.from('restaurant_settings').update(p).eq('id', 1)
    if (error) return toast.fail(error)
    setS((cur) => (cur ? { ...cur, ...p } : cur)); invalidate('settings'); toast.ok(msg)
  }

  async function save() {
    if (s!.halal_statement_enabled && !s!.halal_statement_text?.trim()) return toast.fail({ message: 'Add the halal statement text, or switch it off.' })
    const { business_name, contact_phone, contact_email, address, whatsapp_number, instagram_url, facebook_url, tiktok_url, halal_statement_enabled, halal_statement_text, allergen_notice } = s!
    const { error } = await supabase.from('restaurant_settings').update({ business_name, contact_phone: contact_phone || null, contact_email: contact_email || null, address: address || null, whatsapp_number: whatsapp_number || null, instagram_url: instagram_url || null, facebook_url: facebook_url || null, tiktok_url: tiktok_url || null, halal_statement_enabled, halal_statement_text: halal_statement_text || null, allergen_notice }).eq('id', 1)
    if (error) return toast.fail(error)
    invalidate('settings'); toast.ok('Settings saved')
  }

  return (
    <div className="max-w-3xl">
      <PageHeader title="Restaurant Settings"><button onClick={save} className="btn-primary">Save settings</button></PageHeader>
      <div className="space-y-6">
        <section className="card p-5">
          <h2 className="font-display text-xl font-semibold text-emerald-900">Ordering controls</h2>
          <p className="mb-2 text-xs text-ink/55">These switches take effect immediately (no need to press Save).</p>
          <Toggle checked={s.online_ordering_enabled} onChange={(v) => quick({ online_ordering_enabled: v }, v ? 'Online ordering is ON' : 'Online ordering paused')} label="Accept online orders" hint="Turn off to pause all new orders. The menu stays visible." />
          <Toggle checked={s.kitchen_closed} onChange={(v) => quick({ kitchen_closed: v }, v ? 'Kitchen marked closed' : 'Kitchen open')} label="Temporarily closed right now" hint="For unexpected closures. Set the message under Opening Hours." />
          <Toggle checked={s.collection_enabled} onChange={(v) => quick({ collection_enabled: v }, v ? 'Collection ON' : 'Collection off')} label="Collection available" />
          <Toggle checked={s.delivery_enabled} onChange={(v) => quick({ delivery_enabled: v }, v ? 'Delivery ON' : 'Delivery off')} label="Delivery available" />
          <Toggle checked={s.online_payments_enabled} onChange={(v) => quick({ online_payments_enabled: v }, v ? 'Card payments ON' : 'Card payments off')} label="Online card payments" />
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Link to="/admin/hours" className="btn-ghost !py-1.5">Opening hours &amp; closures</Link>
            <Link to="/admin/delivery" className="btn-ghost !py-1.5">Postcodes, charges &amp; minimums</Link>
            <Link to="/admin/collection" className="btn-ghost !py-1.5">Collection &amp; slot limits</Link>
            <Link to="/admin/payments" className="btn-ghost !py-1.5">Payments</Link>
            <Link to="/admin/content" className="btn-ghost !py-1.5">Website announcement</Link>
          </div>
        </section>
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
      <PageHeader title="Website Content" />
      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        <Link to="/admin/story" className="btn-outline !py-1.5">Our Story &amp; heritage</Link>
        <Link to="/admin/menu" className="btn-outline !py-1.5">Menu descriptions &amp; photos</Link>
        <Link to="/admin/weekend" className="btn-outline !py-1.5">Weekend set menus</Link>
        <Link to="/admin/settings" className="btn-outline !py-1.5">Contact details &amp; social links</Link>
      </div>
      <AnnouncementEditor toast={toast} />
      <HomepageEditor toast={toast} />
      <FaqEditor toast={toast} />
      <h2 className="mb-1 font-display text-2xl font-semibold text-emerald-900">Website pages</h2>
      <p className="mb-3 text-sm text-ink/60">Policies and information pages.</p>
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

// ---------------- Announcement banner ----------------
function AnnouncementEditor({ toast }: { toast: ReturnType<typeof useToast> }) {
  const [f, setF] = useState<{ enabled: boolean; text: string; link: string } | null>(null)
  useEffect(() => {
    supabase.from('restaurant_settings').select('announcement_enabled, announcement_text, announcement_link').eq('id', 1).single()
      .then(({ data }) => data && setF({ enabled: data.announcement_enabled, text: data.announcement_text ?? '', link: data.announcement_link ?? '' }))
  }, [])
  if (!f) return null
  async function save() {
    if (f!.enabled && !f!.text.trim()) return toast.fail({ message: 'Write the announcement, or switch it off.' })
    const link = f!.link.trim()
    if (link && !link.startsWith('/') && !/^https:\/\//.test(link)) return toast.fail({ message: 'The link must start with / (a page on this site) or https://' })
    const { error } = await supabase.from('restaurant_settings').update({ announcement_enabled: f!.enabled, announcement_text: f!.text.trim() || null, announcement_link: link || null }).eq('id', 1)
    if (error) return toast.fail(error)
    invalidate('settings'); toast.ok(f!.enabled ? 'Announcement is live on the website' : 'Announcement saved (hidden)')
  }
  return (
    <section className="card mb-8 space-y-3 p-5">
      <h2 className="font-display text-xl font-semibold text-emerald-900">Website announcement banner</h2>
      <p className="text-sm text-ink/60">A strip across the top of every page, e.g. weekend feast promotions or holiday notices.</p>
      <Field label="Message"><input className="input" maxLength={160} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="e.g. Weekend Feasts now taking orders for Saturday & Sunday" /></Field>
      <Field label="Link (optional)" hint="Where the banner goes when tapped, e.g. /order or /menu#cat-weekend-feasts"><input className="input" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>
      <Toggle checked={f.enabled} onChange={(v) => setF({ ...f, enabled: v })} label="Show the banner" />
      <div className="flex justify-end"><button onClick={save} className="btn-primary">Save announcement</button></div>
    </section>
  )
}

// ---------------- Homepage text & photo ----------------
const HOMEPAGE_FIELDS: { key: string; label: string; long?: boolean; group: string }[] = [
  { key: 'hero_eyebrow', label: 'Small heading above the title', group: 'Top banner' },
  { key: 'hero_title', label: 'Main title', group: 'Top banner' },
  { key: 'hero_title_highlight', label: 'Gold highlighted words after the title', group: 'Top banner' },
  { key: 'hero_text', label: 'Introduction', long: true, group: 'Top banner' },
  { key: 'hero_note', label: 'Small note under the buttons', group: 'Top banner' },
  { key: 'weekend_eyebrow', label: 'Small heading', group: 'Weekend promotion' },
  { key: 'weekend_title', label: 'Title', group: 'Weekend promotion' },
  { key: 'weekend_text', label: 'Text', long: true, group: 'Weekend promotion' },
  { key: 'weekend_note', label: 'Note under the set menus', group: 'Weekend promotion' },
  { key: 'story_teaser_title', label: 'Title', group: 'Our food story (homepage)' },
  { key: 'story_teaser_text', label: 'Text', long: true, group: 'Our food story (homepage)' },
]

function HomepageEditor({ toast }: { toast: ReturnType<typeof useToast> }) {
  const [values, setValues] = useState<Record<string, string> | null>(null)
  const [hero, setHero] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void (async () => {
      const [c, st] = await Promise.all([
        supabase.from('site_content').select('key, value'),
        supabase.from('restaurant_settings').select('hero_image_url').eq('id', 1).single(),
      ])
      setValues(Object.fromEntries((c.data ?? []).map((r) => [r.key, r.value])))
      setHero(st.data?.hero_image_url ?? null)
    })()
  }, [])
  if (!values) return null

  async function save() {
    setBusy(true)
    const rows = HOMEPAGE_FIELDS.map((f) => ({ key: f.key, value: (values![f.key] ?? '').trim() }))
    const { error } = await supabase.from('site_content').upsert(rows, { onConflict: 'key' })
    setBusy(false)
    if (error) return toast.fail(error)
    invalidate('content'); toast.ok('Homepage text saved')
  }
  async function uploadHero(file: File) {
    if (file.size > 5 * 1024 * 1024) return toast.fail({ message: 'Image must be under 5 MB' })
    const path = `site/hero-${Date.now()}.${file.name.split('.').pop()?.toLowerCase() ?? 'jpg'}`
    const { error } = await supabase.storage.from('menu-images').upload(path, file)
    if (error) return toast.fail(error)
    const url = supabase.storage.from('menu-images').getPublicUrl(path).data.publicUrl
    await setHeroUrl(url)
  }
  async function setHeroUrl(url: string | null) {
    const { error } = await supabase.from('restaurant_settings').update({ hero_image_url: url }).eq('id', 1)
    if (error) return toast.fail(error)
    setHero(url); invalidate('settings'); toast.ok(url ? 'Homepage photo updated' : 'Homepage photo removed')
  }

  const groups = [...new Set(HOMEPAGE_FIELDS.map((f) => f.group))]
  return (
    <section className="card mb-8 space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold text-emerald-900">Homepage</h2>
        <a href="/" target="_blank" rel="noopener noreferrer" className="text-sm text-emerald-800 underline">View homepage</a>
      </div>
      <div>
        <p className="label">Banner photo</p>
        <div className="flex items-center gap-4">
          {hero ? <img src={hero} alt="" className="h-24 w-40 rounded-xl object-cover" /> : <div className="pattern-bg h-24 w-40 rounded-xl" />}
          <div className="space-y-2">
            <label className="btn-outline cursor-pointer"><Upload className="h-4 w-4" /> Upload photo<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && uploadHero(e.target.files[0])} /></label>
            {hero && <button onClick={() => setHeroUrl(null)} className="block text-sm text-chilli">Remove photo</button>}
            <p className="text-xs text-ink/50">Landscape, under 5 MB. Only use photos you own. Saves immediately.</p>
          </div>
        </div>
      </div>
      {groups.map((g) => (
        <fieldset key={g} className="rounded-xl border border-emerald-900/10 p-4">
          <legend className="px-1 font-semibold text-emerald-900">{g}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {HOMEPAGE_FIELDS.filter((f) => f.group === g).map((f) => (
              <div key={f.key} className={f.long ? 'sm:col-span-2' : ''}>
                <Field label={f.label}>
                  {f.long
                    ? <textarea className="input" rows={3} value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
                    : <input className="input" value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />}
                </Field>
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      <p className="text-xs text-ink/50">Leave a box empty to use the original wording.</p>
      <div className="flex justify-end"><button onClick={save} disabled={busy} className="btn-primary">{busy ? 'Saving…' : 'Save homepage text'}</button></div>
    </section>
  )
}

// ---------------- FAQs ----------------
interface Faq { id: string; question: string; answer: string; sort_order: number; is_published: boolean }

function FaqEditor({ toast }: { toast: ReturnType<typeof useToast> }) {
  const [faqs, setFaqs] = useState<Faq[]>([])
  const [edit, setEdit] = useState<Faq | 'new' | null>(null)
  const load = useCallback(async () => {
    const { data } = await supabase.from('faqs').select('*').order('sort_order')
    setFaqs((data ?? []) as Faq[]); invalidate('faqs')
  }, [])
  useEffect(() => { void load() }, [load])

  async function move(i: number, dir: -1 | 1) {
    const j = i + dir
    if (j < 0 || j >= faqs.length) return
    const order = [...faqs]; [order[i], order[j]] = [order[j], order[i]]
    for (const [k, f] of order.entries()) if (f.sort_order !== k + 1) await supabase.from('faqs').update({ sort_order: k + 1 }).eq('id', f.id)
    void load()
  }

  return (
    <section className="mb-8">
      <div className="mb-3 flex items-center justify-between"><h2 className="font-display text-2xl font-semibold text-emerald-900">FAQs</h2><button onClick={() => setEdit('new')} className="btn-primary"><Plus className="h-4 w-4" /> Add question</button></div>
      <div className="card divide-y divide-emerald-900/5">
        {faqs.map((f, i) => (
          <div key={f.id} className="flex items-start gap-3 p-3">
            <div className="flex flex-col text-ink/50">
              <button onClick={() => move(i, -1)} disabled={i === 0} className="disabled:opacity-20" aria-label="Move up">▲</button>
              <button onClick={() => move(i, 1)} disabled={i === faqs.length - 1} className="disabled:opacity-20" aria-label="Move down">▼</button>
            </div>
            <div className="min-w-0 flex-1 text-sm"><p className="font-medium">{f.question} {!f.is_published && <span className="chip bg-ink/10">Hidden</span>}</p><p className="line-clamp-2 text-ink/65">{f.answer}</p></div>
            <button onClick={() => setEdit(f)} className="btn-outline py-2">Edit</button>
          </div>
        ))}
        {!faqs.length && <p className="p-3 text-sm text-ink/50">No questions yet.</p>}
      </div>
      {edit && (
        <Modal title={edit === 'new' ? 'Add question' : 'Edit question'} onClose={() => setEdit(null)}>
          <FaqForm faq={edit === 'new' ? null : edit} next={faqs.length + 1} onDone={(msg) => { setEdit(null); void load(); toast.ok(msg) }} toast={toast} />
        </Modal>
      )}
    </section>
  )
}

function FaqForm({ faq, next, onDone, toast }: { faq: Faq | null; next: number; onDone: (msg: string) => void; toast: ReturnType<typeof useToast> }) {
  const [f, setF] = useState({ question: faq?.question ?? '', answer: faq?.answer ?? '', is_published: faq?.is_published ?? true })
  async function save() {
    const payload = { question: f.question.trim(), answer: f.answer.trim(), is_published: f.is_published }
    const { error } = faq ? await supabase.from('faqs').update(payload).eq('id', faq.id) : await supabase.from('faqs').insert({ ...payload, sort_order: next })
    if (error) return toast.fail(error)
    onDone('Saved')
  }
  async function remove() {
    if (!faq || !confirm('Delete this question?')) return
    const { error } = await supabase.from('faqs').delete().eq('id', faq.id)
    if (error) return toast.fail(error)
    onDone('Deleted')
  }
  return (
    <div className="space-y-4">
      <Field label="Question"><input className="input" value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></Field>
      <Field label="Answer" hint="**bold** and [link text](/page) work here."><textarea className="input" rows={5} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} /></Field>
      <Toggle checked={f.is_published} onChange={(v) => setF({ ...f, is_published: v })} label="Show on the FAQ page" />
      <div className="flex justify-between">{faq ? <button onClick={remove} className="btn-ghost !text-chilli"><Trash2 className="h-4 w-4" /> Delete</button> : <span />}<button onClick={save} disabled={!f.question.trim() || !f.answer.trim()} className="btn-primary">Save</button></div>
    </div>
  )
}
