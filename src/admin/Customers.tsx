import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Search } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { formatDate, formatDateTime, gbp } from '@/lib/format'
import { PAYMENT_LABELS, STATUS_LABELS, type OrderStatus, type PaymentStatus } from '@/lib/types'
import { Modal, PageHeader, statusColour } from './shared'

interface Customer {
  email: string; name: string; phone: string; orders: number; paid_orders: number; total_spent_pence: number
  first_order_at: string; last_order_at: string; marketing_consent: boolean; newsletter: boolean
}

export default function Customers() {
  const [rows, setRows] = useState<Customer[]>([])
  const [q, setQ] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [open, setOpen] = useState<Customer | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const { data, error } = await supabase.rpc('admin_customers', { _search: q.trim() || null })
    setError(error?.message ?? null)
    setRows((data ?? []) as Customer[])
    setLoading(false)
  }, [q])
  useEffect(() => { const t = setTimeout(load, 300); return () => clearTimeout(t) }, [load])

  function exportCsv(consentOnly: boolean) {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const list = consentOnly ? rows.filter((r) => r.marketing_consent || r.newsletter) : rows
    const csv = ['Name,Email,Phone,Orders,Completed orders,Total spent (GBP),First order,Last order,Marketing consent,Newsletter',
      ...list.map((r) => [r.name, r.email, r.phone, r.orders, r.paid_orders, (Number(r.total_spent_pence) / 100).toFixed(2), r.first_order_at.slice(0, 10), r.last_order_at.slice(0, 10), r.marketing_consent ? 'Yes' : 'No', r.newsletter ? 'Yes' : 'No'].map(esc).join(','))].join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = consentOnly ? 'customers-marketing-consent.csv' : 'customers.csv'; a.click()
  }

  return (
    <div>
      <PageHeader title="Customers">
        <button onClick={() => exportCsv(false)} disabled={!rows.length} className="btn-outline"><Download className="h-4 w-4" /> Export all</button>
        <button onClick={() => exportCsv(true)} disabled={!rows.length} className="btn-outline"><Download className="h-4 w-4" /> Export marketing list</button>
      </PageHeader>
      <p className="mb-4 max-w-3xl text-sm text-ink/60">Customers are built from orders (guest checkout, grouped by email). Only contact customers for marketing if they ticked the marketing box or joined the newsletter. Customer details are private and only visible to administrators.</p>
      <div className="relative mb-4 max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" className="input pl-9" /></div>
      {error && <p className="mb-4 text-chilli">{error}</p>}
      {loading ? <p className="text-ink/60">Loading…</p> : !rows.length ? <p className="card p-6 text-ink/60">{q ? 'No customers match your search.' : 'No customers yet. They appear here after their first order.'}</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-emerald-900/10 text-left text-xs uppercase tracking-wide text-ink/50">
              <tr><th className="p-3">Customer</th><th className="p-3">Phone</th><th className="p-3">Orders</th><th className="p-3">Spent</th><th className="p-3">Last order</th><th className="p-3">Marketing</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.email} onClick={() => setOpen(r)} className="cursor-pointer border-b border-emerald-900/5 hover:bg-cream-100">
                  <td className="p-3"><p className="font-medium text-emerald-800 underline">{r.name}</p><p className="break-all text-xs text-ink/55">{r.email}</p></td>
                  <td className="p-3">{r.phone}</td>
                  <td className="p-3">{r.paid_orders}{r.orders !== r.paid_orders && <span className="text-xs text-ink/50"> ({r.orders} incl. unpaid)</span>}</td>
                  <td className="p-3">{gbp(Number(r.total_spent_pence))}</td>
                  <td className="p-3">{formatDate(r.last_order_at.slice(0, 10))}</td>
                  <td className="p-3 text-xs">{r.marketing_consent || r.newsletter ? <span className="chip bg-emerald-100 text-emerald-800">{[r.marketing_consent && 'Consented', r.newsletter && 'Newsletter'].filter(Boolean).join(' · ')}</span> : <span className="text-ink/45">No</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <CustomerOrders c={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function CustomerOrders({ c, onClose }: { c: Customer; onClose: () => void }) {
  const [orders, setOrders] = useState<{ id: string; order_number: string; created_at: string; fulfilment: string; total_pence: number; status: OrderStatus; payment_status: PaymentStatus }[]>([])
  useEffect(() => {
    supabase.from('orders').select('id, order_number, created_at, fulfilment, total_pence, status, payment_status').eq('customer_email', c.email).order('created_at', { ascending: false }).limit(100)
      .then(({ data }) => setOrders((data ?? []) as typeof orders))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.email])
  return (
    <Modal title={c.name} onClose={onClose} wide>
      <div className="mb-4 grid gap-1 text-sm">
        <p><a href={`mailto:${c.email}`} className="text-emerald-800 underline">{c.email}</a> · <a href={`tel:${c.phone}`} className="text-emerald-800 underline">{c.phone}</a></p>
        <p className="text-ink/60">Customer since {formatDate(c.first_order_at.slice(0, 10))} · {gbp(Number(c.total_spent_pence))} spent on completed orders</p>
      </div>
      <ul className="divide-y divide-emerald-900/10">
        {orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            <span><Link to={`/admin/orders/${o.id}`} className="font-semibold text-emerald-800 underline">{o.order_number}</Link> <span className="text-ink/55">· {formatDateTime(o.created_at)} · <span className="capitalize">{o.fulfilment}</span></span></span>
            <span className="flex items-center gap-2">{gbp(o.total_pence)} <span className="text-xs text-ink/55">{PAYMENT_LABELS[o.payment_status]}</span><span className={`chip ${statusColour[o.status]}`}>{STATUS_LABELS[o.status]}</span></span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}
