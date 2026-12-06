// Office Lunch data access. All reads and writes go to the ol_ tables and functions from the approved Stage 3a design.
// Until Stage 3a is approved and run, those don't exist on the shared database: every call then reports
// `notInstalled` and the screens say so plainly instead of failing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { addDays } from './logic'
import type {
  OlDateMealStatus, OlDateOverride, OlDayDish, OlDayMeal, OlMealType, OlPostcode, OlSettings, OlTemplate, OlWindow, OlZone, PublicMenu, PublicSettings,
} from './types'

export class NotInstalledError extends Error {
  constructor() { super('The Office Lunch database has not been installed yet (Stage 3a is awaiting approval).') }
}

/** PostgREST / Postgres codes meaning "that table or function doesn't exist". */
export function isNotInstalled(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return ['42P01', '42883', 'PGRST202', 'PGRST205', 'PGRST106'].includes(error.code ?? '')
    || /could not find the (table|function)|does not exist|schema cache/i.test(error.message ?? '')
}

function check<T>(res: { data: T | null; error: { code?: string; message: string } | null }): T {
  if (res.error) throw isNotInstalled(res.error) ? new NotInstalledError() : new Error(friendly(res.error.message))
  return res.data as T
}

/** Turns the database's OL_CODE: messages into plain sentences. */
export function friendly(message: string): string {
  const m = message.match(/OL_[A-Z_]+:\s*(.*)$/)
  if (m) return m[1]
  if (/row-level security|permission denied/i.test(message)) return 'Only an administrator can make this change.'
  return message
}

export interface AdminData {
  settings: OlSettings
  mealTypes: OlMealType[]
  templates: OlTemplate[]
  meals: OlDayMeal[]
  dishes: OlDayDish[]
}

export async function loadAdminData(): Promise<AdminData> {
  const [s, t, tp, m, d] = await Promise.all([
    supabase.from('ol_settings').select('*').eq('id', 1).maybeSingle(),
    supabase.from('ol_meal_types').select('*').order('sort_order'),
    supabase.from('ol_day_templates').select('*').order('week', { nullsFirst: false }).order('weekday'),
    supabase.from('ol_day_meals').select('*'),
    supabase.from('ol_day_dishes').select('*'),
  ])
  const settings = check(s) as OlSettings | null
  if (!settings) throw new NotInstalledError()
  return { settings, mealTypes: check(t) ?? [], templates: check(tp) ?? [], meals: check(m) ?? [], dishes: check(d) ?? [] }
}

export async function loadCalendar(from: string, to: string) {
  const [o, s] = await Promise.all([
    supabase.from('ol_date_overrides').select('*').gte('service_date', from).lte('service_date', to),
    supabase.from('ol_date_meal_status').select('*').gte('service_date', from).lte('service_date', to),
  ])
  return { overrides: (check(o) ?? []) as OlDateOverride[], status: (check(s) ?? []) as OlDateMealStatus[] }
}

export async function loadDeliveryData() {
  const [z, p, w] = await Promise.all([
    supabase.from('ol_delivery_zones').select('*').order('sort_order').order('name'),
    supabase.from('ol_delivery_postcodes').select('*').order('district'),
    supabase.from('ol_time_windows').select('*').order('kind').order('start_time'),
  ])
  return { zones: (check(z) ?? []) as OlZone[], postcodes: (check(p) ?? []) as OlPostcode[], windows: (check(w) ?? []) as OlWindow[] }
}

/** Single-row writes. `table` is limited to Office Lunch tables. */
type OlTable = 'ol_settings' | 'ol_meal_types' | 'ol_day_templates' | 'ol_day_meals' | 'ol_day_dishes' | 'ol_date_overrides' | 'ol_date_meal_status' | 'ol_delivery_zones' | 'ol_delivery_postcodes' | 'ol_time_windows'

export async function olInsert<T>(table: OlTable, row: Record<string, unknown>): Promise<T> {
  return check(await supabase.from(table).insert(row).select().single()) as T
}
export async function olUpdate<T>(table: OlTable, match: Record<string, unknown>, patch: Record<string, unknown>): Promise<T> {
  let q = supabase.from(table).update(patch)
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v as string)
  return check(await q.select().single()) as T
}
export async function olUpsert(table: OlTable, row: Record<string, unknown>, onConflict: string) {
  return check(await supabase.from(table).upsert(row, { onConflict }).select())
}
export async function olDelete(table: OlTable, match: Record<string, unknown>) {
  let q = supabase.from(table).delete()
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v as string)
  check(await q)
}

/** What's still missing before publishing, worked out by the database (same as the editor's checklist). */
export async function menuReady(templateId: string): Promise<string | null> {
  return check(await supabase.rpc('ol_menu_ready', { _template: templateId })) as string | null
}

// ---------- Customer-facing (public) ----------

export async function loadPublic(from: string): Promise<{ settings: PublicSettings; menu: PublicMenu }> {
  const s = await supabase.rpc('ol_public_settings')
  const settings = check(s) as PublicSettings
  if (!settings?.available) return { settings, menu: { available: false, days: [] } }
  const m = await supabase.rpc('ol_public_menu', { _from: from, _to: addDays(from, Math.min(settings.days_ahead, 31)) })
  return { settings, menu: check(m) as PublicMenu }
}

// ---------- Allergens and links to existing data (read-only) ----------

export async function loadAllergenNames(): Promise<string[]> {
  const { data } = await supabase.from('allergens').select('name, sort_order').order('sort_order')
  return (data ?? []).map((a) => a.name as string)
}
export async function loadMenuItemOptions(): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from('menu_items').select('id, name').order('name')
  return (data ?? []) as { id: string; name: string }[]
}
export async function loadCostingRecipes(): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from('recipes').select('id, name').order('name')
  return (data ?? []) as { id: string; name: string }[]
}

/** Load hook with a not-installed state. Reloads when any value in `deps` changes. */
export function useOlLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notInstalled, setNotInstalled] = useState(false)
  const [loading, setLoading] = useState(true)
  const loadRef = useRef(load)
  loadRef.current = load
  const key = JSON.stringify(deps)
  const reload = useCallback(async () => {
    setLoading(true)
    try { setData(await loadRef.current()); setError(null); setNotInstalled(false) } catch (e) {
      if (e instanceof NotInstalledError) setNotInstalled(true); else setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(false)
  }, [key])
  useEffect(() => { void reload() }, [reload])
  return { data, error, notInstalled, loading, reload, setData }
}
