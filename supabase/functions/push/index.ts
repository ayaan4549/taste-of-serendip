// Dashboard users: get the public key for subscribing, and send themselves a test notification.
import { createClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, json } from "../_shared/common.ts";
import { sendPush, vapidKeys } from "../_shared/notify.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "Not signed in" }, 401);
    const db = adminClient();
    const { data: staff } = await db.rpc("is_staff", { _user_id: user.id });
    if (!staff) return json({ error: "Dashboard access required" }, 403);
    const body = await req.json();
    if (body.action === "public_key") return json({ public_key: (await vapidKeys(db)).publicKey });
    if (body.action === "test") {
      const sent = await sendPush(db, [user.id], { title: "Taste of Serendip", body: "Notifications are working. You'll get one like this for every new order.", url: "/admin/live", tag: "test" });
      return json({ sent });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
