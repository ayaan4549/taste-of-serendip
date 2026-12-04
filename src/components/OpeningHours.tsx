import { useOpeningHours } from '@/lib/data'
import { DAY_NAMES } from '@/lib/types'

export function OpeningHoursList({ dark = false }: { dark?: boolean }) {
  const { data } = useOpeningHours()
  if (!data) return null
  const allClosed = data.every((d) => d.is_closed)
  if (allClosed) return <p className={`text-sm ${dark ? 'text-cream-200/80' : 'text-ink/70'}`}>Opening hours coming soon.</p>
  const order = [1, 2, 3, 4, 5, 6, 0]
  return (
    <ul className={`space-y-1 text-sm ${dark ? 'text-cream-200/85' : 'text-ink/80'}`}>
      {order.map((d) => {
        const h = data.find((x) => x.day_of_week === d)
        return (
          <li key={d} className="flex justify-between gap-4">
            <span>{DAY_NAMES[d]}</span>
            <span>{!h || h.is_closed ? 'Closed' : `${h.opens_at?.slice(0, 5)} – ${h.closes_at?.slice(0, 5)}`}</span>
          </li>
        )
      })}
    </ul>
  )
}
