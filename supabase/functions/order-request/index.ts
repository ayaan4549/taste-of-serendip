// Order REQUESTS for all four routes (menu, weekend, special, event).
// Nothing is charged here: every request is saved as "Pending Approval" for the owner to review.
// Prices are always recalculated on the server; browser prices are ignored.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  addDays, adminClient, corsHeaders, dayOfWeek, json, londonNow, normalisePostcode, randomToken,
  sha256Hex, timeToMinutes, UserError,
} from "../_shared/common.ts";
import { NOT_HOLDING_PLACES, suggestedDeposit } from "../_shared/money.ts";
import { orderLink, sendMessage } from "../_shared/messages.ts";
import { sendPush } from "../_shared/notify.ts";

type Fulfilment = "collection" | "delivery";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const HOLDING = `(${NOT_HOLDING_PLACES.join(",")})`;
const OCCASIONS = ["birthday", "family_gathering", "wedding", "office", "religious_cultural", "private_party", "other", "weekday", "weekend"];

interface Caller { id: string | null; email: string | null; isAdmin: boolean }
async function getCaller(req: Request, db: SupabaseClient): Promise<Caller> {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return { id: null, email: null, isAdmin: false };
  const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await c.auth.getUser();
  if (!user) return { id: null, email: null, isAdmin: false };
  const { data: isAdmin } = await db.rpc("has_role", { _user_id: user.id, _role: "admin" });
  return { id: user.id, email: user.email ?? null, isAdmin: !!isAdmin };
}

async function getSettings(db: SupabaseClient) {
  const { data, error } = await db.from("restaurant_settings").select("*").eq("id", 1).single();
  if (error || !data) throw new Error("Settings missing");
  return data;
}

/** Ordering must be switched on — except for clearly marked admin test requests on the preview site. */
function assertOpen(s: any, body: any, caller: Caller, f?: Fulfilment) {
  const test = body.test === true;
  if (test) {
    if (!caller.isAdmin) throw new UserError("Test requests can only be made by an administrator.", "NOT_ALLOWED");
    const email = String(body.customer?.email ?? "qa@example.invalid").toLowerCase();
    if (!email.endsWith("@example.invalid")) throw new UserError("Test requests must use an @example.invalid email address.", "TEST_EMAIL");
  } else {
    if (!s.online_ordering_enabled) throw new UserError("We're not taking orders online at the moment. Please check back soon.", "ORDERING_PAUSED");
    if (s.kitchen_closed) throw new UserError(s.kitchen_closed_message || "The kitchen is closed at the moment.", "KITCHEN_CLOSED");
  }
  if (f === "collection" && !s.collection_enabled) throw new UserError("Collection is not available right now.", "NO_COLLECTION");
  if (f === "delivery" && !s.delivery_enabled) throw new UserError("Delivery is not available right now.", "NO_DELIVERY");
  return test;
}

function validCustomer(c: any) {
  const name = String(c?.name ?? "").trim(), email = String(c?.email ?? "").trim().toLowerCase(), phone = String(c?.phone ?? "").trim();
  if (name.length < 2 || name.length > 100) throw new UserError("Please enter your name.", "BAD_NAME");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw new UserError("Please enter a valid email address.", "BAD_EMAIL");
  const digits = phone.replace(/[^\d]/g, "");
  if (digits.length < 10 || digits.length > 15) throw new UserError("Please enter a valid phone number.", "BAD_PHONE");
  return { name, email, phone };
}
const clip = (v: unknown, n: number) => (String(v ?? "").trim().slice(0, n) || null);
const siteFrom = (req: Request) => (req.headers.get("origin") || Deno.env.get("SITE_URL") || "").replace(/\/$/, "") || null;

// ======================= Regular menu + weekend specials =======================
interface CartRules { days: Set<number> | null; names: string[]; menus: any[]; status: any[]; noticeHours: number }

