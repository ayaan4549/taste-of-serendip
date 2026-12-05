import { useCallback, useEffect, useState } from 'react'
import { KeyRound, Plus, ShieldCheck, UserMinus } from 'lucide-react'
import { supabase, callFunction } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { Field, Modal, PageHeader, useToast } from './shared'

interface Account { id: string; email: string; created_at: string; last_sign_in_at: string | null; roles: ('admin' | 'staff')[]; is_me: boolean }
interface AuditRow { id: number; actor_email: string | null; action: string; table_name: string; record_id: string | null; changes: Record<string, unknown> | null; created_at: string }

const ROLE_INFO = {
  admin: 'Full access: menu, prices, payments, refunds, delivery, content, settings and accounts.',
  staff: 'Kitchen access: live orders, all orders and status updates. Cannot change prices, payments or settings.',
}

const TABLE_LABELS: Record<string, string> = {
  menu_items: 'Dish', item_variants: 'Portion / price', item_extras: 'Extra', item_allergens: 'Allergen', categories: 'Category', weekend_menus: 'Weekend set menu',
  restaurant_settings: 'Settings', delivery_zones: 'Delivery area', delivery_postcodes: 'Delivery postcode', time_slots: 'Time slot', opening_hours: 'Opening hours',
  holiday_closures: 'Closure', discount_codes: 'Offer code', user_roles: 'Account role', site_pages: 'Page', site_content: 'Homepage text', faqs: 'FAQ',
  story_page: 'Our Story', story_sections: 'Story section', reviews: 'Review', menu_item_images: 'Dish photo', orders: 'Order', admin_accounts: 'Admin account',
}

function describe(r: AuditRow): string {
  const c = r.changes ?? {}
  const name = (c.name ?? c.title ?? c.question ?? c.order_number ?? c.code ?? c.email) as string | undefined
  if (r.action === 'update') {
    const keys = Object.keys(c)
    const parts = keys.slice(0, 4).map((k) => {
      const v = c[k] as { from: unknown; to: unknown }
      const show = (x: unknown) => (x === null ? 'empty' : typeof x === 'object' ? '…' : String(x).slice(0, 40))
      return k.endsWith('_pence') ? `${k.replace('_pence', '')}: ${v.from === null ? 'TBC' : `£${(Number(v.from) / 100).toFixed(2)}`} → ${v.to === null ? 'TBC' : `£${(Number(v.to) / 100).toFixed(2)}`}` : `${k.replace(/_/g, ' ')}: ${show(v.from)} → ${show(v.to)}`
    })
    return parts.join(' · ') + (keys.length > 4 ? ` · +${keys.length - 4} more` : '')
  }
  return name ? String(name) : ''
}

