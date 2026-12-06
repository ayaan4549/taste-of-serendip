// Order confirmation email via Resend (https://resend.com). If RESEND_API_KEY is not set, emails are skipped safely.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { gbp } from "./common.ts";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export async function sendOrderConfirmation(db: SupabaseClient, orderId: string, trackingUrl: string): Promise<boolean> {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  if (!key || !from) {
    console.log("Email not configured (RESEND_API_KEY / EMAIL_FROM missing) – skipping confirmation email");
    return false;
  }
  const { data: o } = await db.from("orders").select("*, order_items(*, order_item_extras(*), order_item_choices(*))").eq("id", orderId).single();
  if (!o || o.confirmation_email_sent_at) return false;
  const { data: settings } = await db.from("restaurant_settings").select("*").eq("id", 1).single();

  const menuIds = o.order_items.map((i: any) => i.menu_item_id).filter(Boolean);
  const { data: allergenRows } = await db.from("item_allergens").select("menu_item_id, presence, allergens(name)").in("menu_item_id", menuIds.length ? menuIds : ["00000000-0000-0000-0000-000000000000"]);
  const allergensFor = (id: string) =>
    (allergenRows ?? []).filter((a: any) => a.menu_item_id === id)
      .map((a: any) => (a.presence === "may_contain" ? `may contain ${a.allergens.name}` : a.allergens.name)).join(", ");

  const rows = o.order_items.map((i: any) => {
    const extras = i.order_item_extras.map((e: any) => `${esc(e.name)}${e.quantity > 1 ? ` ×${e.quantity}` : ""}`).join(", ");
    const allergens = i.menu_item_id ? allergensFor(i.menu_item_id) : "";
    const choices = (i.order_item_choices ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order)
      .map((c: any) => `${esc(c.option_name)}${c.quantity > 1 ? ` ×${c.quantity}` : ""}`).join(" · ");
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">
      <strong>${i.quantity} × ${esc(i.item_name)}</strong>${i.variant_name ? ` (${esc(i.variant_name)})` : ""}
      ${choices ? `<br><span style="color:#1f4d3a">${choices}</span>` : ""}
      ${extras ? `<br><span style="color:#555">+ ${extras}</span>` : ""}
      ${i.special_instructions ? `<br><em style="color:#555">“${esc(i.special_instructions)}”</em>` : ""}
      <br><span style="color:#8a6d1f;font-size:13px">Allergens: ${allergens ? esc(allergens) : "please ask us"}</span>
    </td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;vertical-align:top">${gbp(i.line_total_pence)}</td></tr>`;
  }).join("");

  const when = `${o.scheduled_date} between ${o.slot_start.slice(0, 5)} and ${o.slot_end.slice(0, 5)}`;
  const where = o.fulfilment === "delivery"
    ? `Delivery to ${esc(o.address_line1)}${o.address_line2 ? ", " + esc(o.address_line2) : ""}, ${esc(o.city ?? "")} ${esc(o.postcode)}`
    : `Collection${settings?.address ? ` from ${esc(settings.address)}` : ""}`;
  const paid = o.payment_status === "paid" ? "Paid by card" : o.payment_status === "pay_on_collection" ? "To pay on collection" : esc(o.payment_status);

  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:auto;color:#1f2a24">
    <div style="background:#0f4d3a;color:#f6efe0;padding:24px;text-align:center"><h1 style="margin:0;font-size:24px;color:#e2c275">Taste of Serendip</h1></div>
    <div style="padding:24px;background:#fbf7ee">
      <p>Hi ${esc(o.customer_name.split(" ")[0])},</p>
      <p>Thank you for your order. Here are your details.</p>
      <p><strong>Order number:</strong> ${esc(o.order_number)}<br><strong>${o.fulfilment === "delivery" ? "Delivery" : "Collection"} time:</strong> ${esc(when)}<br><strong>${where}</strong><br><strong>Payment:</strong> ${paid}</p>
      <table style="width:100%;border-collapse:collapse;font-size:15px">${rows}</table>
      <table style="width:100%;font-size:15px;margin-top:12px">
        <tr><td>Subtotal</td><td style="text-align:right">${gbp(o.items_subtotal_pence + o.extras_total_pence)}</td></tr>
        ${o.discount_pence ? `<tr><td>Discount${o.discount_code ? ` (${esc(o.discount_code)})` : ""}</td><td style="text-align:right">−${gbp(o.discount_pence)}</td></tr>` : ""}
        ${o.fulfilment === "delivery" ? `<tr><td>Delivery</td><td style="text-align:right">${gbp(o.delivery_fee_pence)}</td></tr>` : ""}
        <tr><td><strong>Total</strong></td><td style="text-align:right"><strong>${gbp(o.total_pence)}</strong></td></tr>
      </table>
      <p style="margin-top:20px"><a href="${esc(trackingUrl)}" style="background:#0f4d3a;color:#fff;padding:12px 20px;text-decoration:none;border-radius:6px">Track your order</a></p>
      <p style="font-size:13px;color:#555">${esc(settings?.allergen_notice ?? "")}</p>
      ${settings?.contact_phone ? `<p style="font-size:13px">Questions? Call us on ${esc(settings.contact_phone)}.</p>` : ""}
    </div></div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [o.customer_email], subject: `Your Taste of Serendip order ${o.order_number}`, html }),
  });
  if (!res.ok) {
    console.error("Resend error", res.status, await res.text());
    return false;
  }
  await db.from("orders").update({ confirmation_email_sent_at: new Date().toISOString() }).eq("id", orderId);
  return true;
}
