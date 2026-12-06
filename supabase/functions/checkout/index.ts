// Checkout server: available slots, price quotes and order creation.
// ALL prices are recalculated here from the database. Prices sent by the browser are never used.
import {
  addDays, adminClient, corsHeaders, dayOfWeek, json, londonNow, normalisePostcode, randomToken,
  sha256Hex, timeToMinutes, UserError,
} from "../_shared/common.ts";
import { sendOrderConfirmation } from "../_shared/email.ts";
import { notifyNewOrder } from "../_shared/notify.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

type Fulfilment = "collection" | "delivery";
interface CartLineIn {
  menu_item_id: string;
  variant_id?: string | null;
  quantity: number;
  extras?: { extra_id: string; quantity: number }[];
  special_instructions?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getSettings(db: SupabaseClient) {
  const { data, error } = await db.from("restaurant_settings").select("*").eq("id", 1).single();
  if (error || !data) throw new Error("Settings missing");
  return data;
}

function assertOrderingOpen(s: any, fulfilment?: Fulfilment) {
  if (!s.online_ordering_enabled) throw new UserError("Online ordering is paused at the moment. Please check back soon.", "ORDERING_PAUSED");
  if (s.kitchen_closed) throw new UserError(s.kitchen_closed_message || "The kitchen is closed at the moment.", "KITCHEN_CLOSED");
  if (fulfilment === "collection" && !s.collection_enabled) throw new UserError("Collection is not available right now.", "NO_COLLECTION");
  if (fulfilment === "delivery" && !s.delivery_enabled) throw new UserError("Delivery is not available right now. Collection may still be available.", "NO_DELIVERY");
}

// ---------------- Weekend set menu rules ----------------
interface CartRules {
  days: Set<number> | null;   // weekdays allowed by day-limited dishes
  names: string[];
  menus: any[];               // weekend_menus rows for dishes in the basket
  status: any[];              // weekend_menu_status rows (published menus, next 31 days)
}
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function cartRules(db: SupabaseClient, ids: string[]): Promise<CartRules> {
  const clean = [...new Set(ids)].filter((id) => UUID.test(String(id)));
  if (!clean.length) return { days: null, names: [], menus: [], status: [] };
  const [{ data: items }, { data: menus }] = await Promise.all([
    db.from("menu_items").select("id, name, available_days").in("id", clean),
    db.from("weekend_menus").select("*").in("menu_item_id", clean),
  ]);
  let days: Set<number> | null = null;
  const names: string[] = [];
  for (const it of (items ?? []) as { name: string; available_days: number[] | null }[]) {
    if (!it.available_days || !it.available_days.length) continue;
    names.push(it.name);
    const set = new Set<number>(it.available_days);
    const prev: Set<number> | null = days;
    days = prev ? new Set<number>([...prev].filter((d: number) => set.has(d))) : set;
  }
  const named = (menus ?? []).map((m: any) => ({ ...m, name: (items ?? []).find((i: any) => i.id === m.menu_item_id)?.name ?? "This set menu" }));
  let status: any[] = [];
  if (named.length) {
    const { data, error } = await db.rpc("weekend_menu_status", { _days: 31 });
    if (error) throw error;
    status = data ?? [];
  }
  return { days, names, menus: named, status };
}

function assertMenusOrderable(r: CartRules, f?: Fulfilment) {
  for (const m of r.menus) {
    if (!m.is_published) throw new UserError(`${m.name} is no longer available. Please remove it from your basket.`, "ITEM_UNAVAILABLE");
    if (m.ordering_paused) throw new UserError(`${m.name} is fully booked at the moment. Please remove it from your basket.`, "MENU_PAUSED");
    if (f === "collection" && !m.collection_enabled) throw new UserError(`${m.name} is available for delivery only.`, "MENU_NO_COLLECTION");
    if (f === "delivery" && !m.delivery_enabled) throw new UserError(`${m.name} is available for collection only.`, "MENU_NO_DELIVERY");
  }
}

// Why a date can't be used for the set menus in the basket (null = fine)
function menuDateProblem(r: CartRules, date: string, qty: Map<string, number>): string | null {
  for (const m of r.menus) {
    const row = r.status.find((x: any) => x.menu_item_id === m.menu_item_id && x.service_date === date);
    if (!row) return `${m.name} isn't available on that date.`;
    if (row.reason === "sold_out" || row.reason === "paused") return `${m.name} is sold out for that date.`;
    if (row.reason === "closed") return `Orders for ${m.name} on that date have closed.`;
    const want = qty.get(m.menu_item_id) ?? 1;
    if (row.remaining !== null && want > row.remaining)
      return row.remaining === 0 ? `${m.name} is sold out for that date.` : `Only ${row.remaining} of ${m.name} left for that date.`;
  }
  return null;
}

function menuSlotIds(r: CartRules, f: Fulfilment): Set<string> | null {
  let ids: Set<string> | null = null;
  for (const m of r.menus) {
    const list: string[] | null = f === "collection" ? m.collection_slot_ids : m.delivery_slot_ids;
    if (!list) continue;
    const set = new Set<string>(list);
    const prev: Set<string> | null = ids;
    ids = prev ? new Set<string>([...prev].filter((x: string) => set.has(x))) : set;
  }
  return ids;
}

// ---------------- Slots ----------------
async function availableSlots(db: SupabaseClient, s: any, fulfilment: Fulfilment, r: CartRules | null = null, qty: Map<string, number> = new Map()) {
  const now = londonNow();
  const allowedDays = r?.days ?? null;
  const slotIds = r ? menuSlotIds(r, fulfilment) : null;
  // Set menus can be ordered further ahead than everyday dishes
  const ahead = r?.menus.length ? Math.max(s.max_days_ahead, 31) : s.max_days_ahead;
  const lastDate = addDays(now.date, ahead);
  const [{ data: hours }, { data: closures }, { data: slots }, { data: booked }] = await Promise.all([
    db.from("opening_hours").select("*"),
    db.from("holiday_closures").select("closure_date").gte("closure_date", now.date).lte("closure_date", lastDate),
    db.from("time_slots").select("*").eq("fulfilment", fulfilment).eq("is_active", true).order("slot_start"),
    db.from("orders").select("scheduled_date, slot_start")
      .eq("fulfilment", fulfilment).gte("scheduled_date", now.date).lte("scheduled_date", lastDate)
      .neq("status", "cancelled").not("payment_status", "in", "(failed,expired)"),
  ]);
  const closed = new Set((closures ?? []).map((c: any) => c.closure_date));
  const days: { date: string; slots: { id: string; start: string; end: string; available: boolean }[] }[] = [];
  for (let i = 0; i <= ahead; i++) {
    const date = addDays(now.date, i);
    if (closed.has(date)) continue;
    const dow = dayOfWeek(date);
    if (allowedDays && !allowedDays.has(dow)) continue;
    if (r?.menus.length && menuDateProblem(r, date, qty)) continue;
    const h = (hours ?? []).find((x: any) => x.day_of_week === dow);
    if (!h || h.is_closed) continue;
    const open = timeToMinutes(h.opens_at), close = timeToMinutes(h.closes_at);
    const list = (slots ?? [])
      .filter((t: any) => t.day_of_week === dow)
      .filter((t: any) => !slotIds || slotIds.has(t.id))
      .filter((t: any) => timeToMinutes(t.slot_start) >= open && timeToMinutes(t.slot_end) <= close)
      .filter((t: any) => i > 0 || timeToMinutes(t.slot_start) >= now.minutes + s.order_lead_minutes)
      .map((t: any) => {
        const count = (booked ?? []).filter((b: any) => b.scheduled_date === date && b.slot_start === t.slot_start).length;
        return { id: t.id, start: t.slot_start.slice(0, 5), end: t.slot_end.slice(0, 5), available: count < t.max_orders };
      });
    if (list.length) days.push({ date, slots: list });
  }
  return days;
}

// ---------------- Pricing ----------------
async function priceCart(db: SupabaseClient, s: any, body: any, strictDiscount: boolean) {
  const lines: CartLineIn[] = Array.isArray(body.items) ? body.items : [];
  const fulfilment: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
  if (!lines.length) throw new UserError("Your basket is empty.");
  if (lines.length > 50) throw new UserError("Too many items in one order.");

  const itemIds = [...new Set(lines.map((l) => l.menu_item_id))];
  if (!itemIds.every((id) => UUID.test(String(id)))) throw new UserError("Invalid item in basket.");
  const [{ data: items }, { data: variants }, { data: extras }, { data: wmenus }] = await Promise.all([
    db.from("menu_items").select("id, name, base_price_pence, is_available, categories(is_active)").in("id", itemIds),
    db.from("item_variants").select("*").in("menu_item_id", itemIds),
    db.from("item_extras").select("*").in("menu_item_id", itemIds),
    db.from("weekend_menus").select("menu_item_id, is_published, ordering_paused, delivery_fee_pence, pricing_mode").in("menu_item_id", itemIds),
  ]);
  // This older checkout can't handle feast choices: those feasts must go through the order request flow.
  const { data: choiceGroups, error: cgErr } = await db.from("feast_choice_groups").select("menu_item_id").in("menu_item_id", itemIds).eq("is_active", true);
  if (cgErr) throw cgErr;
  const needsChoices = new Set([...(choiceGroups ?? []).map((g: any) => g.menu_item_id), ...(wmenus ?? []).filter((w: any) => w.pricing_mode === "per_person").map((w: any) => w.menu_item_id)]);
  if (needsChoices.size) throw new UserError("Please refresh the page: this feast now needs you to choose your dishes.", "REFRESH_REQUIRED");

  let itemsSubtotal = 0, extrasTotal = 0;
  const priced = lines.map((l) => {
    const item = (items ?? []).find((i: any) => i.id === l.menu_item_id) as any;
    const wm = (wmenus ?? []).find((w: any) => w.menu_item_id === l.menu_item_id) as any;
    if (!item || !item.is_available || item.categories?.is_active === false || (wm && !wm.is_published))
      throw new UserError(`${item?.name ?? "An item"} is no longer available. Please remove it from your basket.`, "ITEM_UNAVAILABLE");
    const qty = Math.floor(Number(l.quantity));
    if (!(qty >= 1 && qty <= 50)) throw new UserError(`Invalid quantity for ${item.name}.`);

    const itemVariants = (variants ?? []).filter((v: any) => v.menu_item_id === item.id && v.is_available);
    let unit: number | null = item.base_price_pence;
    let variant: any = null;
    if (itemVariants.length) {
      variant = itemVariants.find((v: any) => v.id === l.variant_id) ?? null;
      if (!variant) throw new UserError(`Please choose an option for ${item.name}.`, "VARIANT_REQUIRED");
      unit = variant.price_pence ?? item.base_price_pence;
    }
    if (unit === null || unit === undefined)
      throw new UserError(`${item.name} can't be ordered yet: its price hasn't been confirmed.`, "PRICE_TBC");

    let extrasPerUnit = 0;
    const chosenExtras = (l.extras ?? []).map((e) => {
      const ex = (extras ?? []).find((x: any) => x.id === e.extra_id && x.menu_item_id === item.id);
      if (!ex || !ex.is_available) throw new UserError(`An extra for ${item.name} is no longer available.`, "EXTRA_UNAVAILABLE");
      if (ex.price_pence === null) throw new UserError(`${ex.name} can't be added yet: its price hasn't been confirmed.`, "PRICE_TBC");
      const eq = Math.floor(Number(e.quantity));
      if (!(eq >= 1 && eq <= ex.max_quantity)) throw new UserError(`Invalid quantity for ${ex.name}.`);
      extrasPerUnit += ex.price_pence * eq;
      return { extra_id: ex.id, name: ex.name, unit_price_pence: ex.price_pence, quantity: eq };
    });

    const instructions = (l.special_instructions ?? "").toString().trim().slice(0, 300) || null;
    itemsSubtotal += unit * qty;
    extrasTotal += extrasPerUnit * qty;
    return {
      menu_item_id: item.id, variant_id: variant?.id ?? null, item_name: item.name, variant_name: variant?.name ?? null,
      unit_price_pence: unit, quantity: qty, extras_per_unit_pence: extrasPerUnit,
      line_total_pence: (unit + extrasPerUnit) * qty, special_instructions: instructions, extras: chosenExtras,
    };
  });
  const subtotal = itemsSubtotal + extrasTotal;

  // Delivery
  let deliveryFee = 0, zoneId: string | null = null, postcode: string | null = null;
  if (fulfilment === "delivery") {
    const pc = normalisePostcode(body.postcode);
    if (!pc) throw new UserError("Please enter a valid UK postcode.", "BAD_POSTCODE");
    postcode = pc.full;
    const { data: rule } = await db.from("delivery_postcodes").select("zone_id, delivery_zones(*)").eq("outward_code", pc.outward).maybeSingle();
    const zone: any = rule?.delivery_zones;
    if (!zone || !zone.is_active)
      throw new UserError(`Sorry, we don't deliver to ${pc.full} yet. You're welcome to choose collection instead.`, "OUT_OF_AREA");
    if (subtotal < zone.min_order_pence)
      throw new UserError(`The minimum order for delivery to your area is £${(zone.min_order_pence / 100).toFixed(2)}.`, "BELOW_MINIMUM");
    deliveryFee = zone.free_delivery_over_pence !== null && subtotal >= zone.free_delivery_over_pence ? 0 : zone.delivery_fee_pence;
    // A weekend set menu can carry its own delivery charge; the highest one applies
    const overrides = (wmenus ?? []).map((w: any) => w.delivery_fee_pence).filter((x: any) => x !== null && x !== undefined);
    if (overrides.length) deliveryFee = Math.max(...overrides);
    zoneId = zone.id;
  } else if (subtotal < s.min_collection_order_pence) {
    throw new UserError(`The minimum order for collection is £${(s.min_collection_order_pence / 100).toFixed(2)}.`, "BELOW_MINIMUM");
  }

  // Discount (applies to food, not delivery)
  let discount = 0, discountRow: any = null, discountError: string | null = null;
  const code = (body.discount_code ?? "").toString().trim().toUpperCase();
  if (code) {
    const { data: d } = await db.from("discount_codes").select("*").eq("code", code).maybeSingle();
    const now = new Date();
    if (!d || !d.is_active) discountError = "That discount code isn't valid.";
    else if (d.starts_at && new Date(d.starts_at) > now) discountError = "That discount code isn't active yet.";
    else if (d.expires_at && new Date(d.expires_at) < now) discountError = "That discount code has expired.";
    else if (d.max_uses !== null && d.uses_count >= d.max_uses) discountError = "That discount code has been fully used.";
    else if (subtotal < d.min_order_pence) discountError = `That code needs a minimum order of £${(d.min_order_pence / 100).toFixed(2)}.`;
    else {
      discount = d.discount_type === "percentage" ? Math.floor((subtotal * d.value) / 100) : Math.min(d.value, subtotal);
      discountRow = d;
    }
    if (discountError && strictDiscount) throw new UserError(discountError, "BAD_DISCOUNT");
  }

  return {
    fulfilment, lines: priced, items_subtotal_pence: itemsSubtotal, extras_total_pence: extrasTotal,
    subtotal_pence: subtotal, delivery_fee_pence: deliveryFee, discount_pence: discount,
    total_pence: subtotal - discount + deliveryFee, discount: discountRow, discount_error: discountError,
    delivery_zone_id: zoneId, postcode,
  };
}

// ---------------- Stripe ----------------
async function stripe(path: string, params: Record<string, string> | null, idempotencyKey?: string) {
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new UserError("Card payments are not set up yet.", "PAYMENTS_UNAVAILABLE");
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    console.error("Stripe error", data);
    throw new Error("Stripe request failed");
  }
  return data;
}

