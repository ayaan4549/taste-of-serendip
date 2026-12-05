import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { MessageCircle, X } from 'lucide-react'
import { useSettings } from '@/lib/data'
import { whatsappLink } from '@/lib/format'

const OPTIONS = [
  { label: 'Ask about the menu', text: 'Hi Taste of Serendip, I have a question about your menu.' },
  { label: 'Ask about allergens', text: 'Hi Taste of Serendip, I have a question about allergens in one of your dishes.' },
  { label: 'Contact the kitchen', text: 'Hi Taste of Serendip, ' },
]

export function WhatsAppButton() {
  const { data: s } = useSettings()
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  // Hidden at checkout on phones, where the floating button would cover form fields
  if (!s?.whatsapp_number) return null
  const hideOnMobile = pathname.startsWith('/checkout')
  return (
    <div className={`fixed bottom-4 right-4 z-30 flex-col items-end gap-2 no-print ${hideOnMobile ? 'hidden md:flex' : 'flex'}`}>
      {open && (
        <div className="card w-64 p-3 animate-fade-up">
          <p className="mb-2 px-1 text-sm font-semibold text-emerald-900">Chat with us on WhatsApp</p>
          {OPTIONS.map((o) => (
            <a key={o.label} href={whatsappLink(s.whatsapp_number, o.text)!} target="_blank" rel="noopener noreferrer"
              className="block rounded-lg px-3 py-2.5 text-sm text-ink/80 hover:bg-emerald-800/5">{o.label}</a>
          ))}
          <p className="mt-1 px-1 text-[11px] text-ink/50">To order, please use our website checkout.</p>
        </div>
      )}
      <button onClick={() => setOpen(!open)} aria-label="Contact us on WhatsApp" aria-expanded={open}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-105">
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-7 w-7" />}
      </button>
    </div>
  )
}
