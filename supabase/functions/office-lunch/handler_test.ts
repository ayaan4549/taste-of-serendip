// Fast tests of the office-lunch handler with a mocked database. Run: deno test --node-modules-dir=none office-lunch/
import { handle, type Db } from "./handler.ts";
import type { AuthDeps } from "./auth.ts";

const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const WINDOW = "bbbbbbbb-0000-0000-0000-000000000001";
const users: Record<string, { id: string; email: string }> = { "tok-ann": { id: "aaaa-ann", email: "ann@x.co" }, "tok-admin": { id: "1111-admin", email: "a@example.invalid" } };
const auth: AuthDeps = { anonKey: "anon", getUser: async (t) => users[t] ?? null, isAdmin: async (id) => id === "1111-admin" };

function mockDb(over: Partial<Db> = {}) {
  const calls: { payload: any; caller: string | null }[] = [];
  const notified: string[] = [];
  const db: Db = {
    placeCheckout: async (payload, caller) => { calls.push({ payload, caller }); return { reference: "OL-1", total_pence: 1898, already_submitted: false, days: [{ date: "2026-12-08", order_id: "o1", order_number: "TOS-1", total_pence: 1898 }] }; },
    activeWindows: async () => [{ id: WINDOW, kind: "collection", start_time: "12:00:00", end_time: "12:30:00", weekdays: [1, 2, 3, 4, 5] }, { id: "w2", kind: "delivery", start_time: "11:30:00", end_time: "12:30:00", weekdays: [1, 2] }],
    zoneForDistrict: async (d) => (d === "G2" ? { name: "City", fee_pence: 300, minimum_type: "meals", minimum_amount: 3 } : null),
    publicSettings: async () => ({ delivery: false, collection: true, ordering_enabled: true }),
    orderLinks: async (orders) => Object.fromEntries(orders.map((o) => [o.id, `https://site/order/view?order=${o.order_number}&token=t`])),
    notifyStaff: async (ref) => { notified.push(ref); },
    ...over,
  };
  return { db, calls, notified };
}
const req = (body: unknown, token?: string) => new Request("https://f/office-lunch", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });
const order = (extra: Record<string, unknown> = {}) => ({
  action: "place", idempotency_key: "key-0123456789abcdef", fulfilment: "collection", payment_choice: "pay_on_collection",
  customer: { name: "Ann", email: "ann@x.co", phone: "07123 456789" },
  days: [{ date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "chicken", quantity: 2, names: ["Sarah", "John", "extra name"] }] }],
  expected_total_pence: 1898, ...extra,
});