function siteUrl(req: Request) {
  return (Deno.env.get("SITE_URL") || req.headers.get("origin") || "").replace(/\/$/, "");
}

// ---------------- Create order ----------------
async function createOrder(db: SupabaseClient, s: any, body: any, req: Request) {
  const idem = (body.idempotency_key ?? "").toString();
  if (!UUID.test(idem)) throw new UserError("Please refresh the page and try again.");
  const site = siteUrl(req);

  // Duplicate submission? Return the existing order rather than creating a second one.
  const { data: existing } = await db.from("orders").select("*").eq("idempotency_key", idem).maybeSingle();
  if (existing) {
    if (existing.payment_method === "card" && existing.payment_status === "awaiting_payment" && existing.stripe_session_id) {
      const session = await stripe(`checkout/sessions/${existing.stripe_session_id}`, null);
      if (session.status === "open") return { order_number: existing.order_number, checkout_url: session.url };
      throw new UserError("This checkout has expired. Please start a new order.", "SESSION_EXPIRED");
    }
    return { order_number: existing.order_number, already_placed: true };
  }

  const fulfilment: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
  assertOrderingOpen(s, fulfilment);

  // Customer details
  const c = body.customer ?? {};
  const name = (c.name ?? "").toString().trim();
  const email = (c.email ?? "").toString().trim().toLowerCase();
  const phone = (c.phone ?? "").toString().trim();
  if (name.length < 2 || name.length > 100) throw new UserError("Please enter your name.", "BAD_NAME");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new UserError("Please enter a valid email address.", "BAD_EMAIL");
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 10 || digits.length > 15) throw new UserError("Please enter a valid phone number.", "BAD_PHONE");

  const quote = await priceCart(db, s, body, true);

  // Address
  let address: Record<string, string | null> = { address_line1: null, address_line2: null, city: null };
  if (fulfilment === "delivery") {
    const a = body.address ?? {};
    const line1 = (a.line1 ?? "").toString().trim();
    if (line1.length < 3) throw new UserError("Please enter your delivery address.", "BAD_ADDRESS");
    address = {
      address_line1: line1.slice(0, 150),
      address_line2: (a.line2 ?? "").toString().trim().slice(0, 150) || null,
      city: ((a.city ?? "").toString().trim() || "Glasgow").slice(0, 80),
    };
  }

  // Time slot (re-checked on the server, including weekend set menu dates, cut-offs and capacity)
  const rules = await cartRules(db, quote.lines.map((l) => l.menu_item_id));
  assertMenusOrderable(rules, fulfilment);
  if (rules.days && rules.days.size === 0)
    throw new UserError(`${rules.names.join(" and ")} can't be ordered for the same day. Please order them separately.`, "DAY_CONFLICT");
  if (rules.days && body.scheduled_date && !rules.days.has(dayOfWeek(String(body.scheduled_date))))
    throw new UserError(`${rules.names.join(", ")} can only be ordered for ${[...rules.days].sort().map((d) => DAY[d]).join(" or ")}. Please choose another day.`, "DAY_NOT_ALLOWED");
  const qty = new Map<string, number>();
  for (const l of quote.lines) qty.set(l.menu_item_id, (qty.get(l.menu_item_id) ?? 0) + l.quantity);
  if (rules.menus.length && body.scheduled_date) {
    const problem = menuDateProblem(rules, String(body.scheduled_date), qty);
    if (problem) throw new UserError(problem, "MENU_DATE_UNAVAILABLE");
  }
  const days = await availableSlots(db, s, fulfilment, rules, qty);
  const day = days.find((d) => d.date === body.scheduled_date);
  const slot = day?.slots.find((t) => t.id === body.time_slot_id);
  if (!slot) throw new UserError("Please choose an available time.", "BAD_SLOT");
  if (!slot.available) throw new UserError("Sorry, that time has just filled up. Please choose another.", "SLOT_FULL");

  // Payment method
  const method = body.payment_method === "pay_on_collection" ? "pay_on_collection" : "card";
  if (method === "card") {
    if (!s.online_payments_enabled || !Deno.env.get("STRIPE_SECRET_KEY"))
      throw new UserError("Card payments are not available right now.", "PAYMENTS_UNAVAILABLE");
    if (quote.total_pence < 30) throw new UserError("Card payments must be at least £0.30.");
  } else {
    if (!s.pay_on_collection_enabled || fulfilment !== "collection")
      throw new UserError("Pay on collection isn't available for this order.", "BAD_PAYMENT_METHOD");
  }

  const token = randomToken();
  const { data: orderNumber, error: numErr } = await db.rpc("next_order_number");
  if (numErr) throw numErr;

  const { data: order, error: orderErr } = await db.from("orders").insert({
    order_number: orderNumber,
    idempotency_key: idem,
    tracking_token_hash: await sha256Hex(token),
    customer_name: name, customer_email: email, customer_phone: phone,
    fulfilment, scheduled_date: day!.date, slot_start: slot.start, slot_end: slot.end, time_slot_id: slot.id,
    ...address, postcode: quote.postcode, delivery_zone_id: quote.delivery_zone_id,
    delivery_instructions: (body.delivery_instructions ?? "").toString().trim().slice(0, 300) || null,
    order_notes: (body.order_notes ?? "").toString().trim().slice(0, 500) || null,
    items_subtotal_pence: quote.items_subtotal_pence, extras_total_pence: quote.extras_total_pence,
    delivery_fee_pence: quote.delivery_fee_pence, discount_pence: quote.discount_pence, total_pence: quote.total_pence,
    discount_code_id: quote.discount?.id ?? null, discount_code: quote.discount?.code ?? null,
    payment_method: method, payment_status: method === "card" ? "awaiting_payment" : "pay_on_collection",
    marketing_consent: body.marketing_consent === true,
  }).select().single();
  if (orderErr) {
    if ((orderErr as any).code === "23505") throw new UserError("This order was already submitted. Please refresh the page.");
    throw orderErr;
  }

  try {
    for (const l of quote.lines) {
      const { extras, ...line } = l;
      const { data: oi, error } = await db.from("order_items").insert({ ...line, order_id: order.id }).select("id").single();
      if (error) throw error;
      if (extras.length) {
        const { error: e2 } = await db.from("order_item_extras").insert(extras.map((e) => ({ ...e, order_item_id: oi.id })));
        if (e2) throw e2;
      }
    }
    // Re-check set menu capacity now this order is counted, so two customers checking out
    // at the same moment can't take the last places twice.
    if (rules.menus.length) {
      const { data: after } = await db.rpc("weekend_menu_status", { _days: 31 });
      for (const m of rules.menus) {
        const row = (after ?? []).find((x: any) => x.menu_item_id === m.menu_item_id && x.service_date === day!.date);
        if (row && row.max_orders !== null && Number(row.sold) > row.max_orders)
          throw new UserError(`Sorry, ${m.name} has just sold out for that date. Please choose another date.`, "MENU_DATE_UNAVAILABLE");
      }
    }
    if (quote.discount) {
      const { data: ok } = await db.rpc("consume_discount", { _id: quote.discount.id });
      if (!ok) throw new UserError("That discount code has just been fully used.", "BAD_DISCOUNT");
    }
  } catch (e) {
    await db.from("orders").delete().eq("id", order.id);
    throw e;
  }

  const confirmUrl = `${site}/order/confirmation?order=${encodeURIComponent(orderNumber)}&token=${token}`;

  if (method === "pay_on_collection") {
    await Promise.all([
      sendOrderConfirmation(db, order.id, `${site}/track?order=${encodeURIComponent(orderNumber)}`),
      notifyNewOrder(db, order.id),
    ]);
    return { order_number: orderNumber, confirmation_url: confirmUrl };
  }

  // Stripe-hosted Checkout. The order is only marked paid by the verified webhook.
  const summary = quote.lines.map((l) => `${l.quantity}× ${l.item_name}`).join(", ").slice(0, 450);
  try {
    const session = await stripe("checkout/sessions", {
      mode: "payment",
      "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][unit_amount]": String(quote.total_pence),
      "line_items[0][price_data][product_data][name]": `Taste of Serendip order ${orderNumber}`,
      "line_items[0][price_data][product_data][description]": summary || "Food order",
      "line_items[0][quantity]": "1",
      customer_email: email,
      client_reference_id: order.id,
      "metadata[order_id]": order.id,
      "metadata[order_number]": orderNumber,
      "payment_intent_data[metadata][order_id]": order.id,
      "payment_intent_data[metadata][order_number]": orderNumber,
      success_url: confirmUrl,
      cancel_url: `${site}/checkout?cancelled=${encodeURIComponent(orderNumber)}`,
      expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
    }, `session-${idem}`);
    await db.from("orders").update({ stripe_session_id: session.id }).eq("id", order.id);
    return { order_number: orderNumber, checkout_url: session.url };
  } catch (e) {
    await db.from("orders").update({ status: "cancelled", payment_status: "failed" }).eq("id", order.id);
    if (quote.discount) await db.rpc("release_discount", { _id: quote.discount.id });
    throw e instanceof UserError ? e : new UserError("We couldn't start the payment. Please try again.", "PAYMENT_START_FAILED");
  }
}

