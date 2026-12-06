// Office Lunch-only rules used by the existing customer-order and admin-orders functions.
// Every function here returns "no objection" (null / unchanged) for any order that is not an Office Lunch order,
// so existing menu, weekend, special and event orders behave exactly as before.

export const isOfficeLunch = (o: { order_type?: string | null }) => o.order_type === "office_lunch";

/** admin-orders · record_payment: no payment line for an Office Lunch test order (the database also refuses it). */
export function olPaymentBlocked(o: { order_type?: string | null; is_test?: boolean }): string | null {
  return isOfficeLunch(o) && o.is_test ? "Test orders can't have payments recorded." : null;
}

/** admin-orders · set_status (D18): an Office Lunch order can't be marked completed while money is owed. */
export function olCompletionBlocked(o: { order_type?: string | null; total_pence: number; amount_paid_pence: number }, to: string): string | null {
  if (!isOfficeLunch(o) || to !== "completed") return null;
  const owed = o.total_pence - o.amount_paid_pence;
  return owed > 0 ? `Record the payment (£${(owed / 100).toFixed(2)} still owed) before marking this order completed.` : null;
}

/**
 * customer-order · cancel (D11): Office Lunch orders are cancelled straight away before that day's deadline,
 * and refused after it. `beforeDeadline` comes from the database (ol_customer_can_cancel).
 * Returns null for other order types (the existing cancel logic then runs unchanged).
 */
export function olCancelDecision(o: { order_type?: string | null }, beforeDeadline: boolean): null | { allowed: true } | { allowed: false; message: string } {
  if (!isOfficeLunch(o)) return null;
  return beforeDeadline ? { allowed: true } : { allowed: false, message: "Ordering for this day has closed, so it can't be cancelled online. Please contact us." };
}
