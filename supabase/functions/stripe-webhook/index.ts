// Stripe webhook: the ONLY place an order is marked as paid.
// Verifies Stripe's signature, ignores duplicate events and checks the amount paid matches the order total.
import { adminClient, safeEqual } from "../_shared/common.ts";
import { sendOrderConfirmation } from "../_shared/email.ts";
import { notifyNewOrder } from "../_shared/notify.ts";

async function verifySignature(payload: string, header: string, secret: string): Promise<boolean> {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const t = parts["t"];
  const v1s = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !v1s.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // 5-minute tolerance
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
  const ok = await verifySignature(payload, req.headers.get("stripe-signature") ?? "", secret);
  if (!ok) return new Response("Invalid signature", { status: 400 });

  const event = JSON.parse(payload);
  const db = adminClient();

  const { data: seen } = await db.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seen) return new Response("duplicate", { status: 200 });

  const site = (Deno.env.get("SITE_URL") || "").replace(/\/$/, "");
  const obj = event.data.object;

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        if (obj.payment_status !== "paid") break; // async methods: wait for async_payment_succeeded
        const orderId = obj.metadata?.order_id;
        const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
        if (!order) { console.error("Order not found for session", obj.id); break; }
        if (order.payment_status === "paid") break;
        const amountOk = obj.amount_total === order.total_pence && obj.currency === "gbp";
        await db.from("payments").insert({
          order_id: order.id, stripe_session_id: obj.id, stripe_payment_intent_id: obj.payment_intent,
          amount_pence: obj.amount_total, currency: obj.currency, status: amountOk ? "succeeded" : "amount_mismatch", stripe_event_id: event.id,
        });
        if (!amountOk) {
          await db.from("order_status_history").insert({ order_id: order.id, status: order.status, note: `WARNING: Stripe amount ${obj.amount_total} ${obj.currency} does not match order total ${order.total_pence}. Check before preparing.` });
          break;
        }
        // If the order had already expired/cancelled, still record the money but flag it for staff.
        const wasCancelled = order.status === "cancelled";
        await db.from("orders").update({ payment_status: "paid" }).eq("id", order.id);
        if (wasCancelled) {
          await db.from("order_status_history").insert({ order_id: order.id, status: "cancelled", note: "Payment received after the order was cancelled. Refund or reinstate this order." });
        } else {
          await Promise.all([
            sendOrderConfirmation(db, order.id, `${site}/track?order=${encodeURIComponent(order.order_number)}`),
            notifyNewOrder(db, order.id),
          ]);
        }
        break;
      }
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const orderId = obj.metadata?.order_id;
        const { data: order } = await db.from("orders").select("*").eq("id", orderId).maybeSingle();
        if (!order || order.payment_status !== "awaiting_payment") break;
        await db.from("orders").update({
          payment_status: event.type === "checkout.session.expired" ? "expired" : "failed",
          status: "cancelled",
        }).eq("id", order.id);
        if (order.discount_code_id) await db.rpc("release_discount", { _id: order.discount_code_id });
        break;
      }
      case "charge.refunded": {
        const orderId = obj.metadata?.order_id;
        const { data: order } = orderId
          ? await db.from("orders").select("*").eq("id", orderId).maybeSingle()
          : await db.from("orders").select("*, payments!inner(stripe_payment_intent_id)").eq("payments.stripe_payment_intent_id", obj.payment_intent).maybeSingle();
        if (!order) break;
        const full = obj.amount_refunded >= obj.amount;
        await db.from("orders").update({ payment_status: full ? "refunded" : "partially_refunded", ...(full ? { status: "refunded" } : {}) }).eq("id", order.id);
        await db.from("payments").insert({
          order_id: order.id, stripe_payment_intent_id: obj.payment_intent, amount_pence: -obj.amount_refunded,
          currency: obj.currency, status: full ? "refunded" : "partially_refunded", stripe_event_id: event.id,
        });
        break;
      }
    }
    await db.from("stripe_events").insert({ id: event.id, type: event.type });
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error("Webhook processing failed", e);
    return new Response("error", { status: 500 }); // Stripe will retry
  }
});
