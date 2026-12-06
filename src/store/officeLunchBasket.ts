import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { MealTypeCode } from '@/lib/officeLunch/types'

/** Office Lunch has its own basket, kept apart from the regular menu and feast basket. Prices are display only: the server re-prices everything. */
export interface OlBasketMeal { quantity: number; names: string[]; unit_price_pence: number; label: string }
type Days = Record<string, Partial<Record<MealTypeCode, OlBasketMeal>>>

interface OlBasketState {
  days: Days
  fulfilment: 'delivery' | 'collection' | null
  setQuantity: (date: string, meal: MealTypeCode, label: string, unitPrice: number, qty: number) => void
  setName: (date: string, meal: MealTypeCode, index: number, name: string) => void
  setFulfilment: (f: 'delivery' | 'collection' | null) => void
  keepOnly: (openDates: string[]) => void
  clear: () => void
}

export const useOlBasket = create<OlBasketState>()(persist((set) => ({
  days: {},
  fulfilment: null,
  setQuantity: (date, meal, label, unitPrice, qty) => set((s) => {
    const day = { ...(s.days[date] ?? {}) }
    const q = Math.max(0, Math.min(500, Math.floor(qty)))
    if (q === 0) delete day[meal]
    else day[meal] = { quantity: q, names: (day[meal]?.names ?? []).slice(0, q), unit_price_pence: unitPrice, label }
    const days = { ...s.days, [date]: day }
    if (Object.keys(day).length === 0) delete days[date]
    return { days }
  }),
  setName: (date, meal, index, name) => set((s) => {
    const m = s.days[date]?.[meal]
    if (!m) return s
    const names = [...m.names]; names[index] = name.slice(0, 60)
    return { days: { ...s.days, [date]: { ...s.days[date], [meal]: { ...m, names } } } }
  }),
  setFulfilment: (fulfilment) => set({ fulfilment }),
  keepOnly: (open) => set((s) => ({ days: Object.fromEntries(Object.entries(s.days).filter(([d]) => open.includes(d))) })),
  clear: () => set({ days: {}, fulfilment: null }),
}), { name: 'tos-office-lunch-basket' }))
