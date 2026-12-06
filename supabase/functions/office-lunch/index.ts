// Office Lunch checkout (step 3d). NOT DEPLOYED: it needs the Stage 3a database and separate approval.
// Customers and administrators call it with the site's public key; a signed-in customer also sends their
// session token. The order is saved only by the database function ol_place_checkout, all-or-nothing.
import { createClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, gbp, json } from "../_shared/common.ts";
import { orderLink } from "../_shared/messages.ts";
import { sendPush } from "../_shared/notify.ts";
import { handle, type Db } from "./handler.ts";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = adminClient(); // service role: the only way ol_place_checkout can be called
  const db: Db = {
    async placeCheckout(payload, callerId) {
      const { data, error } = await admin.rpc("ol_place_checkout", { _p: payload, _caller: callerId });
      if (error) throw error;
      return data;
    },
    async activeWindows() {
      const { data, error } = await admin.from("ol_time_windows").select("id, kind, start_time, end_time, weekdays").eq("is_active", true).order("start_time");
      if (error) throw error;
      return data ?? [];
    },
    async zoneForDistrict(district) {
      const { data, error } = await admin.from("ol_delivery_postcodes").select("ol_delivery_zones!inner(name, fee_pence, minimum_type, minimum_amount, is_active)").eq("district", district).eq("ol_delivery_zones.is_active", true).maybeSingle();
      if (error) throw error;
      return (data?.ol_delivery_zones as any) ?? null;
    },
    async publicSettings() {
      const { data, error } = await admin.rpc("ol_public_settings");
      if (error) return null;
      return data;
    },
    async orderLinks(orders, site) {
      const out: Record<string, string> = {};
      for (const o of orders) out[o.id] = await orderLink(admin, o, site);
      return out;
    },
    async notifyStaff(reference, days, total) {
      await sendPush(admin, null, { title: `New Office Lunch order ${reference}`, body: `${days} day${days === 1 ? "" : "s"} · ${gbp(total)} · pay later`, url: "/admin/office-lunch/orders", tag: `ol-${reference}` });
    },
  };
  const auth = {
    anonKey: ANON,
    getUser: async (token: string) => {
      const { data } = await createClient(URL, ANON, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } }).auth.getUser();
      return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
    },
    isAdmin: async (id: string) => !!(await admin.rpc("has_role", { _user_id: id, _role: "admin" })).data,
  };
  const r = await handle(req, db, auth);
  return json(r.body, r.status);
});