async function cartRules(db: SupabaseClient, ids: string[], s: any): Promise<CartRules> {
  const clean = [...new Set(ids)].filter((id) => UUID.test(String(id)));
  const base = Number(s.advance_notice_hours ?? 24);
  if (!clean.length) return { days: null, names: [], menus: [], status: [], noticeHours: base };
  const [{ data: items }, { data: menus }] = await Promise.all([
    db.from("menu_items").select("id, name, available_days, prep_notice_hours").in("id", clean),
    db.from("weekend_menus").select("*").in("menu_item_id", clean),
  ]);
  let days: Set<number> | null = null;
  const names: string[] = [];
  let notice = base;
  for (const it of (items ?? []) as any[]) {
    if (it.prep_notice_hours) notice = Math.max(notice, it.prep_notice_hours);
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
  return { days, names, menus: named, status, noticeHours: notice };
}

function assertMenusOrderable(r: CartRules, f?: Fulfilment) {
  for (const m of r.menus) {
    if (!m.is_published) throw new UserError(`${m.name} is no longer available. Please remove it from your basket.`, "ITEM_UNAVAILABLE");
    if (m.ordering_paused) throw new UserError(`${m.name} is fully booked at the moment. Please remove it from your basket.`, "MENU_PAUSED");
    if (f === "collection" && !m.collection_enabled) throw new UserError(`${m.name} is available for delivery only.`, "MENU_NO_COLLECTION");
    if (f === "delivery" && !m.delivery_enabled) throw new UserError(`${m.name} is available for collection only.`, "MENU_NO_DELIVERY");
  }
}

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

/** Advance slots: at least the notice period ahead, up to the booking limit, within opening hours and capacity. */
async function availableSlots(db: SupabaseClient, s: any, fulfilment: Fulfilment, r: CartRules, qty: Map<string, number>) {
  const now = londonNow();
  const leadMin = r.noticeHours * 60;
  const ahead = Math.max(1, Number(s.advance_max_days ?? 30));
  const slotIds = menuSlotIds(r, fulfilment);
  const lastDate = addDays(now.date, ahead);
  const [{ data: hours }, { data: closures }, { data: slots }, { data: booked }] = await Promise.all([
    db.from("opening_hours").select("*"),
    db.from("holiday_closures").select("closure_date, applies_to").gte("closure_date", now.date).lte("closure_date", lastDate),
    db.from("time_slots").select("*").eq("fulfilment", fulfilment).eq("is_active", true).order("slot_start"),
    db.from("orders").select("scheduled_date, slot_start, fulfilment, order_type")
      .in("order_type", ["menu", "weekend"]).gte("scheduled_date", now.date).lte("scheduled_date", lastDate)
      .not("status", "in", HOLDING).not("payment_status", "in", "(failed,expired)"),
  ]);
  const closed = new Set((closures ?? []).filter((c: any) => ["all", "regular"].includes(c.applies_to)).map((c: any) => c.closure_date));
  const days: { date: string; slots: { id: string; start: string; end: string; available: boolean }[] }[] = [];
  for (let i = 0; i <= ahead; i++) {
    const date = addDays(now.date, i);
    if (closed.has(date)) continue;
    const dow = dayOfWeek(date);
    if (r.days && !r.days.has(dow)) continue;
    if (r.menus.length && menuDateProblem(r, date, qty)) continue;
    const dayCount = (booked ?? []).filter((b: any) => b.scheduled_date === date).length;
    const dayFull = s.max_orders_per_day && dayCount >= s.max_orders_per_day;
    const h = (hours ?? []).find((x: any) => x.day_of_week === dow);
    if (!h || h.is_closed) continue;
    const open = timeToMinutes(h.opens_at), close = timeToMinutes(h.closes_at);
    const list = (slots ?? [])
      .filter((t: any) => t.day_of_week === dow)
      .filter((t: any) => !slotIds || slotIds.has(t.id))
      .filter((t: any) => timeToMinutes(t.slot_start) >= open && timeToMinutes(t.slot_end) <= close)
      .filter((t: any) => i * 1440 + timeToMinutes(t.slot_start) >= now.minutes + leadMin)
      .map((t: any) => {
        const count = (booked ?? []).filter((b: any) => b.scheduled_date === date && b.fulfilment === fulfilment && String(b.slot_start).slice(0, 5) === t.slot_start.slice(0, 5)).length;
        return { id: t.id, start: t.slot_start.slice(0, 5), end: t.slot_end.slice(0, 5), available: !dayFull && count < t.max_orders };
      });
    if (list.length) days.push({ date, slots: list });
  }
  return days;
}

const norm = (s: string) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const PORK = /\b(pork|pig|bacon|ham|hams|lard|gammon|prosciutto|pancetta|chorizo|salami|pepperoni|porchetta|crackling)\b/i;

/** Checks a feast's choices against that feast's own rules and returns the order snapshot. */
function feastChoices(item: any, variant: any, groups: any[], raw: any) {
  const list: any[] = Array.isArray(raw) ? raw : [];
  if (list.length > 60) throw new UserError(`Too many choices for ${item.name}.`);
  const applies = groups.filter((g) => !g.variant_ids || !g.variant_ids.length || (variant && g.variant_ids.includes(variant.id)))
    .sort((a, b) => a.sort_order - b.sort_order);
  const picks = new Map<string, number>();
  for (const c of list) {
    if (!UUID.test(String(c?.option_id))) throw new UserError(`Invalid choice for ${item.name}.`);
    const q = Math.floor(Number(c.quantity ?? 1));
    if (!(q >= 1 && q <= 20)) throw new UserError(`Invalid choice quantity for ${item.name}.`);
    picks.set(c.option_id, (picks.get(c.option_id) ?? 0) + q);
  }
  const out: any[] = [];
  const used = new Set<string>();
  for (const g of applies) {
    let n = 0;
    for (const o of (g.feast_choice_options ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order)) {
      const q = picks.get(o.id);
      if (!q) continue;
      used.add(o.id);
      if (!o.is_available) throw new UserError(`${o.name} is sold out for ${item.name}. Please choose another option.`, "CHOICE_UNAVAILABLE");
      if (["meat", "poultry"].includes(o.kind) && !o.halal_verified) throw new UserError(`${o.name} can't be ordered yet. Please choose another option.`, "CHOICE_UNAVAILABLE");
      if (PORK.test(`${o.name} ${o.description ?? ""}`)) throw new UserError(`${o.name} can't be ordered.`, "CHOICE_UNAVAILABLE");
      if (q > 1 && !g.allow_repeats) throw new UserError(`"${g.heading}": each option can only be chosen once.`, "CHOICE_RULES");
      n += q;
      out.push({ group_id: g.id, option_id: o.id, group_heading: g.heading, option_name: o.name, kind: o.kind, premium_pence: o.premium_pence ?? 0, quantity: q, sort_order: out.length, _daily_limit: o.daily_limit });
    }
    if (n < g.min_choices || n > g.max_choices) {
      const need = g.min_choices === g.max_choices ? `exactly ${g.max_choices}` : `${g.min_choices} to ${g.max_choices}`;
      throw new UserError(`${item.name}: please choose ${need} for "${g.heading}".`, "CHOICE_RULES");
    }
  }
  for (const id of picks.keys()) if (!used.has(id)) throw new UserError(`One of your choices for ${item.name} is no longer offered. Please choose again.`, "CHOICE_UNAVAILABLE");
  return out;
}

async function priceCart(db: SupabaseClient, s: any, body: any, strictDiscount: boolean) {
  const lines: any[] = Array.isArray(body.items) ? body.items : [];
  const fulfilment: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
  if (!lines.length) throw new UserError("Your basket is empty.");
  if (lines.length > 50) throw new UserError("Too many items in one order.");
  const itemIds = [...new Set(lines.map((l) => l.menu_item_id))];
  if (!itemIds.every((id) => UUID.test(String(id)))) throw new UserError("Invalid item in basket.");
  const [{ data: items }, { data: variants }, { data: extras }, { data: wmenus }, { data: fgroups, error: fgErr }] = await Promise.all([
    db.from("menu_items").select("id, name, base_price_pence, is_available, max_qty_per_order, deposit_percent, deposit_fixed_pence, categories(is_active)").in("id", itemIds),
    db.from("item_variants").select("*").in("menu_item_id", itemIds),
    db.from("item_extras").select("*").in("menu_item_id", itemIds),
    db.from("weekend_menus").select("*").in("menu_item_id", itemIds),
    db.from("feast_choice_groups").select("*, feast_choice_options(*)").in("menu_item_id", itemIds).eq("is_active", true),
  ]);
  if (fgErr) throw fgErr; // never price a feast without its rules
  const perItemQty = new Map<string, number>();
  let itemsSubtotal = 0, extrasTotal = 0;
  const priced = lines.map((l) => {
    const item = (items ?? []).find((i: any) => i.id === l.menu_item_id) as any;
    const wm = (wmenus ?? []).find((w: any) => w.menu_item_id === l.menu_item_id) as any;
    if (!item || !item.is_available || item.categories?.is_active === false || (wm && !wm.is_published))
      throw new UserError(`${item?.name ?? "An item"} is no longer available. Please remove it from your basket.`, "ITEM_UNAVAILABLE");
    const qty = Math.floor(Number(l.quantity));
    if (!(qty >= 1 && qty <= 50)) throw new UserError(`Invalid quantity for ${item.name}.`);
    const perPerson = wm?.pricing_mode === "per_person";
    if (perPerson) {
      if (wm.min_people && qty < wm.min_people) throw new UserError(`${item.name} is for a minimum of ${wm.min_people} people.`, "FEAST_PEOPLE");
      if (wm.max_people && qty > wm.max_people) throw new UserError(`${item.name} is for up to ${wm.max_people} people per order.`, "FEAST_PEOPLE");
    }
    perItemQty.set(item.id, (perItemQty.get(item.id) ?? 0) + (perPerson ? 1 : qty));
    if (item.max_qty_per_order && perItemQty.get(item.id)! > item.max_qty_per_order)
      throw new UserError(`You can order up to ${item.max_qty_per_order} of ${item.name} per order. For larger quantities, please use Event Catering.`, "MAX_QTY");
    if (wm?.max_per_order && perItemQty.get(item.id)! > wm.max_per_order)
      throw new UserError(`You can order up to ${wm.max_per_order} of ${item.name} per order.`, "MAX_QTY");
    const itemVariants = (variants ?? []).filter((v: any) => v.menu_item_id === item.id && v.is_available);
    let unit: number | null = item.base_price_pence;
    let variant: any = null;
    if (itemVariants.length) {
      variant = itemVariants.find((v: any) => v.id === l.variant_id) ?? null;
      if (!variant) throw new UserError(`Please choose an option for ${item.name}.`, "VARIANT_REQUIRED");
      unit = variant.price_pence ?? item.base_price_pence;
    }
    if (perPerson) unit = wm.price_per_person_pence ?? null;
    if (unit === null || unit === undefined) throw new UserError(`${item.name} can't be ordered yet: its price hasn't been confirmed.`, "PRICE_TBC");
    const choices = feastChoices(item, variant, (fgroups ?? []).filter((g: any) => g.menu_item_id === item.id), l.choices);
    const premiumPerUnit = choices.reduce((a, c) => a + c.premium_pence * c.quantity, 0);
    let extrasPerUnit = 0;
    const itemGroups = (fgroups ?? []).filter((g: any) => g.menu_item_id === item.id);
    const choiceNames = new Set(itemGroups.flatMap((g: any) => (g.feast_choice_options ?? []).map((o: any) => norm(o.name))));
    const chosenExtras = (l.extras ?? []).map((e: any) => {
      const ex = (extras ?? []).find((x: any) => x.id === e.extra_id && x.menu_item_id === item.id);
      if (!ex || !ex.is_available) throw new UserError(`An extra for ${item.name} is no longer available.`, "EXTRA_UNAVAILABLE");
      if (choiceNames.has(norm(ex.name))) throw new UserError(`${ex.name} is now chosen in the feast itself. Please refresh and choose it there.`, "EXTRA_DUPLICATES_CHOICE");
      if (ex.price_pence === null) throw new UserError(`${ex.name} can't be added yet: its price hasn't been confirmed.`, "PRICE_TBC");
      const eq = Math.floor(Number(e.quantity));
      if (!(eq >= 1 && eq <= ex.max_quantity)) throw new UserError(`Invalid quantity for ${ex.name}.`);
      extrasPerUnit += ex.price_pence * eq;
      return { extra_id: ex.id, name: ex.name, unit_price_pence: ex.price_pence, quantity: eq };
    });
    // Premium choice charges are carried with the extras so existing totals, reports and refunds keep working.
    extrasPerUnit += premiumPerUnit;
    itemsSubtotal += unit * qty;
    extrasTotal += extrasPerUnit * qty;
    return {
      menu_item_id: item.id, variant_id: variant?.id ?? null, item_name: item.name,
      variant_name: perPerson ? `${qty} ${qty === 1 ? "person" : "people"}${variant ? ` · ${variant.name}` : ""}` : variant?.name ?? null,
      unit_price_pence: unit, quantity: qty, extras_per_unit_pence: extrasPerUnit, line_total_pence: (unit + extrasPerUnit) * qty,
      special_instructions: clip(l.special_instructions, 300), extras: chosenExtras, choices,
      _deposit: { deposit_percent: item.deposit_percent, deposit_fixed_pence: item.deposit_fixed_pence },
    };
  });
  const subtotal = itemsSubtotal + extrasTotal;
  let deliveryFee = 0, zoneId: string | null = null, postcode: string | null = null;
  if (fulfilment === "delivery") {
    const pc = normalisePostcode(body.postcode);
    if (!pc) throw new UserError("Please enter a valid UK postcode.", "BAD_POSTCODE");
    postcode = pc.full;
    const { data: rule } = await db.from("delivery_postcodes").select("zone_id, delivery_zones(*)").eq("outward_code", pc.outward).maybeSingle();
    const zone: any = rule?.delivery_zones;
    if (!zone || !zone.is_active) throw new UserError(`Sorry, we don't deliver to ${pc.full} yet. You're welcome to choose collection instead.`, "OUT_OF_AREA");
    if (subtotal < zone.min_order_pence) throw new UserError(`The minimum order for delivery to your area is £${(zone.min_order_pence / 100).toFixed(2)}.`, "BELOW_MINIMUM");
    deliveryFee = zone.free_delivery_over_pence !== null && subtotal >= zone.free_delivery_over_pence ? 0 : zone.delivery_fee_pence;
    const overrides = (wmenus ?? []).map((w: any) => w.delivery_fee_pence).filter((x: any) => x !== null && x !== undefined);
    if (overrides.length) deliveryFee = Math.max(...overrides);
    zoneId = zone.id;
  } else if (subtotal < s.min_collection_order_pence) {
    throw new UserError(`The minimum order for collection is £${(s.min_collection_order_pence / 100).toFixed(2)}.`, "BELOW_MINIMUM");
  }
  let discount = 0, discountRow: any = null, discountError: string | null = null;
  const code = String(body.discount_code ?? "").trim().toUpperCase();
  if (code) {
    const { data: d } = await db.from("discount_codes").select("*").eq("code", code).maybeSingle();
    const now = new Date();
    if (!d || !d.is_active) discountError = "That discount code isn't valid.";
    else if (d.starts_at && new Date(d.starts_at) > now) discountError = "That discount code isn't active yet.";
    else if (d.expires_at && new Date(d.expires_at) < now) discountError = "That discount code has expired.";
    else if (d.max_uses !== null && d.uses_count >= d.max_uses) discountError = "That discount code has been fully used.";
    else if (subtotal < d.min_order_pence) discountError = `That code needs a minimum order of £${(d.min_order_pence / 100).toFixed(2)}.`;
    else { discount = d.discount_type === "percentage" ? Math.floor((subtotal * d.value) / 100) : Math.min(d.value, subtotal); discountRow = d; }
    if (discountError && strictDiscount) throw new UserError(discountError, "BAD_DISCOUNT");
  }
  const total = subtotal - discount + deliveryFee;
  const deposit = suggestedDeposit(priced.map((l) => ({ line_total_pence: l.line_total_pence, quantity: l.quantity, ...l._deposit })), s.deposit_percent ?? 30, deliveryFee, discount, total);
  return {
    fulfilment, lines: priced, items_subtotal_pence: itemsSubtotal, extras_total_pence: extrasTotal, subtotal_pence: subtotal,
    delivery_fee_pence: deliveryFee, discount_pence: discount, total_pence: total, suggested_deposit_pence: deposit,
    discount: discountRow, discount_error: discountError, delivery_zone_id: zoneId, postcode, has_weekend: (wmenus ?? []).length > 0,
  };
}

async function newOrderBase(db: SupabaseClient) {
  const token = randomToken();
  const { data: orderNumber, error } = await db.rpc("next_order_number");
  if (error) throw error;
  return { token, orderNumber: orderNumber as string, tokenHash: await sha256Hex(token) };
}

async function finishRequest(db: SupabaseClient, order: any, token: string, site: string | null, test: boolean) {
  await db.from("order_access").insert({ order_id: order.id, token, site_url: site });
  await sendMessage(db, order, "request_received");
  if (!test) {
    await sendPush(db, null, {
      title: `New ${order.order_type === "event" ? "event catering" : order.order_type === "special" ? "special order" : "order"} request ${order.order_number}`,
      body: `${order.customer_name} · ${order.scheduled_date} · waiting for your approval`, url: `/admin/orders/${order.id}`, tag: `order-${order.id}`,
    }).catch(() => 0);
  }
  return { order_number: order.order_number, view_url: await orderLink(db, order, site) };
}

async function createMenuRequest(db: SupabaseClient, s: any, body: any, req: Request, caller: Caller) {
  const idem = String(body.idempotency_key ?? "");
  if (!UUID.test(idem)) throw new UserError("Please refresh the page and try again.");
  const { data: existing } = await db.from("orders").select("id, order_number").eq("idempotency_key", idem).maybeSingle();
  if (existing) return { order_number: existing.order_number, view_url: await orderLink(db, existing), already_submitted: true };

  const fulfilment: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
  const test = assertOpen(s, body, caller, fulfilment);
  const c = validCustomer(body.customer);
  const quote = await priceCart(db, s, body, true);

  let address: Record<string, string | null> = { address_line1: null, address_line2: null, city: null };
  if (fulfilment === "delivery") {
    const a = body.address ?? {};
    const line1 = String(a.line1 ?? "").trim();
    if (line1.length < 3) throw new UserError("Please enter your delivery address.", "BAD_ADDRESS");
    address = { address_line1: line1.slice(0, 150), address_line2: clip(a.line2, 150), city: (clip(a.city, 80) ?? "Glasgow") };
  }

  const rules = await cartRules(db, quote.lines.map((l) => l.menu_item_id), s);
  assertMenusOrderable(rules, fulfilment);
  if (rules.days && rules.days.size === 0) throw new UserError(`${rules.names.join(" and ")} can't be ordered for the same day. Please order them separately.`, "DAY_CONFLICT");
  if (rules.days && body.scheduled_date && !rules.days.has(dayOfWeek(String(body.scheduled_date))))
    throw new UserError(`${rules.names.join(", ")} can only be ordered for ${[...rules.days].sort().map((d) => DAY[d]).join(" or ")}.`, "DAY_NOT_ALLOWED");
  const qty = new Map<string, number>();
  for (const l of quote.lines) qty.set(l.menu_item_id, (qty.get(l.menu_item_id) ?? 0) + l.quantity);
  const days = await availableSlots(db, s, fulfilment, rules, qty);
  const day = days.find((d) => d.date === body.scheduled_date);
  const slot = day?.slots.find((t) => t.id === body.time_slot_id);
  if (!slot) throw new UserError("Please choose an available date and time.", "BAD_SLOT");
  if (!slot.available) throw new UserError("Sorry, that time has just filled up. Please choose another.", "SLOT_FULL");

  const base = await newOrderBase(db);
  const { data: order, error } = await db.from("orders").insert({
    order_number: base.orderNumber, idempotency_key: idem, tracking_token_hash: base.tokenHash, user_id: caller.id,
    order_type: quote.has_weekend ? "weekend" : "menu", is_test: test,
    customer_name: c.name, customer_email: c.email, customer_phone: c.phone,
    fulfilment, scheduled_date: day!.date, slot_start: slot.start, slot_end: slot.end, time_slot_id: slot.id,
    ...address, postcode: quote.postcode, delivery_zone_id: quote.delivery_zone_id,
    delivery_instructions: clip(body.delivery_instructions, 300), order_notes: clip(body.order_notes, 500),
    items_subtotal_pence: quote.items_subtotal_pence, extras_total_pence: quote.extras_total_pence,
    delivery_fee_pence: quote.delivery_fee_pence, discount_pence: quote.discount_pence, total_pence: quote.total_pence,
    suggested_deposit_pence: quote.suggested_deposit_pence,
    discount_code_id: quote.discount?.id ?? null, discount_code: quote.discount?.code ?? null,
    payment_method: "card", payment_status: "unpaid", status: "pending_approval", marketing_consent: body.marketing_consent === true,
  }).select().single();
  if (error) {
    if ((error as any).code === "23505") throw new UserError("This request was already submitted. Please refresh the page.");
    throw error;
  }
  try {
    for (const l of quote.lines) {
      const { extras, choices, _deposit, ...line } = l as any;
      const { data: oi, error: e1 } = await db.from("order_items").insert({ ...line, order_id: order.id }).select("id").single();
      if (e1) throw e1;
      if (extras.length) {
        const { error: e2 } = await db.from("order_item_extras").insert(extras.map((e: any) => ({ ...e, order_item_id: oi.id })));
        if (e2) throw e2;
      }
      if (choices?.length) {
        const { error: e3 } = await db.from("order_item_choices").insert(choices.map(({ _daily_limit, ...c }: any) => ({ ...c, order_item_id: oi.id })));
        if (e3) throw e3;
      }
    }
    // Daily limits on individual feast options (counted in portions for the chosen date)
    const limited = new Map<string, { name: string; limit: number }>();
    for (const l of quote.lines as any[]) for (const c of l.choices ?? []) if (c._daily_limit) limited.set(c.option_id, { name: c.option_name, limit: c._daily_limit });
    if (limited.size && day) {
      const { data: used } = await db.from("order_item_choices")
        .select("option_id, quantity, order_items!inner(quantity, orders!inner(scheduled_date, status, payment_status))")
        .in("option_id", [...limited.keys()]).eq("order_items.orders.scheduled_date", day.date);
      for (const [id, info] of limited) {
        const total = (used ?? []).filter((r: any) => r.option_id === id
          && !["cancelled", "refunded", "declined", "refund_pending"].includes(r.order_items?.orders?.status)
          && !["failed", "expired"].includes(r.order_items?.orders?.payment_status))
          .reduce((a: number, r: any) => a + r.quantity * (r.order_items?.quantity ?? 1), 0);
        if (total > info.limit) throw new UserError(`Sorry, ${info.name} has sold out for that date. Please choose another option or date.`, "CHOICE_SOLD_OUT");
      }
    }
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
  return await finishRequest(db, order, base.token, siteFrom(req), test);
}

// ======================= Special orders + event catering =======================
async function catering(db: SupabaseClient, s: any) {
  const now = londonNow();
  const until = addDays(now.date, Math.max(s.special_max_days ?? 180, s.event_max_days ?? 180));
  const [{ data: closures }, { data: options }] = await Promise.all([
    db.from("holiday_closures").select("closure_date, applies_to, reason").gte("closure_date", now.date).lte("closure_date", until),
    db.from("bulk_options").select("*, menu_items!inner(id, name, slug, image_url, bulk_enabled, is_available, prep_notice_hours, category_id, item_allergens(presence, allergens(name)))").eq("is_active", true).eq("menu_items.bulk_enabled", true).order("sort_order"),
  ]);
  return {
    special: { enabled: s.special_orders_enabled, notice_hours: s.special_notice_hours, max_days: s.special_max_days, intro: s.special_intro },
    event: { enabled: s.event_orders_enabled, notice_hours: s.event_notice_hours, max_days: s.event_max_days, intro: s.event_intro },
    deposit_percent: s.deposit_percent,
    blocked: (closures ?? []).map((c: any) => ({ date: c.closure_date, applies_to: c.applies_to })),
    bulk_options: (options ?? []).filter((o: any) => o.menu_items?.is_available),
    ordering_open: s.online_ordering_enabled && !s.kitchen_closed,
    collection_enabled: s.collection_enabled, delivery_enabled: s.delivery_enabled,
  };
}

async function createCateringRequest(db: SupabaseClient, s: any, body: any, req: Request, caller: Caller) {
  const kind = body.kind === "event" ? "event" : "special";
  const idem = String(body.idempotency_key ?? "");
  if (!UUID.test(idem)) throw new UserError("Please refresh the page and try again.");
  const { data: existing } = await db.from("orders").select("id, order_number").eq("idempotency_key", idem).maybeSingle();
  if (existing) return { order_number: existing.order_number, view_url: await orderLink(db, existing), already_submitted: true };

  const fulfilment: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
  const test = assertOpen(s, body, caller, fulfilment);
  if (kind === "special" && !s.special_orders_enabled) throw new UserError("We're not taking special order requests at the moment.", "SPECIAL_OFF");
  if (kind === "event" && !s.event_orders_enabled) throw new UserError("We're not taking event catering requests at the moment.", "EVENT_OFF");
  const c = validCustomer(body.customer);

  const occasion = String(body.occasion ?? "");
  if (!OCCASIONS.includes(occasion)) throw new UserError("Please choose the occasion.", "BAD_OCCASION");
  const date = String(body.date ?? "");
  const time = String(body.time ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new UserError("Please choose a date.", "BAD_DATE");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new UserError("Please choose a preferred time.", "BAD_TIME");
  const guests = body.guests === null || body.guests === undefined || body.guests === "" ? null : Math.floor(Number(body.guests));
  if (guests !== null && !(guests >= 1 && guests <= 5000)) throw new UserError("Please enter the number of guests (1–5000).", "BAD_GUESTS");
  if (kind === "event" && guests === null) throw new UserError("Please enter the number of guests.", "BAD_GUESTS");

  // Items
  const raw: any[] = Array.isArray(body.items) ? body.items : [];
  if (raw.length > 60) throw new UserError("Please keep requests to 60 lines or fewer.");
  const optionIds = raw.map((r) => r.bulk_option_id).filter((x) => UUID.test(String(x)));
  const dishIds = raw.map((r) => r.menu_item_id).filter((x) => UUID.test(String(x)));
  const [{ data: opts }, { data: dishes }] = await Promise.all([
    optionIds.length ? db.from("bulk_options").select("*, menu_items(id, name, bulk_enabled, is_available, prep_notice_hours)").in("id", optionIds) : Promise.resolve({ data: [] }),
    dishIds.length ? db.from("menu_items").select("id, name, is_available, prep_notice_hours").in("id", dishIds) : Promise.resolve({ data: [] }),
  ]);
  let noticeHours = kind === "event" ? s.event_notice_hours : s.special_notice_hours;
  let estimate = 0, allPriced = true;
  const items = raw.map((r) => {
    const quantity = Math.floor(Number(r.quantity));
    if (!(quantity >= 1 && quantity <= 10000)) throw new UserError("Please enter a quantity for each item.", "BAD_QTY");
    const notes = clip(r.notes, 300);
    if (r.bulk_option_id) {
      const o = (opts ?? []).find((x: any) => x.id === r.bulk_option_id) as any;
      if (!o || !o.is_active || !o.menu_items?.bulk_enabled || !o.menu_items?.is_available) throw new UserError("One of the dishes is no longer available for bulk orders.", "BULK_UNAVAILABLE");
      if (quantity < o.min_qty) throw new UserError(`The minimum for ${o.menu_items.name} (${o.label}) is ${o.min_qty}.`, "BELOW_MIN_QTY");
      if (o.max_qty && quantity > o.max_qty) throw new UserError(`The maximum for ${o.menu_items.name} (${o.label}) is ${o.max_qty}. Please contact us for more.`, "ABOVE_MAX_QTY");
      noticeHours = Math.max(noticeHours, o.prep_notice_hours ?? o.menu_items.prep_notice_hours ?? 0);
      if (o.price_pence === null) allPriced = false; else estimate += o.price_pence * quantity;
      return { menu_item_id: o.menu_item_id, bulk_option_id: o.id, name: o.menu_items.name, unit: o.unit, label: o.label, servings_estimate: o.servings_estimate, quantity, unit_price_pence: o.price_pence, notes };
    }
    if (r.menu_item_id) {
      const d = (dishes ?? []).find((x: any) => x.id === r.menu_item_id) as any;
      if (!d) throw new UserError("One of the dishes couldn't be found.", "ITEM_UNAVAILABLE");
      noticeHours = Math.max(noticeHours, d.prep_notice_hours ?? 0);
      allPriced = false;
      return { menu_item_id: d.id, bulk_option_id: null, name: d.name, unit: ["piece", "portion", "tray", "platter"].includes(r.unit) ? r.unit : "portion", label: null, quantity, unit_price_pence: null, notes };
    }
    const name = clip(r.custom_name, 120);
    if (!name || name.length < 2) throw new UserError("Please describe each custom dish.", "BAD_CUSTOM");
    allPriced = false;
    return { menu_item_id: null, bulk_option_id: null, name, custom: true, unit: ["piece", "portion", "tray", "platter"].includes(r.unit) ? r.unit : "portion", label: null, quantity, unit_price_pence: null, notes };
  });
  const instructions = clip(body.instructions, 2000);
  if (kind === "event" && !items.length) throw new UserError("Please add at least one dish.", "NO_ITEMS");
  if (kind === "special" && !items.length && !instructions) throw new UserError("Please tell us what you'd like us to cook.", "NO_ITEMS");

  // Date window, blocked dates and capacity
  const now = londonNow();
  const maxDays = kind === "event" ? s.event_max_days : s.special_max_days;
  const daysAhead = Math.round((new Date(`${date}T12:00:00Z`).getTime() - new Date(`${now.date}T12:00:00Z`).getTime()) / 86400000);
  if (daysAhead * 1440 + timeToMinutes(time) < now.minutes + noticeHours * 60)
    throw new UserError(`Please choose a date and time at least ${noticeHours} hours from now${noticeHours >= 48 ? ` (${Math.ceil(noticeHours / 24)} days)` : ""}.`, "TOO_SOON");
  if (daysAhead > maxDays) throw new UserError(`We take requests up to ${maxDays} days ahead.`, "TOO_FAR");
  const { data: blocked } = await db.from("holiday_closures").select("applies_to").eq("closure_date", date);
  if ((blocked ?? []).some((b: any) => b.applies_to === "all" || b.applies_to === kind)) throw new UserError("Sorry, we're not available on that date. Please choose another.", "DATE_BLOCKED");
  if (kind === "event" && (s.event_max_per_day || s.event_max_guests_per_day)) {
    const { data: sameDay } = await db.from("orders").select("id, special_order_details(guests)").eq("order_type", "event").eq("scheduled_date", date).not("status", "in", HOLDING);
    const count = (sameDay ?? []).length;
    const g = (sameDay ?? []).reduce((a: number, o: any) => a + (o.special_order_details?.guests ?? 0), 0);
    if ((s.event_max_per_day && count >= s.event_max_per_day) || (s.event_max_guests_per_day && g + (guests ?? 0) > s.event_max_guests_per_day))
      throw new UserError("Sorry, we're fully booked for events on that date. Please choose another date.", "EVENT_FULL");
  }

  // Delivery details (outside our areas is allowed: the owner decides and quotes)
  let address: Record<string, string | null> = { address_line1: null, address_line2: null, city: null };
  let postcode: string | null = null, zoneId: string | null = null;
  if (fulfilment === "delivery") {
    const a = body.address ?? {};
    const line1 = String(a.line1 ?? "").trim();
    if (line1.length < 3) throw new UserError("Please enter the delivery address.", "BAD_ADDRESS");
    const pc = normalisePostcode(body.postcode);
    if (!pc) throw new UserError("Please enter a valid UK postcode.", "BAD_POSTCODE");
    postcode = pc.full;
    address = { address_line1: line1.slice(0, 150), address_line2: clip(a.line2, 150), city: clip(a.city, 80) ?? "Glasgow" };
    const { data: rule } = await db.from("delivery_postcodes").select("zone_id, delivery_zones(is_active)").eq("outward_code", pc.outward).maybeSingle();
    if ((rule as any)?.delivery_zones?.is_active) zoneId = (rule as any).zone_id;
  }
  const photo = body.photo_path ? String(body.photo_path) : null;
  if (photo && !/^requests\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/.test(photo)) throw new UserError("The photo upload didn't work. Please try again.", "BAD_PHOTO");
  const budget = body.budget_pence ? Math.max(0, Math.floor(Number(body.budget_pence))) : null;

  const end = Math.min(timeToMinutes(time) + 30, 23 * 60 + 59);
  const base = await newOrderBase(db);
  const { data: order, error } = await db.from("orders").insert({
    order_number: base.orderNumber, idempotency_key: idem, tracking_token_hash: base.tokenHash, user_id: caller.id,
    order_type: kind, is_test: test, customer_name: c.name, customer_email: c.email, customer_phone: c.phone,
    fulfilment, scheduled_date: date, slot_start: time, slot_end: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`,
    ...address, postcode, delivery_zone_id: zoneId, delivery_instructions: clip(body.delivery_instructions, 300),
    items_subtotal_pence: 0, total_pence: 0, payment_method: "card", payment_status: "unpaid", status: "pending_approval",
    marketing_consent: body.marketing_consent === true,
  }).select().single();
  if (error) {
    if ((error as any).code === "23505") throw new UserError("This request was already submitted. Please refresh the page.");
    throw error;
  }
  const { error: dErr } = await db.from("special_order_details").insert({
    order_id: order.id, occasion, occasion_other: clip(body.occasion_other, 120), guests, preferred_time: time, budget_pence: budget,
    dietary_requirements: clip(body.dietary, 1000), allergy_info: clip(body.allergies, 1000), special_instructions: instructions,
    packaging_notes: clip(body.packaging, 1000), requested_items: items, photo_path: photo,
    estimated_total_pence: kind === "event" && items.length && allPriced ? estimate : null,
  });
  if (dErr) { await db.from("orders").delete().eq("id", order.id); throw dErr; }
  return await finishRequest(db, order, base.token, siteFrom(req), test);
}

// ======================= Handler =======================
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = adminClient();
  try {
    const body = await req.json();
    const s = await getSettings(db);
    const caller = await getCaller(req, db);
    switch (body.action) {
      case "status":
        return json({
          ordering_open: s.online_ordering_enabled && !s.kitchen_closed,
          message: !s.online_ordering_enabled ? "We're not taking orders online at the moment." : s.kitchen_closed ? (s.kitchen_closed_message || "The kitchen is closed at the moment.") : null,
          collection_enabled: s.collection_enabled, delivery_enabled: s.delivery_enabled,
          advance_notice_hours: s.advance_notice_hours, advance_max_days: s.advance_max_days, deposit_percent: s.deposit_percent,
          test_mode: caller.isAdmin,
        });
      case "slots": {
        const f: Fulfilment = body.fulfilment === "delivery" ? "delivery" : "collection";
        assertOpen(s, { ...body, customer: { email: "qa@example.invalid" } }, caller, f);
        const rules = await cartRules(db, Array.isArray(body.item_ids) ? body.item_ids : [], s);
        assertMenusOrderable(rules, f);
        const qty = new Map<string, number>();
        if (body.quantities && typeof body.quantities === "object")
          for (const [k, v] of Object.entries(body.quantities)) qty.set(k, Math.max(1, Math.floor(Number(v)) || 1));
        return json({ days: await availableSlots(db, s, f, rules, qty), limited_days: rules.days ? [...rules.days].sort() : null, limited_items: rules.names, notice_hours: rules.noticeHours });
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
          items_subtotal_pence: q.items_subtotal_pence, extras_total_pence: q.extras_total_pence, subtotal_pence: q.subtotal_pence,
          delivery_fee_pence: q.delivery_fee_pence, discount_pence: q.discount_pence, total_pence: q.total_pence,
          suggested_deposit_pence: q.suggested_deposit_pence, deposit_percent: s.deposit_percent, discount_error: q.discount_error, postcode: q.postcode,
        });
      }
      case "create":
        return json(await createMenuRequest(db, s, body, req, caller));
      case "catering_options":
        return json(await catering(db, s));
      case "photo_upload_url": {
        const ext = String(body.ext ?? "").toLowerCase().replace("jpeg", "jpg");
        if (!["jpg", "png", "webp"].includes(ext)) throw new UserError("Please upload a JPG, PNG or WebP photo.", "BAD_PHOTO");
        const path = `requests/${crypto.randomUUID()}.${ext}`;
        const { data, error } = await db.storage.from("special-order-photos").createSignedUploadUrl(path);
        if (error) throw error;
        return json({ path, token: data.token });
      }
      case "create_catering":
        return json(await createCateringRequest(db, s, body, req, caller));
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, code: e.code }, 400);
    console.error(e);
    return json({ error: "Something went wrong. Please try again.", code: "SERVER_ERROR" }, 500);
  }
});
