export type OrderStatus =
  | 'new' | 'accepted' | 'preparing' | 'ready_for_collection'
  | 'out_for_delivery' | 'completed' | 'cancelled' | 'refunded'

export type PaymentStatus =
  | 'awaiting_payment' | 'paid' | 'pay_on_collection' | 'failed' | 'expired' | 'refunded' | 'partially_refunded'

export type Fulfilment = 'collection' | 'delivery'

export interface Category {
  id: string
  name: string
  slug: string
  description: string | null
  sort_order: number
  is_active: boolean
}

export interface Variant {
  id: string
  menu_item_id: string
  name: string
  price_pence: number | null
  is_default: boolean
  is_available: boolean
  sort_order: number
}

export interface Extra {
  id: string
  menu_item_id: string
  name: string
  price_pence: number | null
  kind: 'extra' | 'accompaniment'
  max_quantity: number
  is_available: boolean
  sort_order: number
}

export interface Allergen {
  id: string
  name: string
  sort_order: number
}

export interface ItemAllergen {
  menu_item_id: string
  allergen_id: string
  presence: 'contains' | 'may_contain'
}

export interface MenuItem {
  id: string
  category_id: string
  name: string
  slug: string
  description: string | null
  ingredients: string | null
  base_price_pence: number | null
  image_url: string | null
  dietary_labels: string[]
  dietary_verified: boolean
  allergens_verified: boolean
  allergen_notes: string | null
  spice_level: number | null
  is_available: boolean
  is_featured: boolean
  sort_order: number
  available_days: number[] | null
  includes: string[]
  hidden_from_menu?: boolean
  item_variants: Variant[]
  item_extras: Extra[]
  item_allergens: (ItemAllergen & { allergens: { name: string } | null })[]
}

export interface Settings {
  business_name: string
  tagline: string | null
  contact_phone: string | null
  contact_email: string | null
  address: string | null
  whatsapp_number: string | null
  instagram_url: string | null
  facebook_url: string | null
  tiktok_url: string | null
  hero_image_url: string | null
  online_ordering_enabled: boolean
  kitchen_closed: boolean
  kitchen_closed_message: string | null
  collection_enabled: boolean
  delivery_enabled: boolean
  online_payments_enabled: boolean
  pay_on_collection_enabled: boolean
  min_collection_order_pence: number
  order_lead_minutes: number
  max_days_ahead: number
  halal_statement_enabled: boolean
  halal_statement_text: string | null
  allergen_notice: string | null
  announcement_enabled: boolean
  announcement_text: string | null
  announcement_link: string | null
}

export interface WeekendMenu {
  id: string
  menu_item_id: string
  days: number[]
  available_from: string | null
  available_until: string | null
  cutoff_weekday: number | null
  cutoff_time: string | null
  max_orders_per_day: number | null
  collection_enabled: boolean
  delivery_enabled: boolean
  collection_slot_ids: string[] | null
  delivery_slot_ids: string[] | null
  delivery_fee_pence: number | null
  sides: string[]
  is_published: boolean
  ordering_paused: boolean
  sort_order?: number
}

/** One row per published set menu and date it can be served (from weekend_menu_status). */
export interface WeekendDate {
  menu_item_id: string
  service_date: string
  sold: number
  max_orders: number | null
  remaining: number | null
  cutoff_at: string | null
  is_open: boolean
  reason: 'paused' | 'closed' | 'sold_out' | null
}

export interface OpeningHour {
  day_of_week: number
  opens_at: string | null
  closes_at: string | null
  is_closed: boolean
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'New Order',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready_for_collection: 'Ready for Collection',
  out_for_delivery: 'Out for Delivery',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid',
  pay_on_collection: 'Pay on collection',
  failed: 'Payment failed',
  expired: 'Payment not completed',
  refunded: 'Refunded',
  partially_refunded: 'Partially refunded',
}

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** e.g. [6,0] -> "Saturday & Sunday only" (Monday-first order). */
export function daysLabel(days: number[] | null | undefined): string | null {
  if (!days || !days.length || days.length === 7) return null
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => DAY_NAMES[d])
  return `${order.length > 1 ? order.slice(0, -1).join(', ') + ' & ' + order[order.length - 1] : order[0]} only`
}

/** Dietary labels the admin can choose from (only shown publicly when marked verified). */
export const DIETARY_OPTIONS = ['Halal', 'Vegetarian', 'Vegan', 'Contains nuts', 'Gluten-free ingredients', 'Spicy']
