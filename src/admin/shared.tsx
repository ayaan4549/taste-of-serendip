import { useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

export function useAdminSession() {
  const [session, setSession] = useState<Session | null>(null)
  const [role, setRole] = useState<'admin' | 'staff' | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const load = async (s: Session | null) => {
      setSession(s)
      if (!s) { setRole(null); setLoading(false); return }
      const { data } = await supabase.from('user_roles').select('role').eq('user_id', s.user.id)
      const roles = (data ?? []).map((r) => r.role as string)
      setRole(roles.includes('admin') ? 'admin' : roles.includes('staff') ? 'staff' : null)
      setLoading(false)
    }
    supabase.auth.getSession().then(({ data }) => load(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { void load(s) })
    return () => sub.subscription.unsubscribe()
  }, [])

  return { session, role, loading }
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-display text-3xl font-semibold text-emerald-900">{title}</h1>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span><span className="font-medium text-ink">{label}</span>{hint && <span className="block text-xs text-ink/55">{hint}</span>}</span>
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 shrink-0 rounded-full transition ${checked ? 'bg-emerald-700' : 'bg-ink/20'}`}>
        <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </button>
    </label>
  )
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-ink/55">{hint}</p>}
    </div>
  )
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)
  useEffect(() => { if (msg) { const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t) } }, [msg])
  const node = msg ? (
    <div className={`fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-full px-5 py-3 text-sm font-medium text-white shadow-lg ${msg.error ? 'bg-chilli' : 'bg-emerald-800'}`} role="status">{msg.text}</div>
  ) : null
  return {
    node,
    ok: (text: string) => setMsg({ text }),
    fail: (e: unknown) => setMsg({ text: e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : 'Something went wrong', error: true }),
  }
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/50 p-2 sm:p-6" onClick={onClose}>
      <div className={`my-4 w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-2xl bg-cream-50 shadow-2xl`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between border-b border-emerald-900/10 p-4">
          <h2 className="font-display text-2xl font-semibold text-emerald-900">{title}</h2>
          <button onClick={onClose} className="rounded-full px-3 py-1 text-2xl leading-none text-ink/60 hover:bg-ink/5" aria-label="Close">×</button>
        </div>
        <div className="p-4 sm:p-6">{children}</div>
      </div>
    </div>
  )
}

export const statusColour: Record<string, string> = {
  pending_approval: 'bg-gold-400 text-emerald-950',
  info_requested: 'bg-amber-100 text-amber-800',
  awaiting_deposit: 'bg-sky-100 text-sky-800',
  confirmed: 'bg-emerald-600 text-white',
  declined: 'bg-ink/10 text-ink/60',
  cancellation_requested: 'bg-red-100 text-red-700',
  refund_pending: 'bg-red-100 text-red-700',
  new: 'bg-gold-400 text-emerald-950',
  accepted: 'bg-sky-100 text-sky-800',
  preparing: 'bg-orange-100 text-orange-800',
  ready_for_collection: 'bg-emerald-100 text-emerald-800',
  out_for_delivery: 'bg-indigo-100 text-indigo-800',
  completed: 'bg-ink/10 text-ink/70',
  cancelled: 'bg-red-100 text-red-700',
  refunded: 'bg-red-100 text-red-700',
}
