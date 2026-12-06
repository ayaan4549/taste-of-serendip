// The customer's order page: view status, quote and payments; pay the deposit or balance; reply; request cancellation.
// Access: order number + private link token, or order number + email, or the signed-in customer who placed it.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, json, safeEqual, sha256Hex, UserError } from "../_shared/common.ts";
import { OPEN_REQUEST, payable, STRIPE_MIN_PENCE } from "../_shared/money.ts";
import { logMessage, orderLink, sendMessage } from "../_shared/messages.ts";
import { sendPush } from "../_shared/notify.ts";
import { isOfficeLunch, olCancelDecision } from "../_shared/officeLunch.ts";

const NOT_FOUND = "We couldn't find an order with those details. Please check your order number and email.";

async function signedInUser(req: Request) {
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: { user } } = await c.auth.getUser();
  return user ?? null;
}

async function findOrder(db: SupabaseClient, body: any, req: Request) {
  const num = String(body.order_number ?? "").trim().toUpperCase();
  if (!/^TOS-\d{6}-\d+$/.test(num)) throw new UserError(NOT_FOUND, "NOT_FOUND");
  const { data: o } = await db.from("orders").select("*").eq("order_number", num).maybeSingle();
  if (!o) throw new UserError(NOT_FOUND, "NOT_FOUND");
  let ok = false;
  if (body.token) {
    const t = String(body.token);
    const { data: a } = await db.from("order_access").select("token").eq("order_id", o.id).maybeSingle();
    ok = (a && safeEqual(a.token, t)) || safeEqual(await sha256Hex(t), o.tracking_token_hash);
  }
  if (!ok && body.email) ok = String(body.email).trim().toLowerCase() === o.customer_email;
  if (!ok && o.user_id) { const u = await signedInUser(req); ok = !!u && u.id === o.user_id; }
  if (!ok) throw new UserError(NOT_FOUND, "NOT_FOUND");
  return o;
}

const stripeReady = (s: any) => !!s?.online_payments_enabled && !!Deno.env.get("STRIPE_SECRET_KEY");

/** Office Lunch: is this order still before its ordering deadline (database rule ol_customer_can_cancel)? */
async function olBeforeDeadline(db: SupabaseClient, o: any): Promise<boolean> {
  const { data, error } = await db.rpc("ol_customer_can_cancel", { _order: o.id });
  return !error && data === true;
}

