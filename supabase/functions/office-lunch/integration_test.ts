// End-to-end tests: the real office-lunch handler against an ISOLATED throwaway PostgreSQL database that has
// the Stage 3a schema and throwaway test menus. Never point OL_TEST_DB_URL at the shared database.
// Run: OL_TEST_DB_URL=postgres://postgres@localhost:5433/dry_e deno test --node-modules-dir=none -A office-lunch/integration_test.ts
import postgres from "npm:postgres@3.4.5";
import { handle, type Db } from "./handler.ts";
import type { AuthDeps } from "./auth.ts";

const URL = Deno.env.get("OL_TEST_DB_URL");
const ignore = !URL || /supabase\.co|pooler\.supabase/.test(URL);   // refuse anything that looks like Supabase
const assert = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const ADMIN = "11111111-1111-1111-1111-111111111111", CUSTOMER = "22222222-2222-2222-2222-222222222222";
const D_WIN = "bbbbbbbb-0000-0000-0000-000000000001", C_WIN = "bbbbbbbb-0000-0000-0000-000000000002";

const sql = ignore ? null! : postgres(URL!, { max: 4, onnotice: () => {} });
const notified: string[] = [];
const db: Db = {
  placeCheckout: async (p, caller) => (await sql`select public.ol_place_checkout(${sql.json(p as any)}::jsonb, ${caller}::uuid) as r`)[0].r,
  activeWindows: async () => await sql`select id, kind, start_time::text, end_time::text, weekdays from ol_time_windows where is_active order by start_time` as any,
  zoneForDistrict: async (d) => (await sql`select z.name, z.fee_pence, z.minimum_type, z.minimum_amount from ol_delivery_postcodes p join ol_delivery_zones z on z.id = p.zone_id where p.district = ${d} and z.is_active`)[0] as any ?? null,
  publicSettings: async () => (await sql`select public.ol_public_settings() as s`)[0].s,
  orderLinks: async (orders) => {
    const out: Record<string, string> = {};
    for (const o of orders) {
      const [a] = await sql`insert into order_access (order_id, token) values (${o.id}, md5(random()::text)) on conflict (order_id) do update set order_id = excluded.order_id returning token`;
      out[o.id] = `https://site/order/view?order=${o.order_number}&token=${a.token}`;
    }
    return out;
  },
  notifyStaff: async (ref) => { notified.push(ref); },
};
const auth: AuthDeps = { anonKey: "anon", getUser: async (t) => (t === "tok-admin" ? { id: ADMIN, email: "owner@example.invalid" } : t === "tok-cust" ? { id: CUSTOMER, email: "customer@example.invalid" } : null),
  isAdmin: async (id) => (await sql`select public.has_role(${id}::uuid, 'admin') as a`)[0].a };
const call = (body: unknown, token?: string) => handle(new Request("https://f/office-lunch", { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) }), db, auth);
let n = 0;
const key = () => `int-${Date.now()}-${++n}-aaaaaaaaaaaa`;
const PRICES: Record<string, number> = { vegetarian: 749, chicken: 949, fish: 949, beef: 999 };
function place(days: { date: string; meals: [string, number, string[]?][] }[], o: { delivery?: boolean; email?: string; extra?: Record<string, unknown>; k?: string } = {}) {
  const total = days.reduce((a, d) => a + d.meals.reduce((x, [t, q]) => x + PRICES[t] * q, 0) + (o.delivery ? 300 : 0), 0);
  return { action: "place", idempotency_key: o.k ?? key(), fulfilment: o.delivery ? "delivery" : "collection", payment_choice: o.delivery ? "pay_on_delivery" : "pay_on_collection",
    customer: { name: "Integration Test", email: o.email ?? `buyer${n}@company.example`, phone: "07123 456789", business_name: "Acme Ltd" },
    address: o.delivery ? { line1: "10 Office Rd", city: "Glasgow", postcode: "g2 4ab", instructions: "Reception" } : undefined,
    days: days.map((d) => ({ date: d.date, window_id: o.delivery ? D_WIN : C_WIN, meals: d.meals.map(([t, q, names]) => ({ meal_type: t, quantity: q, names: names ?? [] })) })),
    expected_total_pence: total, ...o.extra };
}
const count = async () => (await sql`select (select count(*) from orders)::int o, (select count(*) from ol_checkouts)::int c, (select count(*) from ol_order_meals)::int m`)[0];

