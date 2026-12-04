import { useEffect, useState, useCallback } from 'react'
import { supabase } from './supabase'
import type { Allergen, Category, MenuItem, OpeningHour, Settings } from './types'

// Small in-memory cache so public data loads once per visit.
const cache = new Map<string, unknown>()

function useCached<T>(key: string, loader: () => Promise<T>) {
  const [data, setData] = useState<T | undefined>(cache.get(key) as T | undefined)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!cache.has(key))

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const d = await loader()
      cache.set(key, d)
      setData(d)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load data')
    } finally {
      setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    if (!cache.has(key)) void reload()
  }, [key, reload])

  return { data, error, loading, reload }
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