async function view(db: SupabaseClient, o: any) {
  const [{ data: items }, { data: details }, { data: quote }, { data: msgs }, { data: history }, { data: pays }, { data: s }] = await Promise.all([
    db.from("order_items").select("*, order_item_extras(name, quantity), order_item_choices(group_id, option_id, group_heading, option_name, quantity, premium_pence, sort_order)").eq("order_id", o.id),
    db.from("special_order_details").select("*").eq("order_id", o.id).maybeSingle(),
    db.from("quote_lines").select("description, quantity, unit, unit_price_pence, sort_order").eq("order_id", o.id).order("sort_order"),
    db.from("order_messages").select("direction, kind, subject, body, created_at").eq("order_id", o.id).neq("direction", "internal").order("created_at"),
    db.from("order_status_history").select("status, created_at").eq("order_id", o.id).order("created_at"),
    db.from("payments").select("kind, method, verification, amount_pence, status, paid_at, created_at").eq("order_id", o.id).in("status", ["succeeded"]).order("created_at"),
    db.from("restaurant_settings").select("online_payments_enabled").eq("id", 1).single(),
  ]);
  const menuIds = (items ?? []).map((i: any) => i.menu_item_id).filter(Boolean);
  const { data: allergens } = menuIds.length ? await db.from("item_allergens").select("menu_item_id, presence, allergens(name)").in("menu_item_id", menuIds) : { data: [] as any[] };
  const pay = payable(o);
  const quoteSent = !!o.quote_sent_at || !["special", "event"].includes(o.order_type);
  return {
    order_number: o.order_number, order_type: o.order_type, status: o.status, payment_status: o.payment_status, is_test: o.is_test,
    fulfilment: o.fulfilment, scheduled_date: o.scheduled_date, slot_start: String(o.slot_start).slice(0, 5), slot_end: String(o.slot_end).slice(0, 5),
    customer_first_name: o.customer_name.split(" ")[0],
    address: o.fulfilment === "delivery" ? [o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(", ") : null,
    items: quoteSent ? (items ?? []).map((i: any) => ({
      menu_item_id: i.menu_item_id, variant_id: i.variant_id, name: i.item_name, variant: i.variant_name, unit: i.unit, quantity: i.quantity,
      line_total_pence: i.line_total_pence, special_instructions: i.special_instructions,
      extras: (i.order_item_extras ?? []).map((e: any) => ({ name: e.name, quantity: e.quantity })),
      choices: (i.order_item_choices ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order).map((c: any) => ({ group_id: c.group_id, option_id: c.option_id, group: c.group_heading, name: c.option_name, quantity: c.quantity, premium_pence: c.premium_pence })),
      allergens: (allergens ?? []).filter((a: any) => a.menu_item_id === i.menu_item_id).map((a: any) => (a.presence === "may_contain" ? `May contain ${a.allergens.name}` : a.allergens.name)),
    })) : [],
    request: details ? {
      occasion: details.occasion, occasion_other: details.occasion_other, guests: details.guests, budget_pence: details.budget_pence,
      dietary: details.dietary_requirements, allergies: details.allergy_info, instructions: details.special_instructions, packaging: details.packaging_notes,
      requested_items: details.requested_items, estimated_total_pence: details.estimated_total_pence, has_photo: !!details.photo_path,
    } : null,
    quote: o.quote_sent_at ? { lines: quote ?? [], notes: o.quote_notes, sent_at: o.quote_sent_at } : null,
    subtotal_pence: o.items_subtotal_pence + o.extras_total_pence, delivery_fee_pence: o.delivery_fee_pence, discount_pence: o.discount_pence,
    total_pence: o.total_pence, suggested_deposit_pence: o.suggested_deposit_pence,
    deposit_pence: o.deposit_pence, deposit_due_at: o.deposit_due_at, balance_due_at: o.balance_due_at,
    amount_paid_pence: o.amount_paid_pence, balance_pence: Math.max(o.total_pence - o.amount_paid_pence, 0),
    can_pay_deposit: pay.deposit > 0, can_pay_balance: pay.balance > 0 && pay.deposit === 0, deposit_due_pence: pay.deposit, balance_due_pence: pay.balance,
    deposit_overdue: o.status === "awaiting_deposit" && o.deposit_due_at && new Date(o.deposit_due_at) < new Date(),
    online_payment_available: stripeReady(s),
    can_reply: !["completed", "cancelled", "declined", "refunded"].includes(o.status),
    can_cancel: isOfficeLunch(o) ? await olBeforeDeadline(db, o) : [...OPEN_REQUEST, "awaiting_deposit", "confirmed"].includes(o.status),
    decline_reason: o.status === "declined" ? o.decline_reason : null,
    messages: msgs ?? [], history: history ?? [],
    payments: (pays ?? []).map((p: any) => ({ kind: p.kind, amount_pence: p.amount_pence, when: p.paid_at ?? p.created_at, verification: p.verification, method: p.method })),
    created_at: o.created_at,
  };
}

async function stripe(path: string, params: Record<string, string>, idem: string) {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("STRIPE_SECRET_KEY")}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": idem },
    body: new URLSearchParams(params),
  });
  const data = await res.json();
  if (!res.ok) { console.error("Stripe error", data); throw new UserError("We couldn't start the payment. Please try again.", "PAYMENT_START_FAILED"); }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = adminClient();
  try {
    const body = await req.json();

    if (body.action === "my_orders") {
      const u = await signedInUser(req);
      if (!u) return json({ error: "Please sign in." }, 401);
      const { data } = await db.from("orders").select("order_number, order_type, status, payment_status, scheduled_date, slot_start, fulfilment, total_pence, amount_paid_pence, created_at")
        .eq("user_id", u.id).order("created_at", { ascending: false }).limit(100);
      return json({ orders: data ?? [] });
    }

    const o = await findOrder(db, body, req);
    switch (body.action) {
      case "get":
        return json(await view(db, o));

      case "pay": {
        const kind = body.kind === "balance" ? "balance" : "deposit";
        const p = payable(o);
        const amount = kind === "deposit" ? p.deposit : (p.deposit === 0 ? p.balance : 0);
        if (amount <= 0) throw new UserError(kind === "deposit" ? "There's no deposit to pay on this order right now." : "There's no balance to pay right now.", "NOTHING_TO_PAY");
        if (kind === "deposit" && o.deposit_due_at && new Date(o.deposit_due_at) < new Date())
          throw new UserError("The deadline for this deposit has passed. Please contact us and we'll help.", "DEPOSIT_OVERDUE");
        if (amount < STRIPE_MIN_PENCE) throw new UserError("This amount is too small to pay by card. Please contact us.", "TOO_SMALL");
        const { data: s } = await db.from("restaurant_settings").select("online_payments_enabled").eq("id", 1).single();
        if (!stripeReady(s)) throw new UserError("Online card payment isn't available yet. Please contact us to pay by cash or bank transfer.", "STRIPE_NOT_CONFIGURED");
        const link = await orderLink(db, o, req.headers.get("origin"));
        const attempt = crypto.randomUUID();
        const session = await stripe("checkout/sessions", {
          mode: "payment",
          "line_items[0][price_data][currency]": "gbp",
          "line_items[0][price_data][unit_amount]": String(amount),
          "line_items[0][price_data][product_data][name]": `Taste of Serendip ${o.order_number}: ${kind === "deposit" ? "deposit" : "balance"}`,
          "line_items[0][quantity]": "1",
          customer_email: o.customer_email,
          client_reference_id: o.id,
          "metadata[flow]": "v2", "metadata[order_id]": o.id, "metadata[order_number]": o.order_number, "metadata[kind]": kind, "metadata[amount]": String(amount),
          "payment_intent_data[metadata][flow]": "v2", "payment_intent_data[metadata][order_id]": o.id, "payment_intent_data[metadata][kind]": kind,
          success_url: `${link}&paid=1`, cancel_url: link,
          expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
        }, `pay-${o.id}-${attempt}`);
        // Recorded as PENDING: it only counts once Stripe's signed webhook confirms the payment
        await db.from("payments").insert({ order_id: o.id, provider: "stripe", stripe_session_id: session.id, amount_pence: amount, currency: "gbp", status: "pending", kind, method: "stripe", verification: "pending" });
        return json({ checkout_url: session.url });
      }

      case "reply": {
        const text = String(body.message ?? "").trim().slice(0, 2000);
        if (text.length < 2) throw new UserError("Please write your message.", "EMPTY");
        if (["completed", "cancelled", "declined", "refunded"].includes(o.status)) throw new UserError("This order is closed. Please contact us directly.", "CLOSED");
        await logMessage(db, o.id, "from_customer", "reply", text);
        if (!o.is_test) await sendPush(db, null, { title: `Reply from ${o.customer_name} (${o.order_number})`, body: text.slice(0, 120), url: `/admin/orders/${o.id}`, tag: `msg-${o.id}` }).catch(() => 0);
        return json(await view(db, o));
      }

      case "cancel": {
        // Office Lunch only (D11): cancelled straight away before that day's deadline, refused after it.
        const ol = olCancelDecision(o, isOfficeLunch(o) ? await olBeforeDeadline(db, o) : false);
        if (ol && !ol.allowed) throw new UserError(ol.message, "CANNOT_CANCEL");
        if (ol?.allowed) {
          const reason = String(body.reason ?? "").trim().slice(0, 500) || null;
          await db.from("orders").update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: reason, cancellation_requested_at: new Date().toISOString() }).eq("id", o.id).eq("status", "confirmed");
          await sendMessage(db, { ...o, status: "cancelled" }, "cancelled", { reason: "Cancelled at your request." });
          const { data: freshOl } = await db.from("orders").select("*").eq("id", o.id).single();
          return json(await view(db, freshOl));
        }
        const reason = String(body.reason ?? "").trim().slice(0, 500) || null;
        if (![...OPEN_REQUEST, "awaiting_deposit", "confirmed"].includes(o.status)) throw new UserError("This order can't be cancelled online. Please contact us.", "CANNOT_CANCEL");
        if (o.amount_paid_pence === 0 && [...OPEN_REQUEST, "awaiting_deposit"].includes(o.status)) {
          // Nothing paid yet: cancel straight away and free the date/discount
          await db.from("orders").update({ status: "cancelled", cancelled_at: new Date().toISOString(), cancellation_reason: reason, cancellation_requested_at: new Date().toISOString() }).eq("id", o.id);
          if (o.discount_code_id) await db.rpc("release_discount", { _id: o.discount_code_id });
          await sendMessage(db, { ...o, status: "cancelled" }, "cancelled", { reason: "Cancelled at your request." });
        } else {
          await db.from("orders").update({ status: "cancellation_requested", cancellation_requested_at: new Date().toISOString(), cancellation_reason: reason }).eq("id", o.id);
          await sendMessage(db, o, "cancellation_requested");
          if (!o.is_test) await sendPush(db, null, { title: `Cancellation requested: ${o.order_number}`, body: reason ?? "No reason given", url: `/admin/orders/${o.id}`, tag: `cancel-${o.id}` }).catch(() => 0);
        }
        const { data: fresh } = await db.from("orders").select("*").eq("id", o.id).single();
        return json(await view(db, fresh));
      }
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, code: e.code }, e.code === "NOT_FOUND" ? 404 : 400);
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
