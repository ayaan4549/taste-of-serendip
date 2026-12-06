import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { Allergen, Category, FeastConfig, FeastGroup, MenuItem, OpeningHour, Settings, WeekendDate } from './types'

// Small in-memory cache so public data loads once per visit.
const cache = new Map<string, unknown>()

function useCached<T>(key: string, loader: () => Promise<T>) {
  // Data is read from the shared cache for the CURRENT key, so switching pages (e.g. Privacy → Terms)
  // never shows the previous page's content.
  const [, bump] = useState(0)
  const [loadingKey, setLoadingKey] = useState<string | null>(null)
  const [error, setError] = useState<{ key: string; message: string } | null>(null)
  const last = useRef<{ key: string; data: T } | null>(null)

  const reload = useCallback(async () => {
    setLoadingKey(key)
    try {
      cache.set(key, await loader())
      setError(null)
    } catch (e) {
      setError({ key, message: e instanceof Error ? e.message : 'Could not load data' })
    } finally {
      setLoadingKey((k) => (k === key ? null : k))
      bump((v) => v + 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!cache.has(key)) void reload()
  }, [key, reload])

  const cached = cache.has(key)
  const data = cached ? (cache.get(key) as T) : last.current?.key === key ? last.current.data : undefined
  if (cached) last.current = { key, data: data as T }
  const err = error?.key === key ? error.message : null
  return { data, error: err, loading: loadingKey === key || (!cached && data === undefined && !err), reload }
}

export const invalidate = (key?: string) => (key ? cache.delete(key) : cache.clear())

export function useSettings() {
  return useCached<Settings>('settings', async () => {
    const { data, error } = await supabase.from('restaurant_settings').select('*').eq('id', 1).single()
    if (error) throw error
    return data as Settings
  })
}

export function useMenu() {
  return useCached<{ categories: Category[]; items: MenuItem[]; allergens: Allergen[] }>('menu', async () => {
    const [c, i, a] = await Promise.all([
      supabase.from('categories').select('*').eq('is_active', true).order('sort_order'),
      supabase
        .from('menu_items')
        .select('*, item_variants(*), item_extras(*), item_allergens(*, allergens(name))')
        .eq('hidden_from_menu', false)
        .order('sort_order'),
      supabase.from('allergens').select('*').order('sort_order'),
    ])
    if (c.error) throw c.error
    if (i.error) throw i.error
    if (a.error) throw a.error
    const items = (i.data as MenuItem[]).map((m) => ({
      ...m,
      item_variants: [...m.item_variants].sort((x, y) => x.sort_order - y.sort_order),
      item_extras: [...m.item_extras].sort((x, y) => x.sort_order - y.sort_order),
    }))
    return { categories: c.data as Category[], items, allergens: a.data as Allergen[] }
  })
}

export function useOpeningHours() {
  return useCached<OpeningHour[]>('hours', async () => {
    const { data, error } = await supabase.from('opening_hours').select('*').order('day_of_week')
    if (error) throw error
    return data as OpeningHour[]
  })
}

export function usePage(slug: string) {
  return useCached<{ title: string; body: string; updated_at: string } | null>(`page:${slug}`, async () => {
    const { data, error } = await supabase.from('site_pages').select('title, body, updated_at').eq('slug', slug).maybeSingle()
    if (error) throw error
    return data
  })
}

export function useReviews() {
  return useCached<{ id: string; customer_name: string; rating: number; body: string; source: string | null }[]>('reviews', async () => {
    const { data, error } = await supabase.from('reviews').select('id, customer_name, rating, body, source').eq('is_published', true).order('created_at', { ascending: false }).limit(6)
    if (error) throw error
    return data ?? []
  })
}

export function useSiteContent() {
  return useCached<Record<string, string>>('content', async () => {
    const { data, error } = await supabase.from('site_content').select('key, value')
    if (error) throw error
    return Object.fromEntries((data ?? []).map((r) => [r.key, r.value]))
  })
}

export function useFaqs() {
  return useCached<{ id: string; question: string; answer: string }[]>('faqs', async () => {
    const { data, error } = await supabase.from('faqs').select('id, question, answer').eq('is_published', true).order('sort_order')
    if (error) throw error
    return data ?? []
  })
}

/** Upcoming dates for published weekend set menus, with cut-off and remaining capacity. */
export function useWeekendDates() {
  return useCached<{ menuIds: string[]; dates: WeekendDate[]; sides: Record<string, string[]> }>('weekend', async () => {
    const [m, d] = await Promise.all([
      supabase.from('weekend_menus').select('menu_item_id, sides').eq('is_published', true),
      supabase.rpc('weekend_menu_status', { _days: 31 }),
    ])
    if (m.error) throw m.error
    if (d.error) throw d.error
    return {
      menuIds: (m.data ?? []).map((r) => r.menu_item_id as string),
      dates: (d.data ?? []) as WeekendDate[],
      sides: Object.fromEntries((m.data ?? []).map((r) => [r.menu_item_id as string, (r.sides ?? []) as string[]])),
    }
  })
}

/** Choice groups and pricing for published weekend feasts. Fails soft: no choices if unavailable. */
export function useFeastConfigs() {
  return useCached<Record<string, FeastConfig>>('feast', async () => {
    const [w, g] = await Promise.all([
      supabase.from('weekend_menus').select('*').eq('is_published', true),
      supabase.from('feast_choice_groups').select('*, feast_choice_options(*)').eq('is_active', true).order('sort_order'),
    ])
    if (w.error || g.error) return {}
    const groups = (g.data ?? []) as FeastGroup[]
    return Object.fromEntries((w.data ?? []).map((r) => [r.menu_item_id as string, {
      menu_item_id: r.menu_item_id as string,
      pricing_mode: (r.pricing_mode ?? 'per_feast') as FeastConfig['pricing_mode'],
      price_per_person_pence: (r.price_per_person_pence ?? null) as number | null,
      min_people: (r.min_people ?? null) as number | null,
      max_people: (r.max_people ?? null) as number | null,
      max_per_order: (r.max_per_order ?? null) as number | null,
      halal_confirmed: !!r.halal_confirmed_at,
      fixed_includes: Array.isArray(r.fixed_includes) && r.fixed_includes.length ? (r.fixed_includes as string[]) : null,
      groups: groups.filter((x) => x.menu_item_id === r.menu_item_id),
    } satisfies FeastConfig]))
  })
}

export interface SetMenuAvailability {
  isSetMenu: boolean
  next: WeekendDate | null   // next date that can still be ordered
  soldOut: boolean           // set menu with no orderable dates in the next month
  reason: string | null
}

export function setMenuAvailability(item: MenuItem, w: { menuIds: string[]; dates: WeekendDate[] } | undefined): SetMenuAvailability {
  if (!w || !w.menuIds.includes(item.id)) return { isSetMenu: false, next: null, soldOut: false, reason: null }
  const rows = w.dates.filter((d) => d.menu_item_id === item.id)
  const next = rows.find((d) => d.is_open) ?? null
  let reason: string | null = null
  if (!next) {
    if (!rows.length) reason = 'Not available to order at the moment'
    else if (rows.every((r) => r.reason === 'closed')) reason = 'Orders have closed for the coming dates'
    else reason = 'Sold out for the coming weekends'
  }
  return { isSetMenu: true, next, soldOut: !next, reason }
}

/** Lowest orderable price for a dish, or null if not yet confirmed. */
export function fromPrice(item: MenuItem): number | null {
  const v = item.item_variants.filter((x) => x.is_available)
  if (v.length) {
    const prices = v.map((x) => x.price_pence ?? item.base_price_pence).filter((p): p is number => p !== null)
    return prices.length === v.length ? Math.min(...prices) : null
  }
  return item.base_price_pence
}

export function isOrderable(item: MenuItem): boolean {
  return item.is_available && fromPrice(item) !== null
}
