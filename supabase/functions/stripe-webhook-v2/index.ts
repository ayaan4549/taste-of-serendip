// Stripe webhook for DEPOSIT and BALANCE payments (approval + deposit model).
// The ONLY place a card payment is marked successful: requires Stripe's signature, ignores repeats,
// and checks the amount matches the pending payment record created when the customer clicked "Pay".
import { adminClient, safeEqual } from "../_shared/common.ts";
import { afterPayment } from "../_shared/money.ts";
import { sendMessage } from "../_shared/messages.ts";
import { sendPush } from "../_shared/notify.ts";

async function verifySignature(payload: string, header: string, secret: string): Promise<boolean> {
  const t = header.split(",").find((p) => p.startsWith("t="))?.slice(2);
  const v1s = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !v1s.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  const expected = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return v1s.some((v) => safeEqual(v, expected));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!secret) return new Response("Webhook not configured", { status: 500 });
  const payload = await req.text();
  if (!(await verifySignature(payload, req.headers.get("stripe-signature") ?? "", secret))) return new Response("Invalid signature", { status: 400 });

  const event = JSON.parse(payload);
  const db = adminClient();
  const { data: seen } = await db.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seen) return new Response("duplicate", { status: 200 });
  const obj = event.data.object;

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        if (obj.metadata?.flow !== "v2" || obj.payment_status !== "paid") break;
        const { data: pay } = await db.from("payments").select("*").eq("stripe_session_id", obj.id).eq("verification", "pending").maybeSingle();
        if (!pay) { console.error("No pending payment for session", obj.id); break; }
        const { data: o } = await db.from("orders").select("*").eq("id", pay.order_id).single();
        if (obj.amount_total !== pay.amount_pence || obj.currency !== "gbp") {
          await db.from("payments").update({ status: "amount_mismatch", verification: "stripe_webhook", stripe_payment_intent_id: obj.payment_intent, stripe_event_id: event.id }).eq("id", pay.id);
          await db.from("order_status_history").insert({ order_id: o.id, status: o.status, note: `WARNING: Stripe amount ${obj.amount_total} does not match the requested ${pay.amount_pence}. Check in Stripe.` });
          break;
        }
        await db.from("payments").update({ status: "succeeded", verification: "stripe_webhook", stripe_payment_intent_id: obj.payment_intent, stripe_event_id: event.id, paid_at: new Date().toISOString() }).eq("id", pay.id);
        if (["cancelled", "declined", "refunded", "refund_pending"].includes(o.status)) {
          await db.from("orders").update({ amount_paid_pence: o.amount_paid_pence + pay.amount_pence }).eq("id", o.id);
          await db.from("order_status_history").insert({ order_id: o.id, status: o.status, note: "Payment received after the order was closed. Refund it from the order page." });
          break;
        }
        const next = afterPayment(o, pay.amount_pence);
        const patch: Record<string, any> = { amount_paid_pence: next.amount_paid_pence, payment_status: next.payment_status };
        if (next.confirmed) { patch.status = "confirmed"; patch.confirmed_at = new Date().toISOString(); }
        const { data: updated } = await db.from("orders").update(patch).eq("id", o.id).select().single();
        await db.from("order_status_history").insert({ order_id: o.id, status: patch.status ?? o.status, note: `Stripe confirmed ${pay.kind} payment £${(pay.amount_pence / 100).toFixed(2)}` });
        await sendMessage(db, updated, next.confirmed ? "deposit_received" : next.payment_status === "paid" ? "paid_in_full" : "payment_received", { amount: pay.amount_pence });
        if (!o.is_test) await sendPush(db, null, { title: `${pay.kind === "deposit" ? "Deposit" : "Payment"} received: ${o.order_number}`, body: `£${(pay.amount_pence / 100).toFixed(2)} by card${next.confirmed ? " · order confirmed" : ""}`, url: `/admin/orders/${o.id}`, tag: `pay-${o.id}` }).catch(() => 0);
        break;
      }
      case "checkout.session.expired": {
        if (obj.metadata?.flow !== "v2") break;
        await db.from("payments").update({ status: "expired", stripe_event_id: event.id }).eq("stripe_session_id", obj.id).eq("verification", "pending");
        break;
      }
      case "charge.refunded": {
        if (obj.metadata?.flow !== "v2") break;
        // Refunds issued from the dashboard are already recorded; only record ones made directly in Stripe
        const { data: pays } = await db.from("payments").select("*").eq("stripe_payment_intent_id", obj.payment_intent);
        const original = (pays ?? []).find((p: any) => p.kind !== "refund" && p.status === "succeeded");
        if (!original) break;
        const recorded = (pays ?? []).filter((p: any) => p.kind === "refund").reduce((a: number, p: any) => a - p.amount_pence, 0);
        // mark dashboard refunds that were waiting on Stripe as done
        await db.from("payments").update({ status: "succeeded" }).eq("stripe_payment_intent_id", obj.payment_intent).eq("kind", "refund").eq("status", "pending");
        const extra = obj.amount_refunded - recorded;
        const { data: o } = await db.from("orders").select("*").eq("id", original.order_id).single();
        let refundedNow = 0;
        if (extra > 0) {
          await db.from("payments").insert({ order_id: o.id, provider: "stripe", stripe_payment_intent_id: obj.payment_intent, amount_pence: -extra, currency: obj.currency, status: "succeeded", kind: "refund", method: "stripe", verification: "stripe_webhook", stripe_event_id: event.id, paid_at: new Date().toISOString(), note: "Refunded in Stripe" });
          refundedNow = extra;
        }
        const { data: pending } = await db.from("payments").select("amount_pence").eq("order_id", o.id).eq("kind", "refund").eq("status", "succeeded");
        const totalRefunded = (pending ?? []).reduce((a: number, p: any) => a - p.amount_pence, 0);
        const received = (await db.from("payments").select("amount_pence").eq("order_id", o.id).neq("kind", "refund").eq("status", "succeeded")).data?.reduce((a: number, p: any) => a + p.amount_pence, 0) ?? 0;
        const left = Math.max(received - totalRefunded, 0);
        const patch: Record<string, any> = { amount_paid_pence: left, payment_status: left === 0 ? "refunded" : "partially_refunded" };
        if (left === 0 && ["refund_pending", "cancelled", "cancellation_requested"].includes(o.status)) patch.status = "refunded";
        await db.from("orders").update(patch).eq("id", o.id);
        if (refundedNow) await db.from("order_status_history").insert({ order_id: o.id, status: patch.status ?? o.status, note: `Stripe refund £${(refundedNow / 100).toFixed(2)} recorded` });
        break;
      }
    }
    await db.from("stripe_events").insert({ id: event.id, type: event.type });
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error("Webhook processing failed", e);
    return new Response("error", { status: 500 });
  }
});
