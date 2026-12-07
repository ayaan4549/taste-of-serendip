// Office Lunch checkout input: everything from the browser is untrusted.
// This keeps only the fields the database function needs, checks their shape, and builds the payload.
// Prices, totals (other than the total the customer was shown, used only for comparison), account ids and
// test flags from the browser are never passed on.

export class CheckoutError extends Error {
  constructor(message: string, public code: string, public status = 400) { super(message); }
}

const MEALS = ["vegetarian", "chicken", "fish", "beef"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const POSTCODE = /^[A-Z]{1,2}[0-9][0-9A-Z]?\s?[0-9][A-Z]{2}$/;
const KEY = /^[A-Za-z0-9_-]{16,100}$/;
export const MAX_DAYS = 10;

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const fail = (message: string, code = "INVALID"): never => { throw new CheckoutError(message, code); };

export function normalisePostcode(raw: unknown): string | null {
  const p = String(raw ?? "").toUpperCase().replace(/\s+/g, "");
  if (!POSTCODE.test(p)) return null;
  return `${p.slice(0, -3)} ${p.slice(-3)}`;
}
export const districtOf = (postcode: string) => postcode.split(" ")[0];

export interface OlPayload {
  idempotency_key: string;
  basket_fingerprint: string;
  is_test: boolean;
  fulfilment: "delivery" | "collection";
  payment_choice: "pay_on_delivery" | "pay_on_collection";
  customer: { name: string; email: string; phone: string; business_name: string | null };
  address: { line1: string; line2: string | null; city: string | null; postcode: string; instructions: string | null } | null;
  collection_notes: string | null;
  days: { date: string; window_id: string; notes: string | null; meals: { meal_type: string; quantity: number; names: string[] }[] }[];
  expected_total_pence: number;
  confirm_duplicate: boolean;
}

/** Builds the database payload from an untrusted body. `isTest` must come from the authorisation step, not the body. */
export async function buildPayload(body: Record<string, any>, isTest: boolean): Promise<OlPayload> {
  const key = String(body.idempotency_key ?? "");
  if (!KEY.test(key)) fail("Please refresh the page and try again.", "BAD_KEY");

  const fulfilment = body.fulfilment === "delivery" ? "delivery" : body.fulfilment === "collection" ? "collection" : fail("Please choose delivery or collection.", "FULFILMENT");
  if (body.payment_choice === "card") fail("Card payment isn't available yet. Please choose Pay on Collection or Pay on Delivery.", "CARD_UNAVAILABLE");
  const expectedChoice = fulfilment === "delivery" ? "pay_on_delivery" : "pay_on_collection";
  if (body.payment_choice !== expectedChoice) fail(fulfilment === "delivery" ? "Delivery orders are paid on delivery." : "Collection orders are paid on collection.", "PAYMENT_CHOICE");

  const c = body.customer ?? {};
  const name = str(c.name, 100), email = str(c.email, 254).toLowerCase(), phone = str(c.phone, 30), business = str(c.business_name, 120);
  if (!name) fail("Please enter your name.", "NAME");
  if (!EMAIL.test(email)) fail("Please enter a valid email address.", "EMAIL");
  if (phone.replace(/[^\d]/g, "").length < 6) fail("Please enter a valid phone number.", "PHONE");

  let address: OlPayload["address"] = null;
  if (fulfilment === "delivery") {
    const a = body.address ?? {};
    const line1 = str(a.line1, 200), postcode = normalisePostcode(a.postcode);
    if (!business) fail("Please enter the business name for delivery.", "BUSINESS");
    if (!line1) fail("Please enter the delivery address.", "ADDRESS");
    if (!postcode) fail("Please enter a valid UK postcode.", "POSTCODE");
    address = { line1, line2: str(a.line2, 200) || null, city: str(a.city, 100) || null, postcode: postcode!, instructions: str(a.instructions, 500) || null };
  }

  if (!Array.isArray(body.days) || body.days.length === 0) fail("Your basket is empty.", "EMPTY");
  if (body.days.length > MAX_DAYS) fail(`You can order up to ${MAX_DAYS} days in one checkout.`, "TOO_MANY_DAYS");
  const seen = new Set<string>();
  const days = (body.days as any[]).map((d) => {
    const date = String(d?.date ?? "");
    if (!DATE.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) fail("One of the dates isn't valid.", "DATE");
    if (seen.has(date)) fail("Each day can appear only once.", "DUPLICATE_DAY");
    seen.add(date);
    const window_id = String(d?.window_id ?? "");
    if (!UUID.test(window_id)) fail(`Please choose a ${fulfilment} time for every day.`, "WINDOW");
    if (!Array.isArray(d.meals) || d.meals.length === 0) fail("Each day needs at least one meal.", "EMPTY_DAY");
    const types = new Set<string>();
    const meals = (d.meals as any[]).map((m) => {
      const t = String(m?.meal_type ?? "");
      if (!(MEALS as readonly string[]).includes(t)) fail("One of the meals isn't recognised.", "MEAL");
      if (types.has(t)) fail("Each meal type can appear once per day.", "MEAL");
      types.add(t);
      const quantity = Number(m.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 500) fail("Quantities must be whole numbers from 1 to 500.", "QUANTITY");
      const names = (Array.isArray(m.names) ? m.names : []).slice(0, quantity).map((n: unknown) => str(n, 60));
      return { meal_type: t, quantity, names };
    });
    return { date, window_id, notes: str(d.notes, 300) || null, meals };
  }).sort((a, b) => a.date.localeCompare(b.date));

  const expected = Number(body.expected_total_pence);
  if (!Number.isInteger(expected) || expected < 0) fail("Please review your order and try again.", "TOTAL");
  if (isTest && !email.endsWith("@example.invalid")) fail("Test orders must use an @example.invalid email address.", "TEST_EMAIL");

  const payload: OlPayload = {
    idempotency_key: key, basket_fingerprint: "", is_test: isTest, fulfilment, payment_choice: expectedChoice,
    customer: { name, email, phone, business_name: business || null }, address,
    collection_notes: fulfilment === "collection" ? str(body.collection_notes, 500) || null : null,
    days, expected_total_pence: expected, confirm_duplicate: body.confirm_duplicate === true,
  };
  // The basket fingerprint is worked out here, from the cleaned order, so a repeat with a changed basket is caught.
  payload.basket_fingerprint = await sha256(JSON.stringify({ f: fulfilment, e: email, p: address?.postcode ?? null, t: isTest, d: days.map((d) => [d.date, d.window_id, d.meals.map((m) => [m.meal_type, m.quantity])]) }));
  return payload;
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Turns database errors into customer-facing answers. */
export function mapDbError(e: { code?: string; message?: string }): CheckoutError {
  const msg = e.message ?? "";
  const ol = msg.match(/(OL_[A-Z_]+):\s*(.*)$/s);
  if (ol) {
    const code = ol[1].replace(/^OL_/, "");
    const status = ["LEGACY_ACTIVE", "OFF", "NOT_CONFIGURED"].includes(code) ? 503 : code === "TEST_NOT_ALLOWED" ? 403 : ["FULL", "WINDOW_FULL", "MEAL_FULL", "SOLD_OUT", "PRICE_CHANGED", "POSSIBLE_DUPLICATE", "KEY_REUSED"].includes(code) ? 409 : 400;
    const text = ol[2].trim();
    return new CheckoutError(text.charAt(0).toUpperCase() + text.slice(1), code, status);
  }
  if (e.code === "55P03" || /lock timeout/i.test(msg)) return new CheckoutError("We're very busy right now. Nothing has been ordered yet. Please try again in a moment.", "BUSY", 503);
  if (e.code === "57014" || /statement timeout/i.test(msg)) return new CheckoutError("That took too long. Nothing has been ordered yet. Please try again.", "TIMEOUT", 503);
  if (["PGRST202", "42883", "PGRST205", "42P01"].includes(e.code ?? "")) return new CheckoutError("Office Lunch ordering isn't available yet.", "NOT_AVAILABLE", 503);
  return new CheckoutError("Something went wrong. Nothing has been ordered. Please try again.", "SERVER", 500);
}
