// Dashboard actions for the approval + deposit model.
// Decisions (accept, decline, request info, quotes, deposits, payments, refunds, cancellations) are ADMIN ONLY.
// Kitchen status updates and internal notes are allowed for staff too.
// Every action is written to the order history and the admin activity log.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, json, UserError } from "../_shared/common.ts";
import { afterPayment, KITCHEN_FLOW, OPEN_REQUEST, pct, STRIPE_MIN_PENCE, suggestedDeposit } from "../_shared/money.ts";
import { logMessage, orderLink, render, sendMessage } from "../_shared/messages.ts";
import { olCompletionBlocked, olPaymentBlocked } from "../_shared/officeLunch.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_ACTIONS = new Set(["set_status", "add_note", "photo_url", "get_link", "preview_message"]);
const UNITS = ["piece", "portion", "tray", "platter"];

async function actor(req: Request, db: SupabaseClient) {
  const c = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false } });
  const { data: { user } } = await c.auth.getUser();
  if (!user) throw new UserError("Please sign in.", "AUTH");
  const [{ data: isAdmin }, { data: isStaff }] = await Promise.all([
    db.rpc("has_role", { _user_id: user.id, _role: "admin" }), db.rpc("is_staff", { _user_id: user.id }),
  ]);
  if (!isStaff) throw new UserError("Dashboard access required.", "FORBIDDEN");
  return { id: user.id, email: user.email ?? null, isAdmin: !!isAdmin };
}

async function load(db: SupabaseClient, id: string) {
  if (!UUID.test(id)) throw new UserError("Order not found.", "NOT_FOUND");
  const { data: o } = await db.from("orders").select("*").eq("id", id).maybeSingle();
  if (!o) throw new UserError("Order not found.", "NOT_FOUND");
  return o;
}

/** Update the order; tag the automatic history row with who did it and why; add an activity-log entry. */
async function apply(db: SupabaseClient, o: any, patch: Record<string, any>, who: { id: string; email: string | null }, action: string, note?: string | null) {
  const { data: updated, error } = await db.from("orders").update(patch).eq("id", o.id).select().single();
  if (error) throw error;
  if (patch.status && patch.status !== o.status) {
    const { data: h } = await db.from("order_status_history").select("id").eq("order_id", o.id).eq("status", patch.status).is("changed_by", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (h) await db.from("order_status_history").update({ changed_by: who.id, note: note ?? action }).eq("id", h.id);
  } else if (note) {
    await db.from("order_status_history").insert({ order_id: o.id, status: o.status, note, changed_by: who.id });
  }
  const changes: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) if (o[k] !== v) changes[k] = { from: o[k] ?? null, to: v };
  await db.from("admin_audit_log").insert({ actor: who.id, actor_email: who.email, action, table_name: "orders", record_id: o.id, changes: { order_number: o.order_number, ...changes, ...(note ? { note } : {}) } });
  return updated;
}

const iso = (v: unknown, label: string) => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(String(v));
  if (isNaN(d.getTime())) throw new UserError(`Please enter a valid ${label}.`, "BAD_DATE");
  return d.toISOString();
};

function depositChecks(deposit: number, total: number) {
  if (!Number.isInteger(deposit) || deposit <= 0) throw new UserError("Please set a deposit greater than £0.", "BAD_DEPOSIT");
  if (deposit > total) throw new UserError("The deposit can't be more than the order total.", "BAD_DEPOSIT");
  if (deposit < STRIPE_MIN_PENCE && total >= STRIPE_MIN_PENCE) throw new UserError("Card payments must be at least £0.30. Please set a deposit of at least 30p.", "BAD_DEPOSIT");
}

