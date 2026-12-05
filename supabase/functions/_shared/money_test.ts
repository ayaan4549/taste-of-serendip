// Minimal assert (no network access needed)
function assertEquals(a: unknown, b: unknown) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`expected ${y} but got ${x}`);
}
import { afterPayment, pct, paymentState, payable, suggestedDeposit } from "./money.ts";

Deno.test("percent rounds half up to the penny", () => {
  assertEquals(pct(1000, 30), 300);
  assertEquals(pct(1995, 30), 599);   // 598.5 -> 599
  assertEquals(pct(1, 30), 0);        // 0.3 -> 0
  assertEquals(pct(5, 30), 2);        // 1.5 -> 2
  assertEquals(pct(3333, 33), 1100);  // 1099.89 -> 1100
});

Deno.test("default 30% deposit on a simple order", () => {
  assertEquals(suggestedDeposit([{ line_total_pence: 4590, quantity: 3 }], 30, 0, 0, 4590), 1377);
});

Deno.test("per-dish fixed and percent rules plus delivery and discount", () => {
  const lines = [
    { line_total_pence: 11000, quantity: 2, deposit_fixed_pence: 2000 },  // fixed £20 per portion = 4000
    { line_total_pence: 1500, quantity: 1, deposit_percent: 50 },         // 750
    { line_total_pence: 1000, quantity: 1 },                              // default 30% = 300
  ];
  // delivery 450 -> 135; discount 1000 -> -300; total = 13500 + 450 - 1000 = 12950
  assertEquals(suggestedDeposit(lines, 30, 450, 1000, 12950), 4885);
});

Deno.test("deposit never exceeds the total and respects the card minimum", () => {
  assertEquals(suggestedDeposit([{ line_total_pence: 1000, quantity: 1, deposit_fixed_pence: 5000 }], 30, 0, 0, 1000), 1000);
  assertEquals(suggestedDeposit([{ line_total_pence: 50, quantity: 1 }], 30, 0, 0, 50), 30);   // 15 -> raised to 30p
  assertEquals(suggestedDeposit([{ line_total_pence: 20, quantity: 1 }], 30, 0, 0, 20), 20);   // total below 30p
  assertEquals(suggestedDeposit([], 30, 0, 0, 0), 0);
});

Deno.test("payment state transitions", () => {
  assertEquals(paymentState(10000, 3000, 0), "unpaid");
  assertEquals(paymentState(10000, 3000, 2000), "unpaid");
  assertEquals(paymentState(10000, 3000, 3000), "deposit_paid");
  assertEquals(paymentState(10000, 3000, 10000), "paid");
});

Deno.test("an order is confirmed only when the deposit is covered", () => {
  const o = { status: "awaiting_deposit", total_pence: 10000, deposit_pence: 3000, amount_paid_pence: 0 };
  assertEquals(afterPayment(o, 2999).status, "awaiting_deposit");
  assertEquals(afterPayment(o, 3000), { amount_paid_pence: 3000, payment_status: "deposit_paid", status: "confirmed", confirmed: true });
  // a pending request can never be confirmed by money arriving
  assertEquals(afterPayment({ ...o, status: "pending_approval" }, 3000).status, "pending_approval");
  // balance payment on a confirmed order: fully paid, status unchanged
  assertEquals(afterPayment({ ...o, status: "preparing", amount_paid_pence: 3000 }, 7000), { amount_paid_pence: 10000, payment_status: "paid", status: "preparing", confirmed: false });
});

Deno.test("what can be paid online", () => {
  assertEquals(payable({ status: "pending_approval", total_pence: 10000, deposit_pence: null, amount_paid_pence: 0 }), { deposit: 0, balance: 0, outstanding: 10000 });
  assertEquals(payable({ status: "awaiting_deposit", total_pence: 10000, deposit_pence: 3000, amount_paid_pence: 0 }), { deposit: 3000, balance: 0, outstanding: 10000 });
  assertEquals(payable({ status: "confirmed", total_pence: 10000, deposit_pence: 3000, amount_paid_pence: 3000 }), { deposit: 0, balance: 7000, outstanding: 7000 });
  assertEquals(payable({ status: "declined", total_pence: 10000, deposit_pence: 3000, amount_paid_pence: 0 }), { deposit: 0, balance: 0, outstanding: 10000 });
});
