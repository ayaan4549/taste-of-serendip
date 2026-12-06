// Office Lunch rules shared by the admin screens and the customer page.
// The database repeats every rule that matters (ol_place_checkout, ol_menu_ready); these copies are for display.
import type { DishRole, MealTypeCode, OlDayDish, OlDayMeal, OlMealType, OlZone, SignOff } from './types.ts'
import { DISH_ROLE_LABEL, DISH_ROLES } from './types.ts'

const DAY_MS = 86_400_000

/** Parse 'YYYY-MM-DD' as a calendar date (no time zone involved). */
const toUtcDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}
export const fromUtcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (iso: string, n: number) => fromUtcDay(toUtcDay(iso) + n * DAY_MS)

/** ISO weekday: Monday = 1 … Sunday = 7. */
export const isoWeekday = (iso: string) => ((new Date(toUtcDay(iso)).getUTCDay() + 6) % 7) + 1

export const isWeekday = (iso: string) => isoWeekday(iso) <= 5

export const mondayOf = (iso: string) => addDays(iso, 1 - isoWeekday(iso))

export const daysBetween = (fromIso: string, toIso: string) => Math.round((toUtcDay(toIso) - toUtcDay(fromIso)) / DAY_MS)

/** Today's calendar date in Glasgow. */
export const londonToday = (now: Date = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })

/**
 * Rotation week 1–4 for a date: whole weeks since the start Monday, cycling 1 → 4 → 1.
 * null before the start Monday or when no start Monday is set.
 */
export function rotationWeek(iso: string, startMonday: string | null): number | null {
  if (!startMonday) return null
  const diff = daysBetween(startMonday, iso)
  if (diff < 0) return null
  return (Math.floor(diff / 7) % 4) + 1
}

/** Offset of Europe/London from UTC, in minutes, at a given instant (0 in winter, 60 in summer). */
function londonOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(at).reduce<Record<string, string>>((a, p) => ({ ...a, [p.type]: p.value }), {})
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute)
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000)
}

/** The instant of a Glasgow wall-clock time on a calendar date (handles GMT/BST). */
export function londonTime(iso: string, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number)
  const guess = new Date(toUtcDay(iso) + (h * 60 + m) * 60000)
  const offset = londonOffsetMinutes(new Date(guess.getTime() - londonOffsetMinutes(guess) * 60000))
  return new Date(guess.getTime() - offset * 60000)
}

/** Ordering deadline: a date's own deadline if set, else the deadline time on the previous weekday (Monday → Friday). */
export function deadlineFor(iso: string, deadlineTime: string, customDeadline?: string | null): Date {
  if (customDeadline) return new Date(customDeadline)
  const prev = isoWeekday(iso) === 1 ? addDays(iso, -3) : addDays(iso, -1)
  return londonTime(prev, deadlineTime.slice(0, 5))
}

