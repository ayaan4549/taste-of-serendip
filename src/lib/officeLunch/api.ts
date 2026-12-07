// Office Lunch data access. All reads and writes go to the ol_ tables and functions from the approved Stage 3a design.
// Until Stage 3a is approved and run, those don't exist on the shared database: every call then reports
// `notInstalled` and the screens say so plainly instead of failing.
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { addDays } from './logic'
import type { ReportOrder, SalesOrder } from './reports'
import { callFunction } from '@/lib/supabase'
import type {
  OlDateDishStatus, OlDateMealStatus, OlDateOverride, OlDayDish, OlDayMeal, OlMealType, OlPostcode, OlSettings, OlTemplate, OlWindow, OlZone, PublicMenu, PublicSettings,
} from './types'

export class NotInstalledError extends Error {
  constructor() { super('The Office Lunch database has not been installed yet (Stage 3a is awaiting approval).') }
}

/** PostgREST / Postgres codes meaning "that table or function doesn't exist". */
export function isNotInstalled(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return ['42P01', '42883', 'PGRST200', 'PGRST202', 'PGRST205', 'PGRST106'].includes(error.code ?? '')
    || /could not find the (table|function)|could not find a relationship|does not exist|schema cache/i.test(error.message ?? '')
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
  if (/order copies cannot be changed/i.test(message)) return 'Past orders were placed from this menu, so it can\'t be deleted (their records must stay intact). Unpublish it, or move it out of the rotation, instead.'
  if (/ol_date_overrides.*foreign key|foreign key.*ol_date_overrides|violates foreign key constraint "ol_date_overrides/i.test(message)) return 'This menu is set for particular dates in Calendar & Overrides. Remove it from those dates first.'
  return message
}

export interface AdminData {
  settings: OlSettings
  mealTypes: OlMealType[]
  templates: OlTemplate[]
  meals: OlDayMeal[]
  dishes: OlDayDish[]
  /** True once the menu catalogue add-on (photos per dish, dish availability, move/reorder) is installed. */
  addon: boolean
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
  const addon = await addonInstalled()
  return { settings, mealTypes: check(t) ?? [], templates: check(tp) ?? [], meals: check(m) ?? [], dishes: check(d) ?? [], addon }
}

/** The add-on creates ol_date_dish_status; its absence means Stage 3a alone is installed. */
export async function addonInstalled(): Promise<boolean> {
  const { error } = await supabase.from('ol_date_dish_status').select('service_date').limit(1)
  return !error
}

export async function loadCalendar(from: string, to: string) {
  const [o, s, ds] = await Promise.all([
    supabase.from('ol_date_overrides').select('*').gte('service_date', from).lte('service_date', to),
    supabase.from('ol_date_meal_status').select('*').gte('service_date', from).lte('service_date', to),
    supabase.from('ol_date_dish_status').select('*').gte('service_date', from).lte('service_date', to),
  ])
  // Dish availability needs the add-on; without it the calendar works as before.
  return { overrides: (check(o) ?? []) as OlDateOverride[], status: (check(s) ?? []) as OlDateMealStatus[], dishStatus: (ds.error ? [] : ds.data ?? []) as OlDateDishStatus[], addon: !ds.error }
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
type OlTable = 'ol_settings' | 'ol_meal_types' | 'ol_day_templates' | 'ol_day_meals' | 'ol_day_dishes' | 'ol_date_overrides' | 'ol_date_meal_status' | 'ol_date_dish_status' | 'ol_delivery_zones' | 'ol_delivery_postcodes' | 'ol_time_windows'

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

// ---------- Orders and reports (staff) ----------
const ORDER_COLS = `id, order_number, status, payment_status, is_test, fulfilment, scheduled_date, slot_start, slot_end, customer_name, customer_phone, customer_email,
  address_line1, address_line2, city, postcode, delivery_instructions, order_notes, total_pence, amount_paid_pence, delivery_fee_pence,
  ol_checkout_days(payment_choice, ol_checkouts(reference, business_name, collection_notes)),
  ol_order_meals(meal_type, meal_name, main_dish_name, main_portion, menu_title, rotation_week, sides, allergens, quantity, unit_price_pence, line_total_pence, ol_order_diners(seat_no, diner_name))`
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null)

export async function loadDayOrders(date: string): Promise<ReportOrder[]> {
  const rows = check(await supabase.from('orders').select(ORDER_COLS).eq('order_type', 'office_lunch').eq('scheduled_date', date).order('slot_start')) as any[]
  return (rows ?? []).map((r) => {
    const day = one(r.ol_checkout_days) as any
    const c = one(day?.ol_checkouts) as any
    return { ...r, checkout: day ? { reference: c?.reference ?? '', business_name: c?.business_name ?? null, collection_notes: c?.collection_notes ?? null, payment_choice: day.payment_choice } : null, meals: r.ol_order_meals ?? [] } as ReportOrder
  })
}

export async function loadSales(from: string, to: string): Promise<SalesOrder[]> {
  const rows = check(await supabase.from('orders').select('id, scheduled_date, status, is_test, total_pence, delivery_fee_pence, amount_paid_pence, ol_order_meals(meal_type, meal_name, quantity, line_total_pence), payments(amount_pence, status, kind)')
    .eq('order_type', 'office_lunch').gte('scheduled_date', from).lte('scheduled_date', to)) as any[]
  return (rows ?? []).map((r) => ({ ...r, meals: r.ol_order_meals ?? [], payments: r.payments ?? [] }))
}

// ---------- Checkout (office-lunch server function) ----------
export const officeLunchCall = <T,>(body: Record<string, unknown>) => callFunction<T>('office-lunch', body, true)

// ---------------- Menu catalogue add-on ----------------
async function olRpc(fn: string, args: Record<string, unknown>): Promise<void> {
  const { error } = await supabase.rpc(fn, args)
  if (error) throw isNotInstalled(error) ? new Error('This needs the menu catalogue database add-on, which hasn\'t been installed yet.') : new Error(friendly(error.message))
}
/** Move a menu to a rotation slot (swapping with any menu already there), or out of the rotation (week null). */
export const moveMenu = (template: string, week: number | null, weekday: number | null) => olRpc('ol_move_menu', { _template: template, _week: week, _weekday: weekday })
/** Swap the display order of vegetable dish 1 and 2; approvals are kept. */
export const swapVegetables = (template: string) => olRpc('ol_swap_vegetables', { _template: template })

export interface AuditEntry { id: number; actor_email: string | null; action: string; table_name: string; record_id: string | null; changes: Record<string, unknown> | null; created_at: string }
export const OL_AUDIT_TABLES = ['ol_settings', 'ol_meal_types', 'ol_day_templates', 'ol_day_meals', 'ol_day_dishes', 'ol_date_overrides', 'ol_date_meal_status', 'ol_date_dish_status', 'ol_delivery_zones', 'ol_time_windows']
/** Office Lunch changes from the existing admin audit log, newest first. With a menu id, only that menu and its dishes. */
export async function loadOlHistory(opts: { template?: { id: string; itemIds: string[] }; table?: string; limit?: number } = {}): Promise<AuditEntry[]> {
  let q = supabase.from('admin_audit_log').select('id, actor_email, action, table_name, record_id, changes, created_at').order('created_at', { ascending: false }).limit(opts.limit ?? 200)
  if (opts.template) {
    const ids = [opts.template.id, ...opts.template.itemIds].map((x) => `"${x}"`).join(',')
    q = q.in('table_name', ['ol_day_templates', 'ol_day_meals', 'ol_day_dishes']).or(`record_id.in.(${ids}),changes->>template_id.eq.${opts.template.id}`)
  } else q = q.in('table_name', opts.table ? [opts.table] : OL_AUDIT_TABLES)
  return (check(await q) ?? []) as AuditEntry[]
}
/** Side dishes marked unavailable on one date (empty without the add-on). */
export async function loadDishStatus(date: string): Promise<OlDateDishStatus[]> {
  const { data, error } = await supabase.from('ol_date_dish_status').select('*').eq('service_date', date).eq('unavailable', true)
  return error ? [] : (data ?? []) as OlDateDishStatus[]
}
