import { AuthError, buildCheckoutCall, resolveCaller, type AuthDeps } from "./auth.ts";

const ANON = "public-anon-key";
const USERS: Record<string, { id: string; email: string }> = {
  "token-customer-ann": { id: "aaaa-ann", email: "ann@company.example" },
  "token-customer-bob": { id: "bbbb-bob", email: "bob@company.example" },
  "token-admin-thuan": { id: "1111-admin", email: "owner@example.invalid" },
};
const deps: AuthDeps = { anonKey: ANON, getUser: async (t) => USERS[t] ?? null, isAdmin: async (id) => id === "1111-admin" };
const req = (auth?: string) => new Request("https://x/functions/v1/office-lunch", { method: "POST", headers: auth ? { Authorization: auth } : {} });
const body = (extra: Record<string, unknown> = {}) => ({ idempotency_key: "k".repeat(20), customer: { email: "ann@company.example" }, days: [], ...extra });
function assert(c: boolean, msg: string) { if (!c) throw new Error(msg); }
async function rejects(f: () => unknown, code: string) { try { await f(); } catch (e) { assert(e instanceof AuthError && e.code === code, `expected ${code}, got ${(e as Error).message}`); return; } throw new Error(`expected ${code}, nothing thrown`); }

Deno.test("A1 guest with no header: no account", async () => { const c = await resolveCaller(req(), deps); assert(c.id === null && !c.isAdmin && c.kind === "guest", "guest"); });
Deno.test("A2 guest sending only the public key: no account", async () => { const c = await resolveCaller(req(`Bearer ${ANON}`), deps); assert(c.id === null && c.kind === "guest", "anon key"); });
Deno.test("A3 signed-in customer: account comes from the verified token", async () => { const c = await resolveCaller(req("Bearer token-customer-ann"), deps); assert(c.id === "aaaa-ann" && !c.isAdmin, "ann"); });
Deno.test("A4 forged or expired token: refused, not treated as guest", async () => { await rejects(() => resolveCaller(req("Bearer forged.token.value"), deps), "SESSION_INVALID"); });
Deno.test("A5 customer puts another customer's user_id in the body: ignored", async () => {
  const c = await resolveCaller(req("Bearer token-customer-ann"), deps);
  const { payload, callerId } = buildCheckoutCall(body({ user_id: "bbbb-bob" }), c);
  assert(callerId === "aaaa-ann" && !("user_id" in payload), "user_id must come from the token only");
});
Deno.test("A6 guest puts a user_id in the body: still no account", async () => {
  const c = await resolveCaller(req(), deps); const { payload, callerId } = buildCheckoutCall(body({ user_id: "bbbb-bob" }), c);
  assert(callerId === null && !("user_id" in payload), "guest stays guest");
});
Deno.test("A7 customer asks for a test order (test: true): refused", async () => { const c = await resolveCaller(req("Bearer token-customer-ann"), deps); await rejects(() => buildCheckoutCall(body({ test: true, customer: { email: "x@example.invalid" } }), c), "TEST_NOT_ALLOWED"); });
Deno.test("A8 customer sends is_test: true directly: stripped, order is genuine", async () => {
  const c = await resolveCaller(req("Bearer token-customer-ann"), deps); const { payload } = buildCheckoutCall(body({ is_test: true }), c);
  assert(payload.is_test === false, "browser is_test must be ignored");
});
Deno.test("A9 guest asks for a test order: refused", async () => { const c = await resolveCaller(req(), deps); await rejects(() => buildCheckoutCall(body({ test: true, customer: { email: "x@example.invalid" } }), c), "TEST_NOT_ALLOWED"); });
Deno.test("A10 admin test order: allowed, only with @example.invalid", async () => {
  const c = await resolveCaller(req("Bearer token-admin-thuan"), deps);
  const { payload, callerId } = buildCheckoutCall(body({ test: true, customer: { email: "qa-1@example.invalid" } }), c);
  assert(payload.is_test === true && callerId === "1111-admin", "admin test");
  await rejects(() => buildCheckoutCall(body({ test: true, customer: { email: "real@company.example" } }), c), "TEST_EMAIL");
});
Deno.test("A11 a body trying to pass _caller is ignored", async () => {
  const c = await resolveCaller(req("Bearer token-customer-ann"), deps); const { payload, callerId } = buildCheckoutCall(body({ _caller: "1111-admin" }), c);
  assert(callerId === "aaaa-ann" && !("_caller" in payload), "_caller from body ignored");
});
Deno.test("A12 one customer's token can never act as another", async () => {
  const bob = await resolveCaller(req("Bearer token-customer-bob"), deps); const { callerId } = buildCheckoutCall(body({ user_id: "aaaa-ann" }), bob);
  assert(callerId === "bbbb-bob", "bob is bob");
});