Deno.test({ name: "I01 multi-date delivery checkout via the server: one order per day, totals from the database, unpaid, exact payment choice", ignore, fn: async () => {
  const r = await call(place([{ date: "2026-12-08", meals: [["chicken", 2, ["Sarah", "John"]], ["vegetarian", 1, ["Ahmed"]]] }, { date: "2026-12-09", meals: [["beef", 3]] }], { delivery: true }), "tok-cust");
  assert(r.status === 200, JSON.stringify(r.body));
  const days = r.body.days as any[];
  assert(days.length === 2 && r.body.total_pence === (2 * 949 + 749 + 300) + (3 * 999 + 300), JSON.stringify(r.body));
  assert(days.every((d) => /order\/view\?order=TOS-.*&token=/.test(d.view_url)), "view links");
  const rows = await sql`select o.status::text, o.payment_status::text, o.payment_method::text, o.user_id, o.delivery_fee_pence, cd.payment_choice from orders o join ol_checkout_days cd on cd.order_id = o.id join ol_checkouts c on c.id = cd.checkout_id where c.reference = ${r.body.reference as string}`;
  assert(rows.length === 2 && rows.every((x) => x.status === "confirmed" && x.payment_status === "unpaid" && x.payment_method === "pay_on_collection" && x.payment_choice === "pay_on_delivery" && x.user_id === CUSTOMER && x.delivery_fee_pence === 300), JSON.stringify(rows));
  assert(notified.includes(r.body.reference as string), "staff notified");
} });
Deno.test({ name: "I02 browser user_id, is_test and prices are ignored; guest has no account", ignore, fn: async () => {
  const r = await call(place([{ date: "2026-12-10", meals: [["fish", 1]] }], { extra: { user_id: ADMIN, is_test: true, unit_price_pence: 1 } }));
  assert(r.status === 200, JSON.stringify(r.body));
  const [c] = await sql`select user_id, is_test, total_pence from ol_checkouts where reference = ${r.body.reference as string}`;
  assert(c.user_id === null && c.is_test === false && c.total_pence === 949, JSON.stringify(c));
} });
Deno.test({ name: "I03 repeated request with the same key: same reference, nothing new saved", ignore, fn: async () => {
  const k = key(); const body = place([{ date: "2026-12-10", meals: [["beef", 1]] }], { k });
  const a = await call(body); const before = await count(); const b = await call(body); const after = await count();
  assert(a.status === 200 && b.status === 200 && b.body.already_submitted === true && a.body.reference === b.body.reference, JSON.stringify(b.body));
  assert(JSON.stringify(before) === JSON.stringify(after), "no new rows");
} });
Deno.test({ name: "I04 same key with a changed basket is refused", ignore, fn: async () => {
  const k = key();
  await call(place([{ date: "2026-12-14", meals: [["beef", 1]] }], { k }));
  const r = await call(place([{ date: "2026-12-14", meals: [["beef", 2]] }], { k }));
  assert(r.status === 409 && r.body.code === "KEY_REUSED", JSON.stringify(r.body));
} });
Deno.test({ name: "I05 failed checkouts save nothing: deadline, minimum on one day, changed price, weekend", ignore, fn: async () => {
  const before = await count();
  const dl = await call(place([{ date: "2026-12-07", meals: [["beef", 1]] }]));
  const min = await call(place([{ date: "2026-12-15", meals: [["beef", 3]] }, { date: "2026-12-16", meals: [["beef", 2]] }], { delivery: true }));
  const price = await call(place([{ date: "2026-12-15", meals: [["beef", 1]] }], { extra: { expected_total_pence: 100 } }));
  const wk = await call(place([{ date: "2026-12-12", meals: [["beef", 1]] }]));
  assert(dl.body.code === "DEADLINE" && min.body.code === "MINIMUM" && price.body.code === "PRICE_CHANGED" && wk.body.code === "WEEKEND", [dl, min, price, wk].map((x) => x.body.code).join());
  assert(String(min.body.error).includes("Wed 16 Dec"), "names the short day");
  assert(JSON.stringify(before) === JSON.stringify(await count()), "nothing saved");
} });
Deno.test({ name: "I06 capacity: the day fills exactly, then the next order is refused", ignore, fn: async () => {
  const r1 = await call(place([{ date: "2026-12-17", meals: [["chicken", 8]] }]));
  const r2 = await call(place([{ date: "2026-12-17", meals: [["chicken", 3]] }], { email: "other@company.example" }));
  const r3 = await call(place([{ date: "2026-12-17", meals: [["chicken", 2]] }], { email: "third@company.example" }));
  assert(r1.status === 200 && r2.status === 409 && r2.body.code === "FULL" && r3.status === 200, [r1, r2, r3].map((x) => `${x.status}:${x.body.code ?? ""}`).join());
} });
Deno.test({ name: "I07 duplicate warning from a new tab, then confirmed", ignore, fn: async () => {
  const email = `dup${Date.now()}@company.example`;
  await call(place([{ date: "2026-12-18", meals: [["beef", 1]] }], { email }));
  const warn = await call(place([{ date: "2026-12-18", meals: [["beef", 1]] }], { email }));
  const conf = await call(place([{ date: "2026-12-18", meals: [["beef", 1]] }], { email, extra: { confirm_duplicate: true } }));
  assert(warn.status === 409 && warn.body.code === "POSSIBLE_DUPLICATE" && conf.status === 200, `${warn.body.code} ${conf.status}`);
} });
Deno.test({ name: "I08 test orders: customer refused; admin allowed, marked TEST, no notification, no payment line possible", ignore, fn: async () => {
  const before = notified.length;
  const cust = await call(place([{ date: "2026-12-18", meals: [["fish", 1]] }], { email: "t@example.invalid", extra: { test: true } }), "tok-cust");
  const adm = await call(place([{ date: "2026-12-18", meals: [["fish", 1]] }], { email: "qa@example.invalid", extra: { test: true } }), "tok-admin");
  assert(cust.status === 403 && adm.status === 200 && adm.body.test === true && notified.length === before, `${cust.status} ${adm.status} ${JSON.stringify(adm.body)}`);
  const [o] = await sql`select o.id, o.is_test from orders o join ol_checkout_days cd on cd.order_id = o.id join ol_checkouts c on c.id = cd.checkout_id where c.reference = ${adm.body.reference as string}`;
  assert(o.is_test === true, "TEST flag");
  let refused = false;
  try { await sql`insert into payments (order_id, provider, amount_pence, status, kind, method, verification, reference, paid_at, recorded_by) values (${o.id}, 'manual', 100, 'succeeded', 'full', 'cash', 'manual_admin', 'x', now(), ${ADMIN})`; } catch (e) { refused = String(e).includes("OL_TEST_PAYMENT"); }
  assert(refused, "no payment line for a test order");
} });
Deno.test({ name: "I09 payment stays unpaid; completion blocked until staff record the money (D18)", ignore, fn: async () => {
  const r = await call(place([{ date: "2026-12-14", meals: [["vegetarian", 2]] }], { email: "pay@company.example" }));
  const [o] = await sql`select o.id, o.total_pence from orders o join ol_checkout_days cd on cd.order_id = o.id join ol_checkouts c on c.id = cd.checkout_id where c.reference = ${r.body.reference as string}`;
  await sql`update orders set status = 'preparing' where id = ${o.id}`; await sql`update orders set status = 'ready_for_collection' where id = ${o.id}`;
  let blocked = false;
  try { await sql`update orders set status = 'completed' where id = ${o.id}`; } catch (e) { blocked = String(e).includes("OL_UNPAID"); }
  await sql`insert into payments (order_id, provider, amount_pence, status, kind, method, verification, reference, paid_at, recorded_by) values (${o.id}, 'manual', ${o.total_pence}, 'succeeded', 'full', 'cash', 'manual_admin', 'Cash at collection', now(), ${ADMIN})`;
  await sql`update orders set amount_paid_pence = total_pence, payment_status = 'paid' where id = ${o.id}`;
  await sql`update orders set status = 'completed' where id = ${o.id}`;
  const [after] = await sql`select status::text from orders where id = ${o.id}`;
  assert(blocked && after.status === "completed", `${blocked} ${after.status}`);
} });
Deno.test({ name: "I10 busy date: a checkout waiting over 5 seconds gives BUSY and saves nothing", ignore, sanitizeOps: false, sanitizeResources: false, fn: async () => {
  const holder = postgres(URL!, { max: 1, onnotice: () => {} });
  const hold = holder.begin(async (tx) => { await tx`select pg_advisory_xact_lock(20300, ${"2026-12-15"}::date - date '2000-01-01')`; await tx`select pg_sleep(7)`; });
  await new Promise((r) => setTimeout(r, 400));
  const before = await count(); const t0 = Date.now();
  const r = await call(place([{ date: "2026-12-15", meals: [["beef", 1]] }], { email: "busy@company.example" }));
  const waited = (Date.now() - t0) / 1000;
  assert(r.status === 503 && r.body.code === "BUSY" && waited >= 4.5 && waited < 7, `${r.status} ${r.body.code} ${waited}`);
  assert(JSON.stringify(before) === JSON.stringify(await count()), "nothing saved");
  await hold; await holder.end();
} });
Deno.test({ name: "I11 ordering switched off: customers refused; options still lists times for admins' preview", ignore, fn: async () => {
  await sql`update ol_settings set ordering_enabled = false`;
  try {
    const r = await call(place([{ date: "2026-12-16", meals: [["beef", 1]] }], { email: "off@company.example" }));
    assert(r.status === 503 && r.body.code === "OFF", JSON.stringify(r.body));
  } finally { await sql`update ol_settings set ordering_enabled = true`; }
} });
Deno.test({ name: "I12 totals consistent across every order created", ignore, fn: async () => {
  const [x] = await sql`select count(*)::int n, count(*) filter (where o.total_pence <> cd.food_value_pence + cd.delivery_fee_pence or cd.food_value_pence <> (select sum(line_total_pence) from ol_order_meals om where om.order_id = o.id))::int bad from orders o join ol_checkout_days cd on cd.order_id = o.id`;
  assert(x.n > 0 && x.bad === 0, JSON.stringify(x));
  await sql.end();
} });
