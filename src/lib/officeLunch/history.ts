// Turns Office Lunch rows of the existing admin audit log into plain-English lines.
import { DISH_ROLE_LABEL, WEEKDAY_LABEL, type DishRole } from './types.ts'

export interface AuditLike { action: string; table_name: string; record_id: string | null; changes: Record<string, unknown> | null }
export interface HistoryContext {
  templates: { id: string; title: string }[]
  meals: { id: string; template_id: string; meal_type: string; main_dish_name: string }[]
  dishes: { id: string; template_id: string; role: string; name: string }[]
  mealTypes: { code: string; name: string }[]
}

const AREA: Record<string, string> = {
  ol_day_templates: 'Menu', ol_day_meals: 'Meal', ol_day_dishes: 'Dish', ol_meal_types: 'Meal type', ol_settings: 'Settings',
  ol_date_overrides: 'Calendar', ol_date_meal_status: 'Sold out', ol_date_dish_status: 'Dish availability', ol_delivery_zones: 'Delivery zone', ol_time_windows: 'Time slot',
}
const SIGN_OFF: Record<string, string> = {
  recipe_ok: 'Recipe', ingredients_ok: 'Ingredients', allergens_ok: 'Allergens', portion_ok: 'Portion',
  veg_recipe_ok: 'Vegetarian recipe check', veg_ingredients_ok: 'Vegetarian ingredient-label check', veg_preparation_ok: 'Separate-preparation check',
}
const FIELD: Record<string, string> = {
  title: 'Title', description: 'Description', main_dish_name: 'Main dish', name: 'Name', portion_amount: 'Portion amount', portion_unit: 'Portion unit',
  recipe: 'Recipe', ingredients: 'Ingredients', allergens: 'Allergens', price_pence: 'Price for this day', default_price_pence: 'Default price',
  costing_recipe_id: 'Costing recipe', menu_item_id: 'Linked menu dish', photo_path: 'Photo', sort_order: 'Display order', week: 'Week', weekday: 'Day',
  kind: 'Menu type', role: 'Position', is_closed: 'Closed', template_id: 'Menu', custom_deadline: 'Own deadline', capacity_meals: 'Meal limit',
  sold_out: 'Sold out', max_quantity: 'Limit', unavailable: 'Unavailable', note: 'Note', fee_pence: 'Delivery fee', minimum_amount: 'Minimum',
  is_active: 'Active', halal_note: 'Halal note', ordering_enabled: 'Ordering switch', delivery_enabled: 'Delivery', collection_enabled: 'Collection',
}
const SKIP = new Set(['id', 'updated_at', 'created_at', 'approved_by', 'approved_at', 'published_at', 'published_by', 'template_id', 'meal_type', 'service_date', 'code'])
const LONG = new Set(['recipe', 'ingredients', 'description'])
const money = (v: unknown) => (typeof v === 'number' ? `£${(v / 100).toFixed(2)}` : 'default')

function show(field: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return field === 'price_pence' ? 'default' : 'blank'
  if (field.endsWith('_pence') || field === 'minimum_amount') return money(v)
  if (field === 'weekday' && typeof v === 'number') return WEEKDAY_LABEL[v] ?? String(v)
  if (field === 'role') return DISH_ROLE_LABEL[v as DishRole] ?? String(v)
  if (Array.isArray(v)) return v.length ? v.join(', ') : 'none'
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  return String(v)
}

/** One line per changed field, in plain words. */
export function describeChanges(_table: string, action: string, changes: Record<string, unknown> | null): string[] {
  if (!changes) return []
  if (action !== 'update') return []
  const out: string[] = []
  for (const [k, raw] of Object.entries(changes)) {
    if (SKIP.has(k)) continue
    const c = raw as { from: unknown; to: unknown }
    if (k === 'is_published') { out.push(c.to ? 'Published' : 'Unpublished'); continue }
    if (k === 'is_offered') { out.push(c.to ? 'Offered on this day' : 'Not offered on this day'); continue }
    if (k in SIGN_OFF) { out.push(`${SIGN_OFF[k]} ${c.to ? 'approved' : 'approval cleared'}`); continue }
    if (k === 'photo_path') { out.push(c.to ? (c.from ? 'Photo replaced' : 'Photo added') : 'Photo removed'); continue }
    if (LONG.has(k)) { out.push(`${FIELD[k]} changed`); continue }
    out.push(`${FIELD[k] ?? k.replace(/_/g, ' ')}: ${show(k, c.from)} → ${show(k, c.to)}`)
  }
  // Several approvals cleared at once means content changed: say so once.
  const cleared = out.filter((l) => l.endsWith('approval cleared'))
  if (cleared.length > 2) return [...out.filter((l) => !l.endsWith('approval cleared')), 'Sign-off cleared because the dish changed']
  return out
}