export default function Accounts() {
  const toast = useToast()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [auditFilter, setAuditFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState<Account | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadAccounts = useCallback(async () => {
    try {
      const r = await callFunction<{ users: Account[] }>('admin-users', { action: 'list' }, true)
      setAccounts(r.users); setError(null)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load accounts') }
  }, [])
  const loadAudit = useCallback(async () => {
    let q = supabase.from('admin_audit_log').select('*').order('created_at', { ascending: false }).limit(200)
    if (auditFilter) q = q.eq('table_name', auditFilter)
    const { data } = await q
    setAudit((data ?? []) as AuditRow[])
  }, [auditFilter])
  useEffect(() => { void loadAccounts() }, [loadAccounts])
  useEffect(() => { void loadAudit() }, [loadAudit])

  async function act(body: Record<string, unknown>, msg: string) {
    try {
      await callFunction('admin-users', body, true)
      toast.ok(msg); void loadAccounts(); void loadAudit()
    } catch (e) { toast.fail(e) }
  }

  return (
    <div>
      <PageHeader title="Administrator Accounts"><button onClick={() => setAdding(true)} className="btn-primary"><Plus className="h-4 w-4" /> Add account</button></PageHeader>
      <div className="mb-4 grid gap-3 text-sm sm:grid-cols-2">
        {(['admin', 'staff'] as const).map((r) => <div key={r} className="card p-4"><p className="font-semibold capitalize text-emerald-900">{r === 'admin' ? 'Administrator' : 'Staff'}</p><p className="text-ink/65">{ROLE_INFO[r]}</p></div>)}
      </div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      <div className="card mb-10 divide-y divide-emerald-900/5">
        {accounts.map((a) => {
          const role = a.roles.includes('admin') ? 'admin' : 'staff'
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="break-all font-medium">{a.email} {a.is_me && <span className="chip bg-gold-300/50 text-[10px]">You</span>}</p>
                <p className="text-xs text-ink/55">Added {formatDateTime(a.created_at)} · Last sign-in {a.last_sign_in_at ? formatDateTime(a.last_sign_in_at) : 'never'}</p>
              </div>
              <select aria-label={`Role for ${a.email}`} className="input w-40" value={role} disabled={a.is_me}
                onChange={(e) => { const r = e.target.value; if (confirm(`Change ${a.email} to ${r === 'admin' ? 'Administrator' : 'Staff'}?`)) void act({ action: 'set_role', user_id: a.id, role: r }, 'Role updated') }}>
                <option value="admin">Administrator</option><option value="staff">Staff</option>
              </select>
              <button onClick={() => setResetting(a)} className="btn-outline py-2"><KeyRound className="h-4 w-4" /> Reset password</button>
              {!a.is_me && <button onClick={() => { if (confirm(`Remove dashboard access for ${a.email}? They will no longer be able to see orders or change anything.`)) void act({ action: 'remove_access', user_id: a.id }, 'Access removed') }} className="btn-ghost py-2 !text-chilli"><UserMinus className="h-4 w-4" /> Remove access</button>}
            </div>
          )
        })}
        {!accounts.length && !error && <p className="p-4 text-sm text-ink/50">Loading…</p>}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-2xl font-semibold text-emerald-900"><ShieldCheck className="h-6 w-6" /> Activity log</h2>
        <select className="input w-56" value={auditFilter} onChange={(e) => setAuditFilter(e.target.value)} aria-label="Filter activity">
          <option value="">All activity</option>
          {Object.entries(TABLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <p className="mb-3 text-sm text-ink/60">Every change made in the dashboard is recorded here automatically: who made it, when, and what changed. Entries can't be edited or deleted.</p>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50"><tr><th className="p-3">When</th><th className="p-3">Who</th><th className="p-3">What</th><th className="p-3">Details</th></tr></thead>
          <tbody>
            {audit.map((r) => (
              <tr key={r.id} className="border-b border-emerald-900/5 align-top">
                <td className="whitespace-nowrap p-3 text-ink/60">{formatDateTime(r.created_at)}</td>
                <td className="break-all p-3">{r.actor_email ?? '–'}</td>
                <td className="p-3"><span className="capitalize">{r.action.replace(/_/g, ' ')}</span> · {TABLE_LABELS[r.table_name] ?? r.table_name}</td>
                <td className="p-3 text-xs text-ink/70">{describe(r)}</td>
              </tr>
            ))}
            {!audit.length && <tr><td colSpan={4} className="p-4 text-ink/50">No activity recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>

      {adding && <AddAccount onClose={() => setAdding(false)} onDone={() => { setAdding(false); void loadAccounts(); void loadAudit(); toast.ok('Account added. Share the temporary password with them privately.') }} toast={toast} />}
      {resetting && <ResetPassword account={resetting} onClose={() => setResetting(null)} onDone={() => { setResetting(null); void loadAudit(); toast.ok('Password changed') }} toast={toast} />}
      {toast.node}
    </div>
  )
}

function AddAccount({ onClose, onDone, toast }: { onClose: () => void; onDone: () => void; toast: ReturnType<typeof useToast> }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'admin' | 'staff'>('staff')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await callFunction('admin-users', { action: 'create', email, password, role }, true); onDone() } catch (e) { toast.fail(e) }
    setBusy(false)
  }
  return (
    <Modal title="Add dashboard account" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Email"><input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
        <Field label="Temporary password" hint="At least 10 characters. Give it to them privately and ask them to change it."><input type="text" className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Role"><select className="input" value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'staff')}><option value="staff">Staff</option><option value="admin">Administrator</option></select></Field>
        <p className="text-xs text-ink/60">{ROLE_INFO[role]}</p>
        <div className="flex justify-end"><button onClick={save} disabled={busy || !email || password.length < 10} className="btn-primary">{busy ? 'Adding…' : 'Add account'}</button></div>
      </div>
    </Modal>
  )
}

function ResetPassword({ account, onClose, onDone, toast }: { account: Account; onClose: () => void; onDone: () => void; toast: ReturnType<typeof useToast> }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try { await callFunction('admin-users', { action: 'reset_password', user_id: account.id, password }, true); onDone() } catch (e) { toast.fail(e) }
    setBusy(false)
  }
  return (
    <Modal title={`New password for ${account.email}`} onClose={onClose}>
      <div className="space-y-4">
        <Field label="New password" hint="At least 10 characters."><input type="text" className="input font-mono" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
        <div className="flex justify-end"><button onClick={save} disabled={busy || password.length < 10} className="btn-primary">{busy ? 'Saving…' : 'Set password'}</button></div>
      </div>
    </Modal>
  )
}
