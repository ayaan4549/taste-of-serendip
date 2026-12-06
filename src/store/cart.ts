import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export interface CartExtra {
  extra_id: string
  name: string
  unit_price_pence: number
  quantity: number
}

export interface CartChoice {
  group_id: string
  option_id: string
  group_heading: string
  option_name: string
  premium_pence: number
  quantity: number
}

export interface CartLine {
  key: string // unique per item+variant+extras+instructions combination
  menu_item_id: string
  name: string
  image_url: string | null
  variant_id: string | null
  variant_name: string | null
  unit_price_pence: number // display only: the server always re-prices
  extras: CartExtra[]
  choices?: CartChoice[] // weekend feast choices (premium charges are per unit)
  /** 'people' when the feast is priced per person: quantity = number of people */
  quantity_unit?: 'people' | null
  quantity: number
  special_instructions: string
}

interface CartState {
  lines: CartLine[]
  isOpen: boolean
  add: (line: Omit<CartLine, 'key'>) => void
  setQuantity: (key: string, qty: number) => void
  remove: (key: string) => void
  updateInstructions: (key: string, text: string) => void
  clear: () => void
  open: () => void
  close: () => void
}

const lineKey = (l: Omit<CartLine, 'key'>) =>
  [
    l.menu_item_id, l.variant_id ?? '',
    l.extras.map((e) => `${e.extra_id}x${e.quantity}`).sort().join(','),
    (l.choices ?? []).map((c) => `${c.option_id}x${c.quantity}`).sort().join(','),
    l.special_instructions.trim(),
  ].join('|')

export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      isOpen: false,
      add: (line) =>
        set((s) => {
          const key = lineKey(line)
          const existing = s.lines.find((l) => l.key === key)
          const lines = existing
            ? s.lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(50, l.quantity + line.quantity) } : l))
            : [...s.lines, { ...line, key }]
          return { lines, isOpen: true }
        }),
      setQuantity: (key, qty) =>
        set((s) => ({
          lines: qty <= 0 ? s.lines.filter((l) => l.key !== key) : s.lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(50, qty) } : l)),
        })),
      remove: (key) => set((s) => ({ lines: s.lines.filter((l) => l.key !== key) })),
      updateInstructions: (key, text) =>
        set((s) => ({ lines: s.lines.map((l) => (l.key === key ? { ...l, special_instructions: text.slice(0, 300) } : l)) })),
      clear: () => set({ lines: [] }),
      open: () => set({ isOpen: true }),
      close: () => set({ isOpen: false }),
    }),
    { name: 'tos-basket-v1', partialize: (s) => ({ lines: s.lines }) },
  ),
)

export const choicesPerUnit = (l: Pick<CartLine, 'choices'>) => (l.choices ?? []).reduce((a, c) => a + c.premium_pence * c.quantity, 0)

export const lineTotal = (l: CartLine) =>
  (l.unit_price_pence + choicesPerUnit(l) + l.extras.reduce((a, e) => a + e.unit_price_pence * e.quantity, 0)) * l.quantity

/** "Choose 1 Main: Yellow rice · Choose 2 Vegetable Dishes: Dhal, Beetroot" */
export const choicesText = (choices: { group_heading: string; option_name: string; quantity: number }[] | undefined) => {
  if (!choices?.length) return ''
  const byGroup = new Map<string, string[]>()
  for (const c of choices) byGroup.set(c.group_heading, [...(byGroup.get(c.group_heading) ?? []), c.option_name + (c.quantity > 1 ? ` ×${c.quantity}` : '')])
  return [...byGroup.values()].map((v) => v.join(', ')).join(' · ')
}

export const cartCount = (lines: CartLine[]) => lines.reduce((a, l) => a + l.quantity, 0)
export const cartSubtotal = (lines: CartLine[]) => lines.reduce((a, l) => a + lineTotal(l), 0)

/** The minimal payload sent to the server (no prices). */
export const toServerItems = (lines: CartLine[]) =>
  lines.map((l) => ({
    menu_item_id: l.menu_item_id,
    variant_id: l.variant_id,
    quantity: l.quantity,
    extras: l.extras.map((e) => ({ extra_id: e.extra_id, quantity: e.quantity })),
    choices: (l.choices ?? []).map((c) => ({ option_id: c.option_id, quantity: c.quantity })),
    special_instructions: l.special_instructions,
  }))
