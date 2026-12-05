// Customer messages for the approval + deposit model.
// Every message is saved in order_messages (the communication history) and shown on the customer's order page.
// Emails are sent ONLY when the owner has switched customer emails on AND Resend is configured;
// otherwise the message is recorded honestly as "not sent – email off". Nothing claims to be sent when it wasn't.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { gbp, randomToken } from "./common.ts";

export const CATEGORY_LABEL: Record<string, string> = { menu: "menu order", weekend: "weekend special order", special: "special order", event: "event catering order" };

const fmtDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const fmtWhen = (ts: string) => new Date(ts).toLocaleString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The order's private customer link (created once, reused in every message). */
export async function orderLink(db: SupabaseClient, order: { id: string; order_number: string } | Record<string, any>, siteUrl?: string | null): Promise<string> {
  let { data: a } = await db.from("order_access").select("token, site_url").eq("order_id", order.id).maybeSingle();
  if (!a) {
    const token = randomToken();
    await db.from("order_access").insert({ order_id: order.id, token, site_url: siteUrl ?? null });
    a = { token, site_url: siteUrl ?? null };
  }
  const site = (a.site_url || siteUrl || Deno.env.get("SITE_URL") || "https://taste-of-serendip.pages.dev").replace(/\/$/, "");
  return `${site}/order/view?order=${encodeURIComponent(order.order_number)}&token=${a.token}`;
}

type O = Record<string, any>;

export function render(kind: string, o: O, link: string, extra: Record<string, any> = {}): { subject: string; body: string } {
  const first = String(o.customer_name ?? "").split(" ")[0] || "there";
  const cat = CATEGORY_LABEL[o.order_type] ?? "order";
  const when = `${fmtDate(o.scheduled_date)}${o.slot_start ? ` at ${String(o.slot_start).slice(0, 5)}` : ""}`;
  const how = o.fulfilment === "delivery" ? "delivery" : "collection";
  const balance = Math.max((o.total_pence ?? 0) - (o.amount_paid_pence ?? 0), 0);
  const sign = "\n\nTaste of Serendip";
  const view = `\n\nView your order: ${link}`;
  switch (kind) {
    case "request_received":
      return { subject: `We've received your request ${o.order_number}`, body:
        `Hi ${first},\n\nThank you for your ${cat} request (${o.order_number}) for ${how} on ${when}.\n\nPlease note: this is a REQUEST, not a confirmed booking. Nothing has been charged. We'll review it and let you know whether we can accept it${["special", "event"].includes(o.order_type) ? " and send you a quote" : ""}.${view}${sign}` };
    case "info_requested":
      return { subject: `A question about your request ${o.order_number}`, body:
        `Hi ${first},\n\nBefore we can confirm your request ${o.order_number}, we need a little more information:\n\n${extra.message}\n\nYou can reply on your order page.${view}${sign}` };
    case "accepted":
    case "quote_ready":
      return { subject: kind === "quote_ready" ? `Your quote for ${o.order_number} is ready` : `Your order ${o.order_number} has been accepted`, body:
        `Hi ${first},\n\n${kind === "quote_ready" ? `Your quote for ${o.order_number} is ready.` : `Good news: we can accept your order ${o.order_number}.`}\n\n` +
        `Date: ${when} (${how})\nOrder total: ${gbp(o.total_pence)}\nDeposit required: ${gbp(o.deposit_pence)}\nRemaining balance: ${gbp(o.total_pence - o.deposit_pence)}\n` +
        (o.deposit_due_at ? `Please pay the deposit by: ${fmtWhen(o.deposit_due_at)}\n` : "") +
        (o.balance_due_at ? `Balance due by: ${fmtWhen(o.balance_due_at)}\n` : "") +
        (o.quote_notes ? `\n${o.quote_notes}\n` : "") +
        `\nYour order is confirmed only once the deposit has been received.${extra.payOnline ? "" : " Online card payment isn't available yet, so we'll contact you about paying by cash or bank transfer."}${view}${sign}` };
    case "declined":
      return { subject: `About your request ${o.order_number}`, body:
        `Hi ${first},\n\nThank you for your request ${o.order_number}. Unfortunately we can't accept it this time.\n\nReason: ${extra.reason}\n\nNothing has been charged. We're sorry, and we hope to cook for you another time.${sign}` };
    case "deposit_received":
      return { subject: `Deposit received: ${o.order_number} is confirmed`, body:
        `Hi ${first},\n\nWe've received your deposit of ${gbp(extra.amount)}${extra.manual ? ` (recorded by us, ${extra.method})` : ""}. Your order ${o.order_number} is now CONFIRMED for ${how} on ${when}.\n\nRemaining balance: ${gbp(balance)}${o.balance_due_at ? `, due by ${fmtWhen(o.balance_due_at)}` : ""}.${view}${sign}` };
    case "payment_received":
      return { subject: `Payment received for ${o.order_number}`, body:
        `Hi ${first},\n\nWe've received a payment of ${gbp(extra.amount)}${extra.manual ? ` (recorded by us, ${extra.method})` : ""} for ${o.order_number}.\n\nRemaining balance: ${gbp(balance)}.${view}${sign}` };
    case "paid_in_full":
      return { subject: `Paid in full: ${o.order_number}`, body:
        `Hi ${first},\n\nThank you, your order ${o.order_number} is now paid in full (${gbp(o.total_pence)}).${view}${sign}` };
    case "balance_reminder":
      return { subject: `Balance reminder for ${o.order_number}`, body:
        `Hi ${first},\n\nA friendly reminder that ${gbp(balance)} is still to pay for your order ${o.order_number} (${how} on ${when})${o.balance_due_at ? `, due by ${fmtWhen(o.balance_due_at)}` : ""}.${view}${sign}` };
    case "preparing":
      return { subject: `We're preparing ${o.order_number}`, body: `Hi ${first},\n\nYour order ${o.order_number} is being prepared.${view}${sign}` };
    case "ready_for_collection":
      return { subject: `${o.order_number} is ready for collection`, body: `Hi ${first},\n\nYour order ${o.order_number} is ready for collection.${balance ? ` Remaining balance to pay: ${gbp(balance)}.` : ""}${view}${sign}` };
    case "out_for_delivery":
      return { subject: `${o.order_number} is on its way`, body: `Hi ${first},\n\nYour order ${o.order_number} is out for delivery.${balance ? ` Remaining balance to pay: ${gbp(balance)}.` : ""}${view}${sign}` };
    case "completed":
      return { subject: `Thank you for your order ${o.order_number}`, body: `Hi ${first},\n\nYour order ${o.order_number} is complete. Thank you for choosing Taste of Serendip!${sign}` };
    case "cancellation_requested":
      return { subject: `Cancellation request received: ${o.order_number}`, body: `Hi ${first},\n\nWe've received your request to cancel ${o.order_number}. We'll review it and confirm what happens next, including any refund.${view}${sign}` };
    case "cancelled":
      return { subject: `${o.order_number} has been cancelled`, body: `Hi ${first},\n\nYour order ${o.order_number} has been cancelled.${extra.reason ? `\n\nReason: ${extra.reason}` : ""}${o.amount_paid_pence > 0 ? "\n\nWe'll be in touch about refunding your payment." : ""}${sign}` };
    case "refund_issued":
      return { subject: `Refund for ${o.order_number}`, body: `Hi ${first},\n\nWe've issued a refund of ${gbp(extra.amount)} for ${o.order_number}${extra.manual ? ` (${extra.method})` : " to your card. It can take 5–10 working days to appear"}.${sign}` };
    case "message":
      return { subject: `A message about ${o.order_number}`, body: `Hi ${first},\n\n${extra.message}${view}${sign}` };
    default:
      return { subject: `Update on ${o.order_number}`, body: `Hi ${first},\n\nThere's an update on your order ${o.order_number}.${view}${sign}` };
  }
}

