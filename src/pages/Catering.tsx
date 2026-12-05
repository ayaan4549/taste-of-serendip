import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, CalendarHeart, FlaskConical, ImagePlus, PartyPopper, Plus, Send, Trash2, Users } from 'lucide-react'
import { callFunction, supabase } from '@/lib/supabase'
import { gbp, toPence } from '@/lib/format'
import { useMenu } from '@/lib/data'
import { useSeo } from '@/components/Seo'
import { PageHero } from '@/pages/ContentPage'
import { OCCASIONS, UNIT_LABELS } from '@/lib/types'

interface BulkOption {
  id: string; menu_item_id: string; unit: 'piece' | 'portion' | 'tray' | 'platter'; label: string; servings_estimate: number | null
  price_pence: number | null; min_qty: number; max_qty: number | null; prep_notice_hours: number | null
  menu_items: { id: string; name: string; slug: string; image_url: string | null; prep_notice_hours: number | null; category_id?: string | null; item_allergens: { presence: string; allergens: { name: string } | null }[] }
}
interface Options {
  special: { enabled: boolean; notice_hours: number; max_days: number; intro: string | null }
  event: { enabled: boolean; notice_hours: number; max_days: number; intro: string | null }
  deposit_percent: number; blocked: { date: string; applies_to: string }[]; bulk_options: BulkOption[]
  ordering_open: boolean; collection_enabled: boolean; delivery_enabled: boolean
}
interface Line { key: string; mode: 'bulk' | 'menu' | 'custom'; bulk_option_id?: string; menu_item_id?: string; custom_name?: string; unit: string; quantity: string; notes: string }

const isoDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })
const newKey = () => Math.random().toString(36).slice(2)

