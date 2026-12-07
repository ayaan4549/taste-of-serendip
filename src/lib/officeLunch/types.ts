// Office Lunch types. They mirror the approved Stage 3a database design (supabase/proposed/stage3a_APPLY.sql).
// The tables do not exist on the shared database yet; every screen detects that and says so.

export type MealTypeCode = 'vegetarian' | 'chicken' | 'fish' | 'beef'
export type DishRole = 'rice' | 'vegetable_1' | 'vegetable_2' | 'dessert'
export type PortionUnit = 'g' | 'ml' | 'piece' | 'serving'
export type WindowKind = 'delivery' | 'collection'

export const MEAL_TYPE_ORDER: MealTypeCode[] = ['vegetarian', 'chicken', 'fish', 'beef']
export const DISH_ROLES: DishRole[] = ['rice', 'vegetable_1', 'vegetable_2', 'dessert']
export const DISH_ROLE_LABEL: Record<DishRole, string> = { rice: 'Rice or carbohydrate', vegetable_1: 'Vegetable dish 1', vegetable_2: 'Vegetable dish 2', dessert: 'Dessert' }
export const PORTION_UNITS: { value: PortionUnit; label: string }[] = [
  { value: 'g', label: 'grams (g)' }, { value: 'ml', label: 'millilitres (ml)' }, { value: 'piece', label: 'pieces' }, { value: 'serving', label: 'servings' },
]
export const WEEKDAY_LABEL = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const WEEKDAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export interface OlSettings {
  id: 1
  rotation_start_monday: string | null
  deadline_time: string            // 'HH:MM:SS'
  days_ahead: number
  ordering_enabled: boolean
  delivery_enabled: boolean
  collection_enabled: boolean
  pay_on_collection_enabled: boolean
  pay_on_delivery_enabled: boolean
  card_enabled: boolean
  halal_wording_enabled: boolean
  daily_meal_capacity: number | null
  max_meals_per_day_per_order: number | null
  collection_address: string | null
  collection_instructions: string | null
  duplicate_warning_minutes: number
  legacy_checkout_retired: boolean
  legacy_checkout_retired_at: string | null
  updated_at: string
}

export interface OlMealType {
  code: MealTypeCode
  name: string
  default_price_pence: number
  food_type: 'vegetarian' | 'poultry' | 'fish' | 'meat'
  halal_note: string | null
  sort_order: number
  is_active: boolean
}

export interface OlTemplate {
  id: string
  kind: 'rotation' | 'special'
  week: number | null
  weekday: number | null
  title: string
  description: string | null
  photo_path: string | null
  is_published: boolean
  published_at: string | null
  updated_at: string
}

/** Sign-off fields shared by meals (mains) and dishes (rice, vegetables, dessert). */
export interface SignOff {
  recipe_ok: boolean
  ingredients_ok: boolean
  allergens_ok: boolean
  portion_ok: boolean
  veg_recipe_ok: boolean
  veg_ingredients_ok: boolean
  veg_preparation_ok: boolean
  approved_by: string | null
  approved_at: string | null
}

export interface OlDayMeal extends SignOff {
  id: string
  template_id: string
  meal_type: MealTypeCode
  main_dish_name: string
  description: string | null
  portion_amount: number | null
  portion_unit: PortionUnit | null
  recipe: string | null
  ingredients: string | null
  allergens: string[]
  price_pence: number | null
  is_offered: boolean
  costing_recipe_id: string | null
  /** Needs the menu catalogue add-on; undefined before it is installed. */
  photo_path?: string | null
}

export interface OlDayDish extends SignOff {
  id: string
  template_id: string
  role: DishRole
  name: string
  menu_item_id: string | null
  portion_amount: number | null
  portion_unit: PortionUnit | null
  recipe: string | null
  ingredients: string | null
  allergens: string[]
  costing_recipe_id: string | null
  photo_path?: string | null
}

export interface OlDateOverride {
  service_date: string
  is_closed: boolean
  template_id: string | null
  custom_deadline: string | null
  capacity_meals: number | null
  note: string | null
}

export interface OlDateDishStatus { service_date: string; role: DishRole; unavailable: boolean; note: string | null }
export interface OlDateMealStatus {
  service_date: string
  meal_type: MealTypeCode
  sold_out: boolean
  max_quantity: number | null
}

export interface OlZone {
  id: string
  name: string
  fee_pence: number
  minimum_type: 'meals' | 'value' | null
  minimum_amount: number | null
  is_active: boolean
  sort_order: number
}

export interface OlPostcode { district: string; zone_id: string }

export interface OlWindow {
  id: string
  kind: WindowKind
  start_time: string
  end_time: string
  weekdays: number[]
  max_meals: number | null
  is_active: boolean
}

// ---------- Customer-facing shapes returned by ol_public_settings / ol_public_menu ----------
export interface PublicSettings {
  available: boolean
  ordering_enabled: boolean
  deadline_time: string
  days_ahead: number
  delivery: boolean
  collection: boolean
  pay_on_collection: boolean
  pay_on_delivery: boolean
  collection_address: string | null
  collection_instructions: string | null
}

export type PublicDayStatus = 'open' | 'closed' | 'unavailable' | 'ordering_closed' | 'too_far_ahead'

export interface PublicMeal {
  meal_type: MealTypeCode
  name: string
  main_dish: string
  description: string | null
  price_pence: number
  allergens: string[]
  halal_note: string | null
  sold_out: boolean
  photo_path?: string | null
}

export interface PublicDay {
  date: string
  status: PublicDayStatus
  deadline: string
  rotation_week: number | null
  menu: null | {
    title: string
    description: string | null
    photo_path: string | null
    meals: PublicMeal[]
    dishes: { role: DishRole; name: string; allergens: string[]; photo_path?: string | null; unavailable?: boolean; note?: string | null }[]
  }
}

export interface PublicMenu { available: boolean; preview?: boolean; days: PublicDay[] }