// ---------------- Handler ----------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = adminClient();
  try {
    const body = await req.json();
    const s = await getSettings(db);
    switch (body.action) {
      case "status":
        return json({
          ordering_open: s.online_ordering_enabled && !s.kitchen_closed,
          message: !s.online_ordering_enabled ? "Online ordering is paused at the moment." : s.kitchen_closed ? (s.kitchen_closed_message || "The kitchen is closed at the moment.") : null,
          collection_enabled: s.collection_enabled, delivery_enabled: s.delivery_enabled,
          card_payments: s.online_payments_enabled && !!Deno.env.get("STRIPE_SECRET_KEY"),
          pay_on_collection: s.pay_on_collection_enabled,
        });
      case "slots": {
        const f: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
        assertOrderingOpen(s, f);
        const rules = await cartRules(db, Array.isArray(body.item_ids) ? body.item_ids : []);
        assertMenusOrderable(rules, f);
        const qty = new Map<string, number>();
        if (body.quantities && typeof body.quantities === "object")
          for (const [k, v] of Object.entries(body.quantities)) qty.set(k, Math.max(1, Math.floor(Number(v)) || 1));
        return json({ days: await availableSlots(db, s, f, rules, qty), limited_days: rules.days ? [...rules.days].sort() : null, limited_items: rules.names });
      }
      case "check_postcode": {
        const pc = normalisePostcode(body.postcode);
        if (!pc) throw new UserError("Please enter a valid UK postcode.", "BAD_POSTCODE");
        const { data: rule } = await db.from("delivery_postcodes").select("delivery_zones(*)").eq("outward_code", pc.outward).maybeSingle();
        const zone: any = rule?.delivery_zones;
        if (!zone || !zone.is_active) return json({ delivers: false, postcode: pc.full });
        return json({ delivers: true, postcode: pc.full, fee_pence: zone.delivery_fee_pence, min_order_pence: zone.min_order_pence, free_over_pence: zone.free_delivery_over_pence });
      }
      case "quote": {
        const q = await priceCart(db, s, body, false);
        return json({
          lines: q.lines.map((l) => ({ menu_item_id: l.menu_item_id, line_total_pence: l.line_total_pence })),
          items_subtotal_pence: q.items_subtotal_pence, extras_total_pence: q.extras_total_pence,
          subtotal_pence: q.subtotal_pence, delivery_fee_pence: q.delivery_fee_pence, discount_pence: q.discount_pence,
          total_pence: q.total_pence, discount_error: q.discount_error, postcode: q.postcode,
        });
      }
      case "create":
        return json(await createOrder(db, s, body, req));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, code: e.code }, 400);
    console.error(e);
    return json({ error: "Something went wrong. Please try again.", code: "SERVER_ERROR" }, 500);
  }
});
