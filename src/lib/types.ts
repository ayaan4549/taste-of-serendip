export type OrderStatus =
  | 'new' | 'accepted' | 'preparing' | 'ready_for_collection'
  | 'out_for_delivery' | 'completed' | 'cancelled' | 'refunded'
  | 'pending_approval' | 'info_requested' | 'awaiting_deposit' | 'confirmed' | 'declined' | 'cancellation_requested' | 'refund_pending'

export type PaymentStatus =
  | 'awaiting_payment' | 'paid' | 'pay_on_collection' | 'failed' | 'expired' | 'refunded' | 'partially_refunded' | 'unpaid' | 'deposit_paid'

export type OrderType = 'menu' | 'weekend' | 'special' | 'event' | 'office_lunch'
export const ORDER_TYPE_LABELS: Record<OrderType, string> = { menu: 'Menu', weekend: 'Weekend Special', special: 'Special Order', event: 'Event Catering', office_lunch: 'Office Lunch' }
export const OCCASIONS: { value: string; label: string }[] = [
  { value: 'birthday', label: 'Birthday' }, { value: 'family_gathering', label: 'Family gathering' }, { value: 'wedding', label: 'Wedding or celebration' },
  { value: 'office', label: 'Office lunch or event' }, { value: 'religious_cultural', label: 'Religious or cultural occasion' },
  { value: 'private_party', label: 'Private party' }, { value: 'other', label: 'Other occasion' },
]
export const OCCASION_LABEL: Record<string, string> = Object.fromEntries([...OCCASIONS.map((o) => [o.value, o.label]), ['weekday', 'Weekday order'], ['weekend', 'Weekend order']])
export const UNIT_LABELS: Record<string, string> = { piece: 'pieces', portion: 'portions', tray: 'trays', platter: 'platters' }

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
  serves?: number | null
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
  deposit_percent?: number | null
  deposit_fixed_pence?: number | null
  max_qty_per_order?: number | null
  prep_notice_hours?: number | null
  prep_minutes?: number | null
  bulk_enabled?: boolean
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
  pricing_mode?: FeastPricingMode
  price_per_person_pence?: number | null
  min_people?: number | null
  max_people?: number | null
  max_per_order?: number | null
  halal_confirmed_at?: string | null
  halal_confirmed_by?: string | null
  /** Feast-only fixed inclusions (rice, sambol…). null = use the dish's own includes list. */
  fixed_includes?: string[] | null
}

// ---------- Weekend feast choices ----------
export type FeastPricingMode = 'per_feast' | 'per_person'
export type FeastOptionKind = 'base' | 'vegetarian' | 'vegan' | 'fish' | 'seafood' | 'poultry' | 'meat' | 'other'
export const FEAST_KIND_LABEL: Record<FeastOptionKind, string> = {
  base: 'Main / base', vegetarian: 'Vegetarian', vegan: 'Vegan', fish: 'Fish', seafood: 'Seafood', poultry: 'Poultry', meat: 'Meat', other: 'Other',
}
export const HALAL_KINDS: FeastOptionKind[] = ['meat', 'poultry']

export interface FeastOption {
  id: string
  group_id: string
  name: string
  description: string | null
  kind: FeastOptionKind
  premium_pence: number
  linked_menu_item_id: string | null
  halal_verified: boolean
  halal_note: string | null
  is_available: boolean
  daily_limit: number | null
  sort_order: number
}

export interface FeastGroup {
  id: string
  menu_item_id: string
  heading: string
  help_text: string | null
  min_choices: number
  max_choices: number
  allow_repeats: boolean
  variant_ids: string[] | null
  sort_order: number
  is_active: boolean
  feast_choice_options: FeastOption[]
}

/** Customer-facing feast set-up for one published set menu. */
export interface FeastConfig {
  menu_item_id: string
  pricing_mode: FeastPricingMode
  price_per_person_pence: number | null
  min_people: number | null
  max_people: number | null
  max_per_order: number | null
  halal_confirmed: boolean
  fixed_includes: string[] | null
  groups: FeastGroup[]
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
  pending_approval: 'Pending Approval',
  info_requested: 'Information Requested',
  awaiting_deposit: 'Accepted – Awaiting Deposit',
  confirmed: 'Confirmed – Deposit Paid',
  declined: 'Declined',
  cancellation_requested: 'Cancellation Requested',
  refund_pending: 'Refund Pending',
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
  unpaid: 'Unpaid',
  deposit_paid: 'Deposit paid – balance outstanding',
}

/** Plain-English explanation of each status for customers. */
export const STATUS_HELP: Partial<Record<OrderStatus, string>> = {
  pending_approval: "We've received your request and will review it shortly. It is not confirmed yet, and nothing has been charged.",
  info_requested: 'We need a little more information before we can decide. Please read our message below and reply.',
  awaiting_deposit: 'Good news: we can accept your order. Pay the deposit to confirm it.',
  confirmed: 'Your order is confirmed. Thank you for your deposit.',
  preparing: 'Your order is being prepared.',
  ready_for_collection: 'Your order is ready to collect.',
  out_for_delivery: 'Your order is on its way.',
  completed: 'Your order is complete. Thank you!',
  declined: "Sorry, we couldn't accept this request. Nothing has been charged.",
  cancellation_requested: "We've received your cancellation request and will confirm what happens next.",
  cancelled: 'This order has been cancelled.',
  refund_pending: 'This order is cancelled and a refund is being arranged.',
  refunded: 'This order has been refunded.',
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