/** Record a customer message and (only if switched on and configured) email it. Never throws. */
export async function sendMessage(db: SupabaseClient, o: O, kind: string, extra: Record<string, any> = {}, actor?: { id: string; email?: string | null }) {
  try {
    const link = await orderLink(db, o);
    const { subject, body } = render(kind, o, link, extra);
    const { data: s } = await db.from("restaurant_settings").select("customer_emails_enabled").eq("id", 1).single();
    const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM");
    let email_status = "not_sent_email_off", email_error: string | null = null;
    if (s?.customer_emails_enabled && key && from && !o.is_test) {
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [o.customer_email], subject, text: body }),
        });
        if (res.ok) email_status = "sent"; else { email_status = "failed"; email_error = `${res.status} ${(await res.text()).slice(0, 200)}`; }
      } catch (e) { email_status = "failed"; email_error = String(e).slice(0, 200); }
    }
    await db.from("order_messages").insert({ order_id: o.id, direction: "to_customer", kind, subject, body, email_status, email_error, created_by: actor?.id ?? null, created_by_email: actor?.email ?? null });
    return { subject, body, email_status, link };
  } catch (e) {
    console.error("sendMessage", e);
    return null;
  }
}

/** Internal note / customer reply in the same history. */
export async function logMessage(db: SupabaseClient, orderId: string, direction: "from_customer" | "internal", kind: string, body: string, actor?: { id: string; email?: string | null }) {
  await db.from("order_messages").insert({ order_id: orderId, direction, kind, body, email_status: "not_applicable", created_by: actor?.id ?? null, created_by_email: actor?.email ?? null });
}
