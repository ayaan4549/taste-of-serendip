export const gbp = (pence: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(pence / 100)

export const priceLabel = (pence: number | null | undefined) =>
  pence === null || pence === undefined ? 'Price to be confirmed' : gbp(pence)

export const formatDate = (iso: string) =>
  new Date(iso + (iso.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short',
  })

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const toPence = (pounds: string): number | null => {
  const t = pounds.trim()
  if (t === '') return null
  const n = Number(t.replace(/[£,]/g, ''))
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}

export const toPounds = (pence: number | null | undefined) =>
  pence === null || pence === undefined ? '' : (pence / 100).toFixed(2)

export const whatsappLink = (number: string | null | undefined, text: string) => {
  if (!number) return null
  const digits = number.replace(/[^\d]/g, '').replace(/^0/, '44')
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

export const londonToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
