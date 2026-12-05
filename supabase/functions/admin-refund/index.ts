// Staff-only: refund a card order through Stripe (full refund). The webhook then updates the order to "Refunded".
import { createClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, json } from "../_shared/common.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } }, auth: { persistSession: false },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Not signed in" }, 401);
    const db = adminClient();
    const { data: isAdmin } = await db.rpc("has_role", { _user_id: user.id, _role: "admin" });
    if (!isAdmin) return json({ error: "Only administrators can issue refunds" }, 403);

    const { order_id } = await req.json();
    const { data: payment } = await db.from("payments").select("stripe_payment_intent_id")
      .eq("order_id", order_id).eq("status", "succeeded").not("stripe_payment_intent_id", "is", null).maybeSingle();
    if (!payment) return json({ error: "No card payment found for this order" }, 400);

    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (!key) return json({ error: "Stripe is not configured" }, 500);
    const res = await fetch("https://api.stripe.com/v1/refunds", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `refund-${order_id}` },
      body: new URLSearchParams({ payment_intent: payment.stripe_payment_intent_id, "metadata[order_id]": order_id }),
    });
    const data = await res.json();
    if (!res.ok) return json({ error: data?.error?.message ?? "Refund failed" }, 400);
    await db.from("order_status_history").insert({ order_id, status: "cancelled", note: `Refund requested by staff (${data.id})`, changed_by: user.id });
    await db.from("admin_audit_log").insert({ actor: user.id, actor_email: user.email, action: "refund", table_name: "orders", record_id: order_id, changes: { refund_id: data.id, status: data.status } });
    await db.from("orders").update({ status: "cancelled" }).eq("id", order_id).in("status", ["new", "accepted", "preparing"]);
    return json({ ok: true, refund_id: data.id, status: data.status });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