Deno.test("H01 options: lists only offered fulfilment's windows; never zones or fees", async () => {
  const { db } = mockDb();
  const r = await handle(req({ action: "options" }), db, auth);
  const w = r.body.windows as any[];
  assert(r.status === 200 && w.length === 1 && w[0].kind === "collection" && !("fee_pence" in r.body), JSON.stringify(r.body));
});
Deno.test("H02 postcode: in area returns fee and minimum; out of area says so", async () => {
  const { db } = mockDb();
  const a = await handle(req({ action: "check_postcode", postcode: "g2 4ab" }), db, auth);
  assert(a.body.deliverable === true && a.body.fee_pence === 300 && a.body.postcode === "G2 4AB", JSON.stringify(a.body));
  const b = await handle(req({ action: "check_postcode", postcode: "G61 1AA" }), db, auth);
  assert(b.body.deliverable === false, "out of area");
  const c = await handle(req({ action: "check_postcode", postcode: "nonsense" }), db, auth);
  assert(c.status === 400 && c.body.code === "POSTCODE", "invalid postcode");
});
Deno.test("H03 multi-date order: payload is rebuilt; browser prices, totals per line, user_id and is_test are dropped", async () => {
  const { db, calls } = mockDb();
  const r = await handle(req(order({ user_id: "bbbb-bob", is_test: true, _caller: "1111-admin", unit_price_pence: 1, total_pence: 1,
    days: [{ date: "2026-12-09", window_id: WINDOW, meals: [{ meal_type: "beef", quantity: 1, unit_price_pence: 1 }] }, { date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "chicken", quantity: 2, names: ["Sarah", "John", "extra"] }] }] }), "tok-ann"), db, auth);
  const p = calls[0].payload;
  assert(r.status === 200, JSON.stringify(r.body));
  assert(calls[0].caller === "aaaa-ann", "caller from token");
  assert(p.is_test === false && !("user_id" in p) && !("_caller" in p) && !JSON.stringify(p).includes("unit_price"), "untrusted fields dropped");
  assert(p.days[0].date === "2026-12-08" && p.days[1].date === "2026-12-09", "days sorted");
  assert(p.days[0].meals[0].names.length === 2, "names capped at quantity");
  assert(p.basket_fingerprint.length === 64, "server fingerprint");
});
Deno.test("H04 guest: no account; forged token refused", async () => {
  const { db, calls } = mockDb();
  await handle(req(order()), db, auth);
  assert(calls[0].caller === null, "guest has no account");
  const f = await handle(req(order(), "forged"), db, auth);
  assert(f.status === 401 && f.body.code === "SESSION_INVALID", "forged token refused");
});
Deno.test("H05 test orders: customer and guest refused before the database; admin allowed only with @example.invalid", async () => {
  const { db, calls } = mockDb();
  const c = await handle(req(order({ test: true, customer: { name: "A", email: "t@example.invalid", phone: "0712345678" } }), "tok-ann"), db, auth);
  const g = await handle(req(order({ test: true, customer: { name: "A", email: "t@example.invalid", phone: "0712345678" } })), db, auth);
  assert(c.status === 403 && g.status === 403 && calls.length === 0, "refused before DB");
  const bad = await handle(req(order({ test: true })), db, auth);
  assert(bad.status === 403, "guest test refused");
  const a = await handle(req(order({ test: true, customer: { name: "QA", email: "qa@example.invalid", phone: "0712345678" } }), "tok-admin"), db, auth);
  assert(a.status === 200 && calls[0].payload.is_test === true && calls[0].caller === "1111-admin", "admin test");
  const e = await handle(req(order({ test: true }), "tok-admin"), db, auth);
  assert(e.status === 400 && e.body.code === "TEST_EMAIL", "admin test needs example.invalid");
});
Deno.test("H06 test orders never notify staff; genuine orders do", async () => {
  const m = mockDb();
  await handle(req(order({ test: true, customer: { name: "QA", email: "qa@example.invalid", phone: "0712345678" } }), "tok-admin"), m.db, auth);
  assert(m.notified.length === 0, "no notification for tests");
  await handle(req(order()), m.db, auth);
  assert(m.notified.length === 1, "genuine notified");
});
Deno.test("H07 payment choices: card unavailable; choice must match fulfilment", async () => {
  const { db, calls } = mockDb();
  const card = await handle(req(order({ payment_choice: "card" })), db, auth);
  const mismatch = await handle(req(order({ payment_choice: "pay_on_delivery" })), db, auth);
  assert(card.body.code === "CARD_UNAVAILABLE" && mismatch.body.code === "PAYMENT_CHOICE" && calls.length === 0, "refused before DB");
});
Deno.test("H08 validation: delivery needs business, address, valid postcode; days and quantities checked", async () => {
  const { db } = mockDb();
  const del = (a: unknown, b?: string) => handle(req(order({ fulfilment: "delivery", payment_choice: "pay_on_delivery", customer: { name: "A", email: "a@b.co", phone: "0712345678", business_name: b }, address: a })), db, auth);
  assert((await del({ line1: "1 Rd", postcode: "G2 4AB" })).body.code === "BUSINESS", "business required");
  assert((await del({ postcode: "G2 4AB" }, "Acme")).body.code === "ADDRESS", "address required");
  assert((await del({ line1: "1 Rd", postcode: "XX" }, "Acme")).body.code === "POSTCODE", "postcode");
  const codes = await Promise.all([
    handle(req(order({ days: [] })), db, auth), handle(req(order({ days: Array.from({ length: 11 }, (_, i) => ({ date: `2026-12-${10 + i}`, window_id: WINDOW, meals: [{ meal_type: "beef", quantity: 1 }] })) })), db, auth),
    handle(req(order({ days: [{ date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "beef", quantity: 0 }] }] })), db, auth),
    handle(req(order({ days: [{ date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "pork", quantity: 1 }] }] })), db, auth),
    handle(req(order({ days: [{ date: "2026-12-08", window_id: "x", meals: [{ meal_type: "beef", quantity: 1 }] }] })), db, auth),
    handle(req(order({ days: [{ date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "beef", quantity: 1 }] }, { date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "beef", quantity: 1 }] }] })), db, auth),
    handle(req(order({ idempotency_key: "short" })), db, auth), handle(req(order({ customer: { name: "A", email: "bad", phone: "0712345678" } })), db, auth),
  ]);
  assert(codes.map((c) => c.body.code).join() === "EMPTY,TOO_MANY_DAYS,QUANTITY,MEAL,WINDOW,DUPLICATE_DAY,BAD_KEY,EMAIL", codes.map((c) => c.body.code).join());
});
Deno.test("H09 database answers become clear messages with the right status", async () => {
  const cases: [string, string, number, string?][] = [
    ["OL_DEADLINE: ordering for Mon 07 Dec has closed.", "DEADLINE", 400], ["OL_FULL: only 2 meals left on Tue 08 Dec.", "FULL", 409],
    ["OL_MINIMUM: Tue 08 Dec needs at least 3 meals for delivery.", "MINIMUM", 400], ["OL_PRICE_CHANGED: the total is now £23.98.", "PRICE_CHANGED", 409],
    ["OL_POSSIBLE_DUPLICATE: you placed OL-X for these dates a few minutes ago.", "POSSIBLE_DUPLICATE", 409], ["OL_LEGACY_ACTIVE: not possible yet.", "LEGACY_ACTIVE", 503],
    ["canceling statement due to lock timeout", "BUSY", 503, "55P03"], ["Could not find the function public.ol_place_checkout", "NOT_AVAILABLE", 503, "PGRST202"], ["boom", "SERVER", 500],
  ];
  for (const [message, code, status, pg] of cases) {
    const { db } = mockDb({ placeCheckout: async () => { throw { message, code: pg }; } });
    const r = await handle(req(order()), db, auth);
    assert(r.status === status && r.body.code === code, `${message} -> ${r.status} ${r.body.code}`);
    assert(!String(r.body.error).includes("OL_"), "no internal codes shown");
  }
});
Deno.test("H10 repeated request: already-submitted result passed back, staff not notified twice", async () => {
  const m = mockDb({ placeCheckout: async () => ({ reference: "OL-1", total_pence: 1898, already_submitted: true, days: [{ date: "2026-12-08", order_id: "o1", order_number: "TOS-1", total_pence: 1898 }] }) });
  const r = await handle(req(order()), m.db, auth);
  assert(r.body.already_submitted === true && r.body.reference === "OL-1" && m.notified.length === 0, "repeat");
});
Deno.test("H11 the same basket gives the same fingerprint; a changed basket a different one", async () => {
  const { db, calls } = mockDb();
  await handle(req(order()), db, auth); await handle(req(order()), db, auth);
  await handle(req(order({ days: [{ date: "2026-12-08", window_id: WINDOW, meals: [{ meal_type: "chicken", quantity: 3 }] }] })), db, auth);
  assert(calls[0].payload.basket_fingerprint === calls[1].payload.basket_fingerprint && calls[1].payload.basket_fingerprint !== calls[2].payload.basket_fingerprint, "fingerprints");
});
Deno.test("H12 not installed: options reports unavailable", async () => {
  const { db } = mockDb({ publicSettings: async () => null });
  const r = await handle(req({ action: "options" }), db, auth);
  assert(r.status === 503 && r.body.code === "NOT_AVAILABLE", "unavailable");
});
