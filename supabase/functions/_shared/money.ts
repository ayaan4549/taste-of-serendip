// Pure money / status rules for the approval + deposit model. All amounts are integer pence.

export const STRIPE_MIN_PENCE = 30;

/** Round half up to the nearest penny for a percentage of an amount. */
export function pct(amountPence: number, percent: number): number {
  return Math.floor((amountPence * percent) / 100 + 0.5);
}

export interface DepositLine {
  line_total_pence: number;
  quantity: number;
  deposit_percent?: number | null;      // per-dish override
  deposit_fixed_pence?: number | null;  // per-dish fixed amount per portion
}

/**
 * Suggested deposit for an order. Each dish uses its own rule (fixed per portion, or its own %),
 * otherwise the default %. Delivery and discount use the default %. Never more than the total,
 * and never below Stripe's minimum card charge (unless the total itself is smaller).
 */
export function suggestedDeposit(lines: DepositLine[], defaultPercent: number, deliveryPence: number, discountPence: number, totalPence: number): number {
  if (totalPence <= 0) return 0;
  let d = 0;
  for (const l of lines) {
    if (l.deposit_fixed_pence !== null && l.deposit_fixed_pence !== undefined) d += l.deposit_fixed_pence * l.quantity;
    else d += pct(l.line_total_pence, l.deposit_percent ?? defaultPercent);
  }
  d += pct(deliveryPence, defaultPercent) - pct(discountPence, defaultPercent);
  d = Math.min(Math.max(d, 0), totalPence);
  if (d < STRIPE_MIN_PENCE) d = Math.min(STRIPE_MIN_PENCE, totalPence);
  return d;
}

export type PaymentState = "unpaid" | "deposit_paid" | "paid";

/** Payment state from what has been received. */
export function paymentState(totalPence: number, depositPence: number | null, paidPence: number): PaymentState {
  if (paidPence <= 0) return "unpaid";
  if (paidPence >= totalPence) return "paid";
  if (depositPence !== null && paidPence >= depositPence) return "deposit_paid";
  return "unpaid"; // part of the deposit only
}

/** What a successful payment does to an order. Confirmation happens ONLY when the required deposit is covered. */
export function afterPayment(o: { status: string; total_pence: number; deposit_pence: number | null; amount_paid_pence: number }, amount: number) {
  const paid = o.amount_paid_pence + amount;
  const state = paymentState(o.total_pence, o.deposit_pence, paid);
  const depositCovered = o.deposit_pence !== null && paid >= o.deposit_pence;
  const confirm = o.status === "awaiting_deposit" && depositCovered;
  return { amount_paid_pence: paid, payment_status: state, status: confirm ? "confirmed" : o.status, confirmed: confirm };
}

/** What can be paid online right now. */
export function payable(o: { status: string; total_pence: number; deposit_pence: number | null; amount_paid_pence: number }) {
  const balance = Math.max(o.total_pence - o.amount_paid_pence, 0);
  const depositDue = o.status === "awaiting_deposit" && o.deposit_pence !== null ? Math.max(o.deposit_pence - o.amount_paid_pence, 0) : 0;
  const balanceOpen = ["confirmed", "preparing", "ready_for_collection", "out_for_delivery", "completed"].includes(o.status);
  return { deposit: depositDue, balance: balanceOpen ? balance : 0, outstanding: balance };
}

// Status changes the kitchen can make (staff or admin); decisions are separate admin actions
export const KITCHEN_FLOW: Record<string, string[]> = {
  confirmed: ["preparing"],
  preparing: ["ready_for_collection", "out_for_delivery"],
  ready_for_collection: ["completed"],
  out_for_delivery: ["completed"],
};

export const OPEN_REQUEST = ["pending_approval", "info_requested"];
export const NOT_HOLDING_PLACES = ["cancelled", "refunded", "declined", "refund_pending"];
