import { olCancelDecision, olCompletionBlocked, olPaymentBlocked } from "./officeLunch.ts";
const assert = (c: boolean, m: string) => { if (!c) throw new Error(m); };
const order = (t: string, extra: Record<string, unknown> = {}) => ({ order_type: t, is_test: false, total_pence: 2000, amount_paid_pence: 0, ...extra });
for (const t of ["menu", "weekend", "special", "event"]) {
  Deno.test(`existing ${t} orders: no Office Lunch rule applies`, () => {
    assert(olPaymentBlocked(order(t, { is_test: true })) === null, "payment rule must not touch other types");
    assert(olCompletionBlocked(order(t), "completed") === null, "completion rule must not touch other types");
    assert(olCancelDecision(order(t), false) === null, "cancel rule must not touch other types");
  });
}
Deno.test("Office Lunch test order: payment refused; genuine: allowed", () => {
  assert(olPaymentBlocked(order("office_lunch", { is_test: true })) !== null, "test refused");
  assert(olPaymentBlocked(order("office_lunch")) === null, "genuine allowed");
});
Deno.test("D18: no completion while money is owed", () => {
  assert(olCompletionBlocked(order("office_lunch"), "completed")!.includes("£20.00"), "owed");
  assert(olCompletionBlocked(order("office_lunch", { amount_paid_pence: 2000 }), "completed") === null, "paid");
  assert(olCompletionBlocked(order("office_lunch"), "preparing") === null, "other statuses fine");
});
Deno.test("D11: cancel before deadline only", () => {
  assert(olCancelDecision(order("office_lunch"), true)?.allowed === true, "before");
  assert(olCancelDecision(order("office_lunch"), false)?.allowed === false, "after");
});