function CateringForm({ kind }: { kind: 'special' | 'event' }) {
  const navigate = useNavigate()
  const { data: menu } = useMenu()
  const [opts, setOpts] = useState<Options | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [testMode, setTestMode] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [f, setF] = useState({
    name: '', email: '', phone: '', occasion: kind === 'event' ? 'birthday' : 'birthday', occasion_other: '', date: '', time: '13:00', guests: '',
    fulfilment: 'collection' as 'collection' | 'delivery', line1: '', line2: '', city: 'Glasgow', postcode: '', delivery_instructions: '',
    dietary: '', allergies: '', instructions: '', packaging: '', budget: '', agree: false, marketing: false,
  })
  const [lines, setLines] = useState<Line[]>([])
  const [photo, setPhoto] = useState<{ path: string; name: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const idem = useRef(crypto.randomUUID())

  useEffect(() => {
    callFunction<Options>('order-request', { action: 'catering_options' }).then((o) => {
      setOpts(o)
      if (kind === 'event' && o.bulk_options.length && !lines.length) setLines([{ key: newKey(), mode: 'bulk', bulk_option_id: o.bulk_options[0].id, unit: o.bulk_options[0].unit, quantity: String(o.bulk_options[0].min_qty), notes: '' }])
    }).catch((e) => setLoadError(e.message))
    callFunction<{ test_mode: boolean }>('order-request', { action: 'status' }, true).then((s) => setIsAdmin(s.test_mode)).catch(() => {})
    void supabase.auth.getUser().then(async ({ data }) => {
      if (!data.user) return
      const { data: p } = await supabase.from('profiles').select('full_name, phone').eq('id', data.user.id).maybeSingle()
      setF((cur) => ({ ...cur, name: cur.name || p?.full_name || '', phone: cur.phone || p?.phone || '', email: cur.email || data.user!.email || '' }))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  useEffect(() => { idem.current = crypto.randomUUID() }, [f, lines, photo, testMode])

  const cfg = opts ? opts[kind] : null
  const minDate = cfg ? isoDate(new Date(Date.now() + cfg.notice_hours * 3600_000)) : ''
  const maxDate = cfg ? isoDate(new Date(Date.now() + cfg.max_days * 86400_000)) : ''
  const blocked = (opts?.blocked ?? []).filter((b) => b.applies_to === 'all' || b.applies_to === kind).map((b) => b.date)
  const dateBlocked = !!f.date && blocked.includes(f.date)
  const optionById = (id?: string) => opts?.bulk_options.find((o) => o.id === id)
  const dishes = useMemo(() => {
    const m = new Map<string, BulkOption[]>()
    for (const o of opts?.bulk_options ?? []) m.set(o.menu_item_id, [...(m.get(o.menu_item_id) ?? []), o])
    return [...m.values()]
  }, [opts])

  // Dishes grouped under their menu categories, in menu order
  const menuGroups = useMemo(() => {
    const cats = menu?.categories ?? []
    const items = menu?.items ?? []
    const groups = cats.map((c) => ({ id: c.id, name: c.name, items: items.filter((m) => m.category_id === c.id) })).filter((g) => g.items.length)
    const other = items.filter((m) => !cats.some((c) => c.id === m.category_id))
    return other.length ? [...groups, { id: 'other', name: 'Other dishes', items: other }] : groups
  }, [menu])
  const dishGroups = useMemo(() => {
    const cats = menu?.categories ?? []
    const groups = cats.map((c) => ({ id: c.id, name: c.name, items: dishes.filter((d) => d[0].menu_items.category_id === c.id) })).filter((g) => g.items.length)
    const other = dishes.filter((d) => !cats.some((c) => c.id === d[0].menu_items.category_id))
    return other.length ? [...groups, { id: 'other', name: 'Other dishes', items: other }] : groups
  }, [menu, dishes])
  const firstMenuItem = menuGroups[0]?.items[0]

  const estimate = useMemo(() => {
    if (kind !== 'event' || !lines.length) return null
    let total = 0
    for (const l of lines) {
      const o = l.mode === 'bulk' ? optionById(l.bulk_option_id) : undefined
      if (!o || o.price_pence === null) return null
      total += o.price_pence * (Number(l.quantity) || 0)
    }
    return total
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, opts, kind])
  const servings = lines.reduce((a, l) => { const o = l.mode === 'bulk' ? optionById(l.bulk_option_id) : undefined; return a + (o?.servings_estimate ?? 0) * (Number(l.quantity) || 0) }, 0)

  const set = (p: Partial<typeof f>) => setF((cur) => ({ ...cur, ...p }))
  const realEmail = useRef('')
  function toggleTest(on: boolean) {
    setTestMode(on)
    if (on) { if (!f.email.endsWith('@example.invalid')) realEmail.current = f.email; set({ email: `test-${Date.now().toString(36)}@example.invalid` }) }
    else if (f.email.endsWith('@example.invalid')) set({ email: realEmail.current })
  }
  const setLine = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)))

  async function upload(file: File) {
    setError(null)
    if (file.size > 5 * 1024 * 1024) { setError('Please choose a photo under 5 MB.'); return }
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : file.type === 'image/jpeg' ? 'jpg' : null
    if (!ext) { setError('Please upload a JPG, PNG or WebP photo.'); return }
    setUploading(true)
    try {
      const { path, token } = await callFunction<{ path: string; token: string }>('order-request', { action: 'photo_upload_url', ext })
      const { error: e } = await supabase.storage.from('special-order-photos').uploadToSignedUrl(path, token, file, { contentType: file.type })
      if (e) throw e
      setPhoto({ path, name: file.name })
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed. You can send the photo later by message.') }
    setUploading(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault(); setError(null)
    if (!f.agree) { setError('Please confirm you understand this is a request and have read our allergen information.'); return }
    if (dateBlocked) { setError("Sorry, we're not available on that date. Please choose another."); return }
    setSubmitting(true)
    try {
      const r = await callFunction<{ order_number: string; view_url: string }>('order-request', {
        action: 'create_catering', kind, idempotency_key: idem.current, test: testMode,
        customer: { name: f.name, email: f.email, phone: f.phone }, occasion: f.occasion, occasion_other: f.occasion_other,
        date: f.date, time: f.time, guests: f.guests ? Number(f.guests) : null, fulfilment: f.fulfilment,
        address: { line1: f.line1, line2: f.line2, city: f.city }, postcode: f.postcode, delivery_instructions: f.delivery_instructions,
        items: lines.map((l) => ({ bulk_option_id: l.mode === 'bulk' ? l.bulk_option_id : undefined, menu_item_id: l.mode === 'menu' ? l.menu_item_id : undefined, custom_name: l.mode === 'custom' ? l.custom_name : undefined, unit: l.unit, quantity: Number(l.quantity), notes: l.notes })),
        dietary: f.dietary, allergies: f.allergies, instructions: f.instructions, packaging: f.packaging,
        budget_pence: f.budget ? toPence(f.budget) : null, photo_path: photo?.path ?? null, marketing_consent: f.marketing,
      }, true)
      const u = new URL(r.view_url)
      navigate(`${u.pathname}${u.search}&new=1`)
    } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.') }
    setSubmitting(false)
  }

  if (loadError) return <p className="card p-6 text-chilli">{loadError}</p>
  if (!opts || !cfg) return <p className="text-ink/60">Loading…</p>
  if (!cfg.enabled) return <div className="card p-8 text-center"><p className="text-lg">We're not taking {kind === 'event' ? 'event catering' : 'special order'} requests online at the moment.</p><Link to="/contact" className="btn-outline mt-4">Contact us</Link></div>
  const closed = !opts.ordering_open && !testMode

  return (
    <form onSubmit={submit} className="space-y-6">
      {closed && <p className="rounded-xl bg-gold-300/30 p-4 text-sm font-medium">We're not taking requests online at the moment. You can still look at the form, and please check back soon or contact us.{isAdmin && <span className="mt-1 block font-normal text-sky-800">You're signed in as an administrator: tick "Administrator test request" at the bottom to try this form with a test order.</span>}</p>}
      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">1. Your occasion</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="occ" className="label">Occasion</label>
            <select id="occ" className="input" value={f.occasion} onChange={(e) => set({ occasion: e.target.value })}>
              {OCCASIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              {kind === 'special' && <><option value="weekday">Weekday order</option><option value="weekend">Weekend order</option></>}
            </select>
          </div>
          {f.occasion === 'other' && <div><label htmlFor="occo" className="label">Tell us the occasion</label><input id="occo" className="input" maxLength={120} value={f.occasion_other} onChange={(e) => set({ occasion_other: e.target.value })} /></div>}
          <div><label htmlFor="date" className="label">Date</label><input id="date" type="date" required className="input" min={minDate} max={maxDate} value={f.date} onChange={(e) => set({ date: e.target.value })} />
            <p className="mt-1 text-xs text-ink/55">Any day of the week, at least {cfg.notice_hours >= 48 ? `${Math.ceil(cfg.notice_hours / 24)} days` : `${cfg.notice_hours} hours`} ahead.</p>
            {dateBlocked && <p className="mt-1 text-xs font-semibold text-chilli">Sorry, we're not available on that date.</p>}
          </div>
          <div><label htmlFor="time" className="label">Preferred {f.fulfilment} time</label><input id="time" type="time" required className="input" value={f.time} onChange={(e) => set({ time: e.target.value })} /></div>
          <div><label htmlFor="guests" className="label">Number of guests{kind === 'special' && <span className="text-ink/40"> (optional)</span>}</label><input id="guests" type="number" min={1} max={5000} required={kind === 'event'} className="input" value={f.guests} onChange={(e) => set({ guests: e.target.value })} /></div>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">2. {kind === 'event' ? 'Dishes and quantities' : 'What would you like?'}</h2>
        <p className="mt-1 text-sm text-ink/65">{kind === 'event' ? 'Add each dish with the quantity you need. Choose pieces, portions, trays or platters where available.' : 'Choose dishes from our menu and/or describe something that isn\'t on it. You can also explain everything in the instructions below.'}</p>
        <ul className="mt-4 space-y-3">
          {lines.map((l) => {
            const o = l.mode === 'bulk' ? optionById(l.bulk_option_id) : undefined
            const dishOpts = o ? opts.bulk_options.filter((x) => x.menu_item_id === o.menu_item_id) : []
            return (
              <li key={l.key} className="rounded-xl border border-emerald-900/10 bg-white p-3">
                <div className="grid gap-3 sm:grid-cols-12">
                  {l.mode === 'bulk' && (
                    <>
                      <div className="sm:col-span-5"><label className="label">Dish</label>
                        <select className="input" value={o?.menu_item_id ?? ''} onChange={(e) => { const first = opts.bulk_options.find((x) => x.menu_item_id === e.target.value); if (first) setLine(l.key, { bulk_option_id: first.id, unit: first.unit, quantity: String(first.min_qty) }) }}>
                          {dishGroups.map((g) => <optgroup key={g.id} label={g.name}>{g.items.map((d) => <option key={d[0].menu_item_id} value={d[0].menu_item_id}>{d[0].menu_items.name}</option>)}</optgroup>)}
                        </select>
                      </div>
                      <div className="sm:col-span-4"><label className="label">Size / unit</label>
                        <select className="input" value={l.bulk_option_id} onChange={(e) => { const x = optionById(e.target.value)!; setLine(l.key, { bulk_option_id: x.id, unit: x.unit, quantity: String(Math.max(Number(l.quantity) || 0, x.min_qty)) }) }}>
                          {dishOpts.map((x) => <option key={x.id} value={x.id}>{x.label}{x.price_pence !== null ? ` · ${gbp(x.price_pence)} each` : ''}</option>)}
                        </select>
                      </div>
                    </>
                  )}
                  {l.mode === 'menu' && (
                    <>
                      <div className="sm:col-span-5"><label className="label">Menu dish</label>
                        <select className="input" value={l.menu_item_id} onChange={(e) => setLine(l.key, { menu_item_id: e.target.value })}>
                          {menuGroups.map((g) => <optgroup key={g.id} label={g.name}>{g.items.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>)}
                        </select>
                      </div>
                      <div className="sm:col-span-4"><label className="label">Unit</label><select className="input" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })}>{Object.entries(UNIT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                    </>
                  )}
                  {l.mode === 'custom' && (
                    <>
                      <div className="sm:col-span-5"><label className="label">Describe the dish</label><input className="input" maxLength={120} required value={l.custom_name ?? ''} onChange={(e) => setLine(l.key, { custom_name: e.target.value })} placeholder="e.g. Chicken mince patties" /></div>
                      <div className="sm:col-span-4"><label className="label">Unit</label><select className="input" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })}>{Object.entries(UNIT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                    </>
                  )}
                  <div className="sm:col-span-2"><label className="label">Quantity</label><input type="number" required className="input" min={o?.min_qty ?? 1} max={o?.max_qty ?? 10000} value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} /></div>
                  <div className="flex items-end sm:col-span-1"><button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="btn-ghost !px-2" aria-label="Remove line"><Trash2 className="h-4 w-4" /></button></div>
                </div>
                {o && <p className="mt-2 text-xs text-ink/55">{[o.servings_estimate ? `Serves about ${o.servings_estimate} each` : null, `Min ${o.min_qty}${o.max_qty ? `, max ${o.max_qty}` : ''}`, o.price_pence === null ? 'Price on quote' : null, o.menu_items.item_allergens.length ? `Allergens: ${o.menu_items.item_allergens.filter((a) => a.presence === 'contains').map((a) => a.allergens?.name).join(', ')}` : null].filter(Boolean).join(' · ')}</p>}
                <input className="input mt-2 py-2 text-sm" maxLength={300} placeholder="Notes for this dish (optional): spice level, cut, etc." value={l.notes} onChange={(e) => setLine(l.key, { notes: e.target.value })} />
              </li>
            )
          })}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          {kind === 'event' && dishes.length > 0 && <button type="button" onClick={() => { const x = opts.bulk_options[0]; setLines((ls) => [...ls, { key: newKey(), mode: 'bulk', bulk_option_id: x.id, unit: x.unit, quantity: String(x.min_qty), notes: '' }]) }} className="btn-outline py-2"><Plus className="h-4 w-4" />Add a dish</button>}
          {kind === 'special' && firstMenuItem && <button type="button" onClick={() => setLines((ls) => [...ls, { key: newKey(), mode: 'menu', menu_item_id: firstMenuItem.id, unit: 'portion', quantity: '1', notes: '' }])} className="btn-outline py-2"><Plus className="h-4 w-4" />Add a menu dish</button>}
          <button type="button" onClick={() => setLines((ls) => [...ls, { key: newKey(), mode: 'custom', custom_name: '', unit: 'portion', quantity: '1', notes: '' }])} className="btn-outline py-2"><Plus className="h-4 w-4" />Request a dish not on the menu</button>
        </div>
        {kind === 'event' && !dishes.length && <p className="mt-3 rounded-lg bg-cream-100 p-3 text-sm">Our bulk catering list isn't online yet. Add the dishes you'd like as custom requests and we'll quote for them.</p>}
        {kind === 'event' && lines.length > 0 && (
          <div className="mt-4 rounded-xl bg-gold-300/25 p-4 text-sm">
            {estimate !== null ? <p><strong>Estimated food price: {gbp(estimate)}</strong>{servings ? ` · serves about ${servings}` : ''}. This is a guide only: we'll confirm everything in your quote, including delivery.</p>
              : <p><strong>We'll send you a custom quote.</strong> Some of your dishes are priced on request.{servings ? ` Estimated servings: about ${servings}.` : ''}</p>}
          </div>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">3. Collection or delivery</h2>
        <div className="mt-4 grid grid-cols-2 gap-3">
          {(['collection', 'delivery'] as const).map((v) => (
            <button type="button" key={v} disabled={v === 'collection' ? !opts.collection_enabled : !opts.delivery_enabled} onClick={() => set({ fulfilment: v })} className={`rounded-xl border-2 p-3 font-semibold capitalize disabled:opacity-40 ${f.fulfilment === v ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-emerald-900/10 bg-white'}`}>{v}</button>
          ))}
        </div>
        {f.fulfilment === 'delivery' && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label htmlFor="l1" className="label">Address</label><input id="l1" required className="input" value={f.line1} onChange={(e) => set({ line1: e.target.value })} autoComplete="address-line1" /></div>
            <div><label htmlFor="l2" className="label">Address line 2 <span className="text-ink/40">(optional)</span></label><input id="l2" className="input" value={f.line2} onChange={(e) => set({ line2: e.target.value })} /></div>
            <div><label htmlFor="ct" className="label">Town / city</label><input id="ct" className="input" value={f.city} onChange={(e) => set({ city: e.target.value })} /></div>
            <div><label htmlFor="pc" className="label">Postcode</label><input id="pc" required className="input" value={f.postcode} onChange={(e) => set({ postcode: e.target.value.toUpperCase() })} autoComplete="postal-code" /></div>
            <div><label htmlFor="di" className="label">Delivery notes <span className="text-ink/40">(optional)</span></label><input id="di" className="input" maxLength={300} value={f.delivery_instructions} onChange={(e) => set({ delivery_instructions: e.target.value })} /></div>
            <p className="text-xs text-ink/55 sm:col-span-2">We'll confirm delivery and any delivery charge in your quote.</p>
          </div>
        )}
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">4. Requirements</h2>
        <div className="mt-4 grid gap-4">
          <div><label htmlFor="diet" className="label">Dietary requirements <span className="text-ink/40">(optional)</span></label><textarea id="diet" rows={2} className="input" maxLength={1000} value={f.dietary} onChange={(e) => set({ dietary: e.target.value })} placeholder="e.g. 10 vegetarian guests, no beef" /></div>
          <div><label htmlFor="alg" className="label">Allergies</label><textarea id="alg" rows={2} className="input" maxLength={1000} value={f.allergies} onChange={(e) => set({ allergies: e.target.value })} placeholder="Please list any allergies among your guests, or write 'none'" /></div>
          <div><label htmlFor="ins" className="label">{kind === 'event' ? 'Preparation instructions' : 'Tell us about your order'}{kind === 'event' && <span className="text-ink/40"> (optional)</span>}</label><textarea id="ins" rows={4} className="input" maxLength={2000} value={f.instructions} onChange={(e) => set({ instructions: e.target.value })} placeholder={kind === 'event' ? 'Spice levels, serving times, anything else we should know' : 'Describe what you would like, how many people, serving style…'} /></div>
          {kind === 'event' && <div><label htmlFor="pkg" className="label">Packaging requirements <span className="text-ink/40">(optional)</span></label><input id="pkg" className="input" maxLength={1000} value={f.packaging} onChange={(e) => set({ packaging: e.target.value })} placeholder="e.g. disposable trays, individually wrapped, labelled per table" /></div>}
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="bud" className="label">Budget <span className="text-ink/40">(optional, £)</span></label><input id="bud" inputMode="decimal" className="input" value={f.budget} onChange={(e) => set({ budget: e.target.value })} placeholder="e.g. 400" /></div>
            {kind === 'special' && (
              <div><p className="label">Reference photo <span className="text-ink/40">(optional)</span></p>
                {photo ? <p className="flex items-center gap-2 text-sm"><ImagePlus className="h-4 w-4 text-emerald-700" />{photo.name} <button type="button" onClick={() => setPhoto(null)} className="text-chilli underline">Remove</button></p>
                  : <label className="btn-outline cursor-pointer py-2"><ImagePlus className="h-4 w-4" />{uploading ? 'Uploading…' : 'Add a photo'}<input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>}
                <p className="mt-1 text-xs text-ink/50">JPG, PNG or WebP under 5 MB. Only our team can see it.</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="card p-5 sm:p-6">
        <h2 className="font-display text-2xl font-semibold text-emerald-900">5. Your details</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><label htmlFor="nm" className="label">Full name</label><input id="nm" required className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" /></div>
          <div><label htmlFor="em" className="label">Email</label><input id="em" type="email" required className="input" value={f.email} onChange={(e) => set({ email: e.target.value })} autoComplete="email" /></div>
          <div><label htmlFor="ph" className="label">Phone</label><input id="ph" type="tel" required className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} autoComplete="tel" /></div>
        </div>
        <div className="mt-5 space-y-2 rounded-xl bg-gold-300/25 p-4 text-sm">
          <p className="font-semibold text-emerald-900">Submitting is a request, not a booking.</p>
          <p>We'll check availability and send you a quote. Nothing is charged now. If you accept the quote, a deposit (usually around {opts.deposit_percent}%) confirms your order; the balance can be paid online or on the day.</p>
        </div>
        {isAdmin && (
          <label className="mt-4 flex items-start gap-3 rounded-xl border-2 border-dashed border-sky-300 bg-sky-50 p-3 text-sm">
            <input type="checkbox" checked={testMode} onChange={(e) => toggleTest(e.target.checked)} className="mt-0.5" />
            <span><FlaskConical className="mr-1 inline h-4 w-4 text-sky-700" /><strong>Administrator test request.</strong> Marked TEST and excluded from reports. Ticking this swaps the email for a pretend one ending in @example.invalid, so no real customer can ever be contacted.</span>
          </label>
        )}
        <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" checked={f.agree} onChange={(e) => set({ agree: e.target.checked })} className="mt-0.5 accent-emerald-800" /><span>I understand this is a request and not a confirmed booking, and I've read the <Link to="/allergens" target="_blank" className="underline">allergen information</Link> and <Link to="/terms" target="_blank" className="underline">terms</Link>.</span></label>
        <label className="mt-2 flex items-start gap-3 text-sm text-ink/70"><input type="checkbox" checked={f.marketing} onChange={(e) => set({ marketing: e.target.checked })} className="mt-0.5 accent-emerald-800" /><span>Email me about new dishes and offers (optional).</span></label>
        {error && <p className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-chilli" role="alert"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>}
        <button disabled={submitting || uploading || closed} className="btn-primary mt-5 w-full py-4 text-base sm:w-auto"><Send className="h-4 w-4" />{submitting ? 'Sending…' : testMode ? 'Send TEST request' : kind === 'event' ? 'Send catering request' : 'Send special order request'}</button>
      </section>
    </form>
  )
}

export function SpecialOrderPage() {
  useSeo('Special Orders', 'Request Sri Lankan food for any date: birthdays, family gatherings, celebrations and more. Taste of Serendip, Glasgow.')
  return (
    <>
      <PageHero eyebrow="Plan your event" title="Special Orders" intro="Something special in mind? Request Sri Lankan dishes for any future date, weekday or weekend, including dishes that aren't on our menu." />
      <div className="container-x max-w-4xl py-10">
        <div className="mb-6 grid gap-3 text-sm sm:grid-cols-3">
          {[[PartyPopper, 'Any occasion', 'Birthdays, gatherings, celebrations'], [CalendarHeart, 'Any future date', 'Weekdays and weekends'], [Users, 'Custom quote', 'We reply with a quote to approve']].map(([Icon, t, d]) => {
            const I = Icon as typeof PartyPopper
            return <div key={t as string} className="card flex items-start gap-3 p-4"><I className="h-6 w-6 shrink-0 text-gold-700" /><div><p className="font-semibold">{t as string}</p><p className="text-ink/60">{d as string}</p></div></div>
          })}
        </div>
        <CateringForm kind="special" />
        <p className="mt-6 text-center text-sm text-ink/60">Ordering large quantities of our menu dishes? Try <Link to="/catering" className="underline">Event Catering &amp; Bulk Orders</Link>.</p>
      </div>
    </>
  )
}

export function EventCateringPage() {
  useSeo('Event Catering & Bulk Orders', 'Sri Lankan event catering in Glasgow: order string hoppers, mutton rolls, fish cutlets, biryani trays and more in bulk for any date.')
  return (
    <>
      <PageHero eyebrow="Catering" title="Event Catering & Bulk Orders" intro="Feeding a crowd? Order our dishes by the piece, portion, tray or platter for weddings, parties, office events and celebrations, on any available date." />
      <div className="container-x max-w-4xl py-10">
        <CateringForm kind="event" />
        <p className="mt-6 text-center text-sm text-ink/60">Need something completely bespoke? Send a <Link to="/special-orders" className="underline">Special Order</Link> request.</p>
      </div>
    </>
  )
}
