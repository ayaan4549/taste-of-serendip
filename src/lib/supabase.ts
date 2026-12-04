import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

if (!url || !key) {
  // eslint-disable-next-line no-console
  console.error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY. See .env.example')
}

// Only the public (publishable) key is ever used in the browser. Secret keys live in Supabase Edge Function secrets.
export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
})

export const FUNCTIONS_URL = `${url}/functions/v1`

/** Call one of our edge functions and return its JSON, throwing a friendly Error on failure. */
export async function callFunction<T>(name: string, body: unknown, withAuth = false): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: key }
  if (withAuth) {
    const { data } = await supabase.auth.getSession()
    if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`
  }
  let res: Response
  try {
    res = await fetch(`${FUNCTIONS_URL}/${name}`, { method: 'POST', headers, body: JSON.stringify(body) })
  } catch {
    throw new ApiError('We could not connect. Please check your internet connection and try again.', 'NETWORK')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', data.code)
  return data as T
}

export class ApiError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}
