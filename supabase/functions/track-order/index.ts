// Customer order lookup. Requires the order number PLUS either the email used for the order
// or the private token from the confirmation link. Returns only that one order.
import { adminClient, corsHeaders, json, safeEqual, sha256Hex } from "../_shared/common.ts";

const NOT_FOUND = "We couldn't find an order with those details. Please check your order number and email.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { order_number, email, token } = await req.json();
    const num = String(order_number ?? "").trim().toUpperCase();
    if (!/^TOS-\d{6}-\d+$/.test(num)) return json({ error: NOT_FOUND }, 404);
    const db = adminClient();
    const { data: o } = await db.from("orders")
      .select("*, order_items(*, order_item_extras(*), order_item_choices(*)), order_status_history(status, created_at)")
      .eq("order_number", num).maybeSingle();
    if (!o) return json({ error: NOT_FOUND }, 404);

    let verified = false;
    if (token) verified = safeEqual(await sha256Hex(String(token)), o.tracking_token_hash);
    if (!verified && email) verified = String(email).trim().toLowerCase() === o.customer_email;
    if (!verified) return json({ error: NOT_FOUND }, 404);

    const menuIds = o.order_items.map((i: any) => i.menu_item_id).filter(Boolean);
    const { data: allergens } = menuIds.length
      ? await db.from("item_allergens").select("menu_item_id, presence, allergens(name)").in("menu_item_id", menuIds)
      : { data: [] as any[] };

    return json({
      order_number: o.order_number,
      status: o.status,
      payment_status: o.payment_status,
      payment_method: o.payment_method,
      fulfilment: o.fulfilment,
      scheduled_date: o.scheduled_date,
      slot_start: o.slot_start.slice(0, 5),
      slot_end: o.slot_end.slice(0, 5),
      customer_first_name: o.customer_name.split(" ")[0],
      address: o.fulfilment === "delivery" ? [o.address_line1, o.address_line2, o.city, o.postcode].filter(Boolean).join(", ") : null,
      items: o.order_items.map((i: any) => ({
        name: i.item_name, variant: i.variant_name, quantity: i.quantity, line_total_pence: i.line_total_pence,
        special_instructions: i.special_instructions,
        extras: i.order_item_extras.map((e: any) => ({ name: e.name, quantity: e.quantity })),
        choices: (i.order_item_choices ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order).map((c: any) => ({ group: c.group_heading, name: c.option_name, quantity: c.quantity })),
        allergens: (allergens ?? []).filter((a: any) => a.menu_item_id === i.menu_item_id)
          .map((a: any) => (a.presence === "may_contain" ? `May contain ${a.allergens.name}` : a.allergens.name)),
      })),
      subtotal_pence: o.items_subtotal_pence + o.extras_total_pence,
      delivery_fee_pence: o.delivery_fee_pence,
      discount_pence: o.discount_pence,
      total_pence: o.total_pence,
      history: o.order_status_history.sort((a: any, b: any) => a.created_at.localeCompare(b.created_at)),
      created_at: o.created_at,
    });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
