import { useState, type FormEvent } from 'react'
import { supabase } from '@/lib/supabase'

const CONSENT = 'I agree to receive occasional emails from Taste of Serendip about new dishes and offers. I can unsubscribe at any time.'

export function NewsletterForm({ dark = false }: { dark?: boolean }) {
  const [email, setEmail] = useState('')
  const [consent, setConsent] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle')
  const [msg, setMsg] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!consent) { setState('error'); setMsg('Please tick the box to confirm you want to receive emails.'); return }
    setState('busy')
    const { error } = await supabase.from('newsletter_subscribers').insert({ email: email.trim().toLowerCase(), consent_text: CONSENT })
    if (error && error.code !== '23505') { setState('error'); setMsg('Please enter a valid email address.'); return }
    setState('done')
  }

  if (state === 'done') return <p className={`text-sm ${dark ? 'text-gold-300' : 'text-emerald-800'}`}>Thank you, you're on the list.</p>

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex gap-2">
        <label htmlFor="nl-email" className="sr-only">Email address</label>
        <input id="nl-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Your email" className="input min-w-0 flex-1" />
        <button className="btn-gold shrink-0" disabled={state === 'busy'}>Join</button>
      </div>
      <label className={`flex items-start gap-2 text-xs ${dark ? 'text-cream-200/75' : 'text-ink/60'}`}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
        <span>{CONSENT}</span>
      </label>
      {state === 'error' && <p className="text-xs text-red-300">{msg}</p>}
    </form>
  )
}