export const formatDeadline = (d: Date) =>
  d.toLocaleString('en-GB', { timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// ---------- Sign-off and publishing ----------

export const coreSignedOff = (r: SignOff & { portion_amount: number | null; portion_unit: string | null }) =>
  r.recipe_ok && r.ingredients_ok && r.allergens_ok && r.portion_ok && r.portion_amount !== null && r.portion_unit !== null

export const vegSignedOff = (r: SignOff) => r.veg_recipe_ok && r.veg_ingredients_ok && r.veg_preparation_ok

/**
 * Same checks, same order and same wording as the database's ol_menu_ready: returns what is still missing,
 * or null when the menu can be published.
 */
export function menuReadiness(meals: OlDayMeal[], dishes: OlDayDish[]): string | null {
  const offered = meals.filter((m) => m.is_offered)
  if (offered.length === 0) return 'No meal type is offered.'
  if (dishes.length < 4) return 'Rice, two vegetables and dessert are all needed.'
  for (const m of offered) if (!coreSignedOff(m)) return `${m.main_dish_name} is not fully approved (recipe, ingredients, allergens and portion).`
  for (const d of dishes) if (!coreSignedOff(d)) return `${d.name} is not fully approved (recipe, ingredients, allergens and portion).`
  const veg = meals.find((m) => m.meal_type === 'vegetarian')
  if (veg?.is_offered && (!vegSignedOff(veg) || dishes.some((d) => !vegSignedOff(d)))) {
    return 'The Vegetarian meal needs the three vegetarian checks on its main and all four dishes.'
  }
  return null
}

/** Everything still to do, as a list for the editor's checklist. */
export function readinessChecklist(meals: OlDayMeal[], dishes: OlDayDish[]): { label: string; done: boolean }[] {
  const items: { label: string; done: boolean }[] = []
  items.push({ label: 'At least one meal type offered', done: meals.some((m) => m.is_offered) })
  for (const role of DISH_ROLES) items.push({ label: `${DISH_ROLE_LABEL[role]} added`, done: dishes.some((d) => d.role === role) })
  for (const m of meals.filter((x) => x.is_offered)) items.push({ label: `${m.main_dish_name}: recipe, ingredients, allergens and portion approved`, done: coreSignedOff(m) })
  for (const d of dishes) items.push({ label: `${d.name}: recipe, ingredients, allergens and portion approved`, done: coreSignedOff(d) })
  const veg = meals.find((m) => m.meal_type === 'vegetarian' && m.is_offered)
  if (veg) {
    items.push({ label: `${veg.main_dish_name}: three vegetarian checks`, done: vegSignedOff(veg) })
    for (const d of dishes) items.push({ label: `${d.name}: three vegetarian checks`, done: vegSignedOff(d) })
  }
  return items
}

/** Fields whose change resets sign-off in the database (ol_touch). The editor warns before saving them. */
export const CONTENT_FIELDS = ['main_dish_name', 'name', 'portion_amount', 'portion_unit', 'recipe', 'ingredients', 'allergens', 'menu_item_id', 'meal_type', 'role', 'template_id'] as const

export function contentChanged(before: Record<string, unknown>, after: Record<string, unknown>): boolean {
  return CONTENT_FIELDS.some((k) => k in after && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null))
}

// ---------- Prices and basket ----------

export const mealPrice = (meal: Pick<OlDayMeal, 'price_pence'>, type: Pick<OlMealType, 'default_price_pence'>) =>
  meal.price_pence ?? type.default_price_pence

export interface BasketDay { date: string; meals: { meal_type: MealTypeCode; quantity: number; unit_price_pence: number; names: string[] }[] }

export function dayTotals(day: BasketDay) {
  const meals = day.meals.reduce((a, m) => a + m.quantity, 0)
  const value = day.meals.reduce((a, m) => a + m.quantity * m.unit_price_pence, 0)
  return { meals, value }
}

/** Per-day delivery minimum: checked for each day on its own, never added across days (A15). */
export function minimumShortfall(zone: Pick<OlZone, 'minimum_type' | 'minimum_amount'> | null, day: BasketDay): string | null {
  if (!zone?.minimum_type || zone.minimum_amount === null) return null
  const t = dayTotals(day)
  if (zone.minimum_type === 'meals' && t.meals < zone.minimum_amount) return `at least ${zone.minimum_amount} meals for delivery`
  if (zone.minimum_type === 'value' && t.value < zone.minimum_amount) return `at least £${(zone.minimum_amount / 100).toFixed(2)} of food for delivery`
  return null
}

export function basketTotal(days: BasketDay[], deliveryFeePerDay: number) {
  return days.reduce((a, d) => {
    const t = dayTotals(d)
    return t.meals > 0 ? a + t.value + deliveryFeePerDay : a
  }, 0)
}

// ---------- Small validators ----------

export const normaliseDistrict = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '')
export const isDistrict = (s: string) => /^[A-Z]{1,2}[0-9][0-9A-Z]?$/.test(normaliseDistrict(s))

export function windowsOverlap(a: { start_time: string; end_time: string; weekdays: number[] }, b: { start_time: string; end_time: string; weekdays: number[] }) {
  return a.weekdays.some((d) => b.weekdays.includes(d)) && a.start_time < b.end_time && b.start_time < a.end_time
}

export const roleLabel = (r: DishRole) => DISH_ROLE_LABEL[r]

/** Weekdays (Mon–Fri) from a date for n days, as ISO strings. */
export function weekdaysFrom(startIso: string, days: number): string[] {
  const out: string[] = []
  for (let i = 0; i <= days; i++) { const d = addDays(startIso, i); if (isWeekday(d)) out.push(d) }
  return out
}