/** "Menu · Week 2 Tue curry day", "Meal · Chicken: Devilled chicken", ... */
export function describeSubject(e: AuditLike, ctx: HistoryContext): { area: string; subject: string; verb: string } {
  const row = (e.changes ?? {}) as Record<string, unknown>
  const area = AREA[e.table_name] ?? e.table_name
  const verb = e.action === 'insert' ? 'Added' : e.action === 'delete' ? 'Removed' : 'Changed'
  let subject = ''
  if (e.table_name === 'ol_day_templates') {
    const t = ctx.templates.find((x) => x.id === e.record_id)
    const title = (row.title as string | undefined) ?? t?.title
    subject = typeof title === 'string' ? title : (title as { to?: string } | undefined)?.to ?? t?.title ?? 'a deleted menu'
    if (e.action === 'insert' && row.week) subject += ` (Week ${row.week} · ${WEEKDAY_LABEL[row.weekday as number] ?? ''})`
  } else if (e.table_name === 'ol_day_meals') {
    const m = ctx.meals.find((x) => x.id === e.record_id)
    const type = (row.meal_type as string | undefined) ?? m?.meal_type
    const dish = typeof row.main_dish_name === 'string' ? row.main_dish_name : m?.main_dish_name
    subject = `${ctx.mealTypes.find((x) => x.code === type)?.name ?? type ?? 'Meal'}${dish ? `: ${dish}` : ''}`
  } else if (e.table_name === 'ol_day_dishes') {
    const d = ctx.dishes.find((x) => x.id === e.record_id)
    const role = (typeof row.role === 'string' ? row.role : d?.role) as DishRole | undefined
    const name = typeof row.name === 'string' ? row.name : d?.name
    subject = `${role ? DISH_ROLE_LABEL[role] : 'Dish'}${name ? `: ${name}` : ''}`
  } else if (e.table_name === 'ol_meal_types') {
    subject = ctx.mealTypes.find((x) => x.code === e.record_id)?.name ?? (row.name as string) ?? ''
  } else if (['ol_date_overrides', 'ol_date_meal_status', 'ol_date_dish_status'].includes(e.table_name)) {
    const [date, item] = (e.record_id ?? (typeof row.service_date === 'string' ? row.service_date : '')).split(' · ')
    const day = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : date
    const itemName = item ? (DISH_ROLE_LABEL[item as DishRole] ?? ctx.mealTypes.find((x) => x.code === item)?.name ?? item) : ''
    const what = e.action === 'delete' ? '' : e.table_name === 'ol_date_dish_status' ? ' unavailable' : e.table_name === 'ol_date_meal_status' && row.sold_out === true ? ' sold out' : ''
    subject = [day, itemName && `${itemName}${what}`].filter(Boolean).join(' · ')
  } else subject = e.record_id ?? ''
  return { area, subject, verb }
}

/** Which menu an audit line belongs to (for the menu filter); null for non-menu changes. */
export function menuOf(e: AuditLike, ctx: HistoryContext): string | null {
  if (e.table_name === 'ol_day_templates') return e.record_id
  const row = (e.changes ?? {}) as Record<string, unknown>
  if (typeof row.template_id === 'string') return row.template_id
  if (e.table_name === 'ol_day_meals') return ctx.meals.find((x) => x.id === e.record_id)?.template_id ?? null
  if (e.table_name === 'ol_day_dishes') return ctx.dishes.find((x) => x.id === e.record_id)?.template_id ?? null
  return null
}

/** Back-to-back edits of the same item by the same person within a few minutes read as one entry. */
export function groupEntries<T extends AuditLike & { id: number; actor_email: string | null; created_at: string }>(rows: T[], minutes = 5): (T & { lines: string[]; count: number })[] {
  const out: (T & { lines: string[]; count: number })[] = []
  for (const r of rows) {
    const lines = describeChanges(r.table_name, r.action, r.changes)
    const last = out[out.length - 1]
    const publishing = (x: AuditLike) => !!x.changes && 'is_published' in x.changes
    if (last && r.action === 'update' && last.action === 'update' && !publishing(r) && !publishing(last) && last.table_name === r.table_name && last.record_id === r.record_id && last.actor_email === r.actor_email
        && Math.abs(new Date(last.created_at).getTime() - new Date(r.created_at).getTime()) <= minutes * 60_000) {
      // rows are newest first: older lines go after newer ones, duplicates dropped
      for (const l of lines) if (!last.lines.includes(l)) last.lines.push(l)
      last.count++
      continue
    }
    out.push({ ...r, lines, count: 1 })
  }
  return out
}