async function recalcFromQuote(db: SupabaseClient, o: any) {
  const { data: lines } = await db.from("quote_lines").select("*, menu_items(deposit_percent, deposit_fixed_pence)").eq("order_id", o.id).order("sort_order");
  const subtotal = (lines ?? []).reduce((a: number, l: any) => a + l.unit_price_pence * l.quantity, 0);
  return { lines: lines ?? [], subtotal };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const db = adminClient();
  try {
    const who = await actor(req, db);
    const body = await req.json();
    const action = String(body.action ?? "");
    if (!who.isAdmin && !STAFF_ACTIONS.has(action)) throw new UserError("Only administrators can do this.", "FORBIDDEN");
    const o = await load(db, String(body.order_id ?? ""));
    const { data: s } = await db.from("restaurant_settings").select("*").eq("id", 1).single();
    const payOnline = !!s?.online_payments_enabled && !!Deno.env.get("STRIPE_SECRET_KEY");

    switch (action) {
      // ---------------- decisions ----------------
      case "accept": {
        if (["special", "event"].includes(o.order_type)) throw new UserError("For special and event orders, build and send a quote instead.", "USE_QUOTE");
        if (!OPEN_REQUEST.includes(o.status)) throw new UserError("Only pending requests can be accepted.", "BAD_STATE");
        const deposit = Math.round(Number(body.deposit_pence));
        depositChecks(deposit, o.total_pence);
        const depositDue = iso(body.deposit_due_at, "deposit deadline") ?? new Date(Date.now() + (s?.deposit_due_hours ?? 48) * 3600_000).toISOString();
        const balanceDue = iso(body.balance_due_at, "balance deadline");
        const patch: Record<string, any> = {
          status: "awaiting_deposit", deposit_pence: deposit, deposit_due_at: depositDue, balance_due_at: balanceDue,
          accepted_at: new Date().toISOString(), accepted_by: who.id, admin_notes: body.admin_notes ?? o.admin_notes,
        };
        if (body.scheduled_date && /^\d{4}-\d{2}-\d{2}$/.test(body.scheduled_date)) patch.scheduled_date = body.scheduled_date;
        if (body.slot_start && /^\d{2}:\d{2}$/.test(body.slot_start)) patch.slot_start = body.slot_start;
        if (body.slot_end && /^\d{2}:\d{2}$/.test(body.slot_end)) patch.slot_end = body.slot_end;
        const updated = await apply(db, o, patch, who, "accept", `Accepted. Deposit £${(deposit / 100).toFixed(2)} of £${(o.total_pence / 100).toFixed(2)}`);
        const msg = await sendMessage(db, updated, "accepted", { payOnline }, who);
        return json({ ok: true, link: msg?.link, message: msg });
      }

      case "decline": {
        if (!OPEN_REQUEST.includes(o.status) && o.status !== "awaiting_deposit") throw new UserError("This order can't be declined now.", "BAD_STATE");
        if (o.amount_paid_pence > 0) throw new UserError("Money has been received for this order. Cancel it with a refund instead.", "HAS_PAYMENT");
        const reason = String(body.reason ?? "").trim().slice(0, 500);
        if (reason.length < 3) throw new UserError("Please choose or write a reason.", "NO_REASON");
        const updated = await apply(db, o, { status: "declined", declined_at: new Date().toISOString(), decline_reason: reason }, who, "decline", `Declined: ${reason}`);
        if (o.discount_code_id) await db.rpc("release_discount", { _id: o.discount_code_id });
        const msg = await sendMessage(db, updated, "declined", { reason }, who);
        return json({ ok: true, message: msg });
      }

      case "request_info": {
        if (!OPEN_REQUEST.includes(o.status)) throw new UserError("You can ask for information while the request is pending.", "BAD_STATE");
        const question = String(body.message ?? "").trim().slice(0, 2000);
        if (question.length < 5) throw new UserError("Please write your question.", "EMPTY");
        const updated = await apply(db, o, { status: "info_requested", info_requested_at: new Date().toISOString() }, who, "request_info", "More information requested");
        const msg = await sendMessage(db, updated, "info_requested", { message: question }, who);
        return json({ ok: true, message: msg });
      }

      // ---------------- quotes (special + event) ----------------
      case "save_quote": {
        if (!["special", "event"].includes(o.order_type)) throw new UserError("Quotes are for special and event orders.", "BAD_TYPE");
        if (![...OPEN_REQUEST, "awaiting_deposit"].includes(o.status) || o.amount_paid_pence > 0) throw new UserError("The quote can't be changed after payment.", "BAD_STATE");
        const lines: any[] = Array.isArray(body.lines) ? body.lines : [];
        if (lines.length > 100) throw new UserError("Too many quote lines.");
        const clean = lines.map((l, i) => {
          const description = String(l.description ?? "").trim().slice(0, 200);
          const quantity = Math.floor(Number(l.quantity));
          const unit_price_pence = Math.round(Number(l.unit_price_pence));
          if (!description) throw new UserError(`Line ${i + 1}: please add a description.`, "BAD_LINE");
          if (!(quantity >= 1 && quantity <= 10000)) throw new UserError(`Line ${i + 1}: quantity must be 1–10,000.`, "BAD_LINE");
          if (!(unit_price_pence >= 0)) throw new UserError(`Line ${i + 1}: please set a price (0 or more).`, "BAD_LINE");
          return {
            order_id: o.id, description, quantity, unit_price_pence, sort_order: i,
            menu_item_id: UUID.test(String(l.menu_item_id)) ? l.menu_item_id : null,
            bulk_option_id: UUID.test(String(l.bulk_option_id)) ? l.bulk_option_id : null,
            unit: UNITS.includes(l.unit) ? l.unit : null,
          };
        });
        await db.from("quote_lines").delete().eq("order_id", o.id);
        if (clean.length) { const { error } = await db.from("quote_lines").insert(clean); if (error) throw error; }
        const subtotal = clean.reduce((a, l) => a + l.unit_price_pence * l.quantity, 0);
        const delivery = Math.max(0, Math.round(Number(body.delivery_fee_pence ?? 0)));
        const discount = Math.min(Math.max(0, Math.round(Number(body.discount_pence ?? 0))), subtotal);
        const total = subtotal + delivery - discount;
        const { lines: withRules } = await recalcFromQuote(db, o);
        const suggested = suggestedDeposit(withRules.map((l: any) => ({ line_total_pence: l.unit_price_pence * l.quantity, quantity: l.quantity, deposit_percent: l.menu_items?.deposit_percent, deposit_fixed_pence: l.menu_items?.deposit_fixed_pence })), s?.deposit_percent ?? 30, delivery, discount, total);
        await apply(db, o, { items_subtotal_pence: subtotal, extras_total_pence: 0, delivery_fee_pence: delivery, discount_pence: discount, total_pence: total, suggested_deposit_pence: suggested, quote_notes: String(body.notes ?? "").trim().slice(0, 2000) || null }, who, "save_quote", null);
        return json({ ok: true, subtotal_pence: subtotal, total_pence: total, suggested_deposit_pence: suggested });
      }

      case "send_quote": {
        if (!["special", "event"].includes(o.order_type)) throw new UserError("Quotes are for special and event orders.", "BAD_TYPE");
        if (![...OPEN_REQUEST, "awaiting_deposit"].includes(o.status) || o.amount_paid_pence > 0) throw new UserError("This quote can't be sent now.", "BAD_STATE");
        const { lines, subtotal } = await recalcFromQuote(db, o);
        if (!lines.length) throw new UserError("Add at least one line to the quote first.", "EMPTY_QUOTE");
        if (subtotal !== o.items_subtotal_pence) throw new UserError("Please save the quote before sending it.", "UNSAVED");
        const deposit = Math.round(Number(body.deposit_pence));
        depositChecks(deposit, o.total_pence);
        const depositDue = iso(body.deposit_due_at, "deposit deadline") ?? new Date(Date.now() + (s?.deposit_due_hours ?? 48) * 3600_000).toISOString();
        const balanceDue = iso(body.balance_due_at, "balance deadline");
        // The kitchen sheet and reports read order_items, so the sent quote becomes the order lines
        // Add the new lines first; only remove the old ones once that has worked
        const { data: oldItems } = await db.from("order_items").select("id").eq("order_id", o.id);
        const { error } = await db.from("order_items").insert(lines.map((l: any) => ({
          order_id: o.id, menu_item_id: l.menu_item_id, item_name: l.description, unit: l.unit, quantity: l.quantity,
          unit_price_pence: l.unit_price_pence, line_total_pence: l.unit_price_pence * l.quantity,
        })));
        if (error) throw error;
        if (oldItems?.length) await db.from("order_items").delete().in("id", oldItems.map((x: any) => x.id));
        const revised = !!o.quote_sent_at;
        const updated = await apply(db, o, {
          status: "awaiting_deposit", deposit_pence: deposit, deposit_due_at: depositDue, balance_due_at: balanceDue,
          accepted_at: o.accepted_at ?? new Date().toISOString(), accepted_by: o.accepted_by ?? who.id, quote_sent_at: new Date().toISOString(),
        }, who, revised ? "send_revised_quote" : "send_quote", `${revised ? "Revised quote" : "Quote"} sent: total £${(o.total_pence / 100).toFixed(2)}, deposit £${(deposit / 100).toFixed(2)}`);
        const msg = await sendMessage(db, updated, "quote_ready", { payOnline }, who);
        return json({ ok: true, link: msg?.link, message: msg });
      }

      // ---------------- payments ----------------
      case "record_payment": {
        const olBlock = olPaymentBlocked(o); // Office Lunch test orders only
        if (olBlock) throw new UserError(olBlock, "TEST_ORDER");
        const amount = Math.round(Number(body.amount_pence));
        const method = String(body.method ?? "");
        const kind = ["deposit", "balance", "other"].includes(body.kind) ? body.kind : "other";
        const reference = String(body.reference ?? "").trim().slice(0, 200);
        const note = String(body.note ?? "").trim().slice(0, 500);
        const paidAt = iso(body.paid_at, "payment date");
        if (!["cash", "bank_transfer", "card_terminal", "other"].includes(method)) throw new UserError("Choose how it was paid.", "BAD_METHOD");
        if (!(amount > 0)) throw new UserError("Enter the amount received.", "BAD_AMOUNT");
        if (!paidAt) throw new UserError("Enter the date it was received.", "BAD_DATE");
        if (!reference && !note) throw new UserError("Add a payment reference or a note (e.g. 'Cash at collection').", "NO_REFERENCE");
        if (["pending_approval", "info_requested", "declined", "cancelled", "refunded"].includes(o.status)) throw new UserError("Payments can only be recorded after the order is accepted.", "BAD_STATE");
        if (amount > o.total_pence - o.amount_paid_pence) throw new UserError(`That's more than the £${((o.total_pence - o.amount_paid_pence) / 100).toFixed(2)} still owed.`, "OVERPAY");
        const { error } = await db.from("payments").insert({
          order_id: o.id, provider: "manual", amount_pence: amount, currency: "gbp", status: "succeeded", kind, method,
          verification: "manual_admin", reference: reference || null, note: note || null, paid_at: paidAt, recorded_by: who.id, recorded_by_email: who.email,
        });
        if (error) throw error;
        const next = afterPayment(o, amount);
        const patch: Record<string, any> = { amount_paid_pence: next.amount_paid_pence, payment_status: next.payment_status };
        if (next.confirmed) { patch.status = "confirmed"; patch.confirmed_at = new Date().toISOString(); }
        const label = method.replace("_", " ");
        const updated = await apply(db, o, patch, who, "record_payment", `Payment £${(amount / 100).toFixed(2)} (${label}) manually verified by admin ${who.email}${reference ? ` · ref ${reference}` : ""}`);
        const extra = { amount, manual: true, method: label };
        const msg = await sendMessage(db, updated, next.confirmed ? "deposit_received" : next.payment_status === "paid" ? "paid_in_full" : "payment_received", extra, who);
        return json({ ok: true, message: msg });
      }

      case "refund": {
        const amount = Math.round(Number(body.amount_pence));
        const reason = String(body.reason ?? "").trim().slice(0, 300);
        if (!(amount > 0)) throw new UserError("Enter the amount to refund.", "BAD_AMOUNT");
        if (reason.length < 3) throw new UserError("Please give a reason for the refund.", "NO_REASON");
        const { data: pays } = await db.from("payments").select("*").eq("order_id", o.id).eq("status", "succeeded");
        const refunded = (pays ?? []).filter((p: any) => p.kind === "refund").reduce((a: number, p: any) => a - p.amount_pence, 0);
        if (amount > o.amount_paid_pence) throw new UserError(`You can refund up to £${(o.amount_paid_pence / 100).toFixed(2)} (the amount still held).`, "TOO_MUCH");
        const pay = (pays ?? []).find((p: any) => p.id === body.payment_id && p.kind !== "refund");
        if (!pay) throw new UserError("Choose which payment to refund.", "NO_PAYMENT");
        let refundRow: Record<string, any>;
        if (pay.verification === "stripe_webhook") {
          const key = Deno.env.get("STRIPE_SECRET_KEY");
          if (!key) throw new UserError("Stripe isn't connected, so card refunds can't be issued from here.", "STRIPE_NOT_CONFIGURED");
          const res = await fetch("https://api.stripe.com/v1/refunds", {
            method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `refund-${pay.id}-${amount}-${refunded}` },
            body: new URLSearchParams({ payment_intent: pay.stripe_payment_intent_id, amount: String(amount), "metadata[order_id]": o.id, "metadata[flow]": "v2" }),
          });
          const r = await res.json();
          if (!res.ok) throw new UserError(r?.error?.message ?? "Stripe refused the refund.", "STRIPE_REFUND_FAILED");
          refundRow = { provider: "stripe", stripe_payment_intent_id: pay.stripe_payment_intent_id, reference: r.id, status: r.status === "succeeded" ? "succeeded" : "pending", verification: "stripe_webhook", method: "stripe", paid_at: new Date().toISOString() };
        } else {
          const method = ["cash", "bank_transfer", "card_terminal", "other"].includes(body.method) ? body.method : pay.method;
          const reference = String(body.reference ?? "").trim().slice(0, 200);
          if (!reference) throw new UserError("Add a reference for the manual refund (e.g. bank transfer reference).", "NO_REFERENCE");
          refundRow = { provider: "manual", reference, status: "succeeded", verification: "manual_admin", method, paid_at: new Date().toISOString(), recorded_by: who.id, recorded_by_email: who.email };
        }
        await db.from("payments").insert({ order_id: o.id, amount_pence: -amount, currency: "gbp", kind: "refund", note: reason, ...refundRow });
        let patch: Record<string, any> = {};
        if (refundRow.status === "succeeded") {
          const left = o.amount_paid_pence - amount;
          patch = { amount_paid_pence: left, payment_status: left === 0 ? "refunded" : "partially_refunded" };
          if (left === 0 && ["refund_pending", "cancelled", "cancellation_requested"].includes(o.status)) patch.status = "refunded";
        }
        const updated = await apply(db, o, patch, who, "refund", `Refund £${(amount / 100).toFixed(2)}: ${reason}${refundRow.status === "pending" ? " (waiting for Stripe)" : ""}`);
        const msg = refundRow.status === "succeeded" ? await sendMessage(db, updated, "refund_issued", { amount, manual: refundRow.provider === "manual", method: String(refundRow.method).replace("_", " ") }, who) : null;
        return json({ ok: true, message: msg });
      }

      // ---------------- cancellation ----------------
      case "cancel": {
        if (["completed", "cancelled", "declined", "refunded"].includes(o.status)) throw new UserError("This order is already closed.", "BAD_STATE");
        const reason = String(body.reason ?? "").trim().slice(0, 500);
        if (reason.length < 3) throw new UserError("Please give a reason.", "NO_REASON");
        const status = o.amount_paid_pence > 0 ? "refund_pending" : "cancelled";
        const updated = await apply(db, o, { status, cancelled_at: new Date().toISOString(), cancellation_reason: o.cancellation_reason ?? reason }, who, "cancel", `Cancelled: ${reason}${status === "refund_pending" ? " (refund to decide)" : ""}`);
        if (o.discount_code_id && o.amount_paid_pence === 0) await db.rpc("release_discount", { _id: o.discount_code_id });
        const msg = await sendMessage(db, updated, "cancelled", { reason }, who);
        return json({ ok: true, message: msg });
      }

      case "keep_order": {
        if (o.status !== "cancellation_requested") throw new UserError("There's no cancellation request.", "BAD_STATE");
        const back = o.amount_paid_pence > 0 ? "confirmed" : (o.deposit_pence ? "awaiting_deposit" : "pending_approval");
        await apply(db, o, { status: back }, who, "reject_cancellation", String(body.note ?? "Cancellation request declined; order kept"));
        if (body.message) await sendMessage(db, o, "message", { message: String(body.message).slice(0, 2000) }, who);
        return json({ ok: true });
      }

      // ---------------- kitchen ----------------
      case "set_status": {
        const to = String(body.status ?? "");
        if (!(KITCHEN_FLOW[o.status] ?? []).includes(to)) throw new UserError(`An order that is "${o.status.replace(/_/g, " ")}" can't move to "${to.replace(/_/g, " ")}".`, "BAD_TRANSITION");
        const olUnpaid = olCompletionBlocked(o, to); // Office Lunch only (D18)
        if (olUnpaid) throw new UserError(olUnpaid, "PAYMENT_OUTSTANDING");
        if (to === "out_for_delivery" && o.fulfilment !== "delivery") throw new UserError("This is a collection order.", "BAD_TRANSITION");
        if (to === "ready_for_collection" && o.fulfilment !== "collection") throw new UserError("This is a delivery order.", "BAD_TRANSITION");
        const updated = await apply(db, o, { status: to }, who, "set_status", body.note ? String(body.note).slice(0, 300) : null);
        const msg = body.notify === false ? null : await sendMessage(db, updated, to, {}, who);
        return json({ ok: true, message: msg });
      }

      // ---------------- communication ----------------
      case "send_message": {
        const text = String(body.message ?? "").trim().slice(0, 2000);
        if (text.length < 2) throw new UserError("Please write a message.", "EMPTY");
        return json({ ok: true, message: await sendMessage(db, o, "message", { message: text }, who) });
      }
      case "balance_reminder": {
        if (o.total_pence - o.amount_paid_pence <= 0) throw new UserError("Nothing is outstanding.", "NOTHING_DUE");
        return json({ ok: true, message: await sendMessage(db, o, "balance_reminder", {}, who) });
      }
      case "add_note": {
        const text = String(body.note ?? "").trim().slice(0, 2000);
        if (text.length < 2) throw new UserError("Please write a note.", "EMPTY");
        await logMessage(db, o.id, "internal", "note", text, who);
        return json({ ok: true });
      }
      case "save_admin_notes": {
        await apply(db, o, { admin_notes: String(body.admin_notes ?? "").slice(0, 4000) || null }, who, "admin_notes", null);
        return json({ ok: true });
      }
      case "get_link":
        return json({ link: await orderLink(db, o) });
      case "preview_message": {
        const link = await orderLink(db, o);
        const draft = { ...o, ...(body.overrides ?? {}) };
        return json(render(String(body.kind ?? "message"), draft, link, { payOnline, ...(body.extra ?? {}) }));
      }
      case "photo_url": {
        const { data: d } = await db.from("special_order_details").select("photo_path").eq("order_id", o.id).maybeSingle();
        if (!d?.photo_path) return json({ url: null });
        const { data } = await db.storage.from("special-order-photos").createSignedUrl(d.photo_path, 600);
        return json({ url: data?.signedUrl ?? null });
      }
      case "suggest_deposit": {
        const total = Math.max(0, Math.round(Number(body.total_pence ?? o.total_pence)));
        return json({ suggested_deposit_pence: o.suggested_deposit_pence ?? pct(total, s?.deposit_percent ?? 30), deposit_percent: s?.deposit_percent ?? 30 });
      }
      default:
        throw new UserError("Unknown action", "UNKNOWN");
    }
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message, code: e.code }, e.code === "AUTH" ? 401 : e.code === "FORBIDDEN" ? 403 : 400);
    console.error(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
