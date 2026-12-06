import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react'
import { useCart, lineTotal, cartSubtotal, choicesText } from '@/store/cart'
import { gbp } from '@/lib/format'

export function CartDrawer() {
  const { lines, isOpen, close, setQuantity, remove } = useCart()
  const navigate = useNavigate()

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, close])

  if (!isOpen) return null
  const subtotal = cartSubtotal(lines)

  return (
    <div className="fixed inset-0 z-50 no-print" role="dialog" aria-modal="true" aria-label="Your basket">
      <div className="absolute inset-0 bg-ink/40" onClick={close} />
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-cream-50 shadow-2xl animate-fade-up">
        <div className="flex items-center justify-between border-b border-emerald-900/10 p-5">
          <h2 className="font-display text-2xl font-semibold text-emerald-900">Your basket</h2>
          <button onClick={close} className="rounded-full p-2 hover:bg-emerald-800/5" aria-label="Close basket"><X className="h-5 w-5" /></button>
        </div>
        {lines.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <ShoppingBag className="h-12 w-12 text-gold-500" />
            <p className="mt-4 text-ink/70">Your basket is empty.</p>
            <Link to="/order" onClick={close} className="btn-primary mt-6">Browse the menu</Link>
          </div>
        ) : (
          <>
            <ul className="flex-1 divide-y divide-emerald-900/10 overflow-y-auto px-5">
              {lines.map((l) => (
                <li key={l.key} className="py-4">
                  <div className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-emerald-900">{l.name}</p>
                      {l.variant_name && <p className="text-sm text-ink/60">{l.variant_name}</p>}
                      {l.choices?.length ? <p className="text-sm text-emerald-900/80">{choicesText(l.choices)}</p> : null}
                      {l.extras.length > 0 && <p className="text-sm text-ink/60">+ {l.extras.map((e) => `${e.name}${e.quantity > 1 ? ` ×${e.quantity}` : ''}`).join(', ')}</p>}
                      {l.special_instructions && <p className="text-sm italic text-ink/55">“{l.special_instructions}”</p>}
                    </div>
                    <p className="shrink-0 font-medium">{gbp(lineTotal(l))}</p>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button onClick={() => setQuantity(l.key, l.quantity - 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-900/20" aria-label={`Decrease ${l.name}`}><Minus className="h-3.5 w-3.5" /></button>
                      <span className="min-w-6 text-center text-sm font-semibold">{l.quantity}{l.quantity_unit === 'people' ? <span className="block text-[10px] font-normal text-ink/55">people</span> : null}</span>
                      <button onClick={() => setQuantity(l.key, l.quantity + 1)} className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-900/20" aria-label={`Increase ${l.name}`}><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                    <button onClick={() => remove(l.key)} className="flex items-center gap-1 text-sm text-ink/55 hover:text-chilli"><Trash2 className="h-4 w-4" /> Remove</button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-emerald-900/10 p-5">
              <div className="flex justify-between text-lg font-semibold text-emerald-900"><span>Subtotal</span><span>{gbp(subtotal)}</span></div>
              <p className="mt-1 text-xs text-ink/55">Delivery charges and discounts are shown at checkout. Final prices are confirmed securely before payment.</p>
              <button onClick={() => { close(); navigate('/checkout') }} className="btn-primary mt-4 w-full">Go to checkout</button>
              <button onClick={close} className="btn-ghost mt-2 w-full">Continue browsing</button>
            </div>
          </>
        )}
      </aside>
    </div>
  )
}
