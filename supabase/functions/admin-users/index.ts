// Admin-only: manage dashboard accounts (list, add, change role, reset password, remove access).
// Uses the service role on the server only, after checking the caller is an administrator.
import { createClient } from "npm:@supabase/supabase-js@2";
import { adminClient, corsHeaders, json } from "../_shared/common.ts";

const ROLES = ["admin", "staff"] as const;
type Role = typeof ROLES[number];

class Fail extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } }, auth: { persistSession: false },
    });
    const { data: { user: me } } = await userClient.auth.getUser();
    if (!me) throw new Fail("Not signed in", 401);
    const db = adminClient();
    const { data: isAdmin } = await db.rpc("has_role", { _user_id: me.id, _role: "admin" });
    if (!isAdmin) throw new Fail("Only administrators can manage accounts", 403);

    const body = await req.json();
    const audit = (action: string, record_id: string | null, changes: unknown) =>
      db.from("admin_audit_log").insert({ actor: me.id, actor_email: me.email, action, table_name: "admin_accounts", record_id, changes });

    const adminCount = async () => {
      const { count } = await db.from("user_roles").select("*", { count: "exact", head: true }).eq("role", "admin");
      return count ?? 0;
    };

    switch (body.action) {
      case "list": {
        const { data: roles } = await db.from("user_roles").select("user_id, role");
        const ids = [...new Set((roles ?? []).map((r: any) => r.user_id))];
        const users = [];
        for (const id of ids) {
          const { data } = await db.auth.admin.getUserById(id);
          if (!data?.user) continue;
          users.push({
            id, email: data.user.email, created_at: data.user.created_at, last_sign_in_at: data.user.last_sign_in_at,
            roles: (roles ?? []).filter((r: any) => r.user_id === id).map((r: any) => r.role),
            is_me: id === me.id,
          });
        }
        users.sort((a, b) => String(a.email).localeCompare(String(b.email)));
        return json({ users });
      }

      case "create": {
        const email = String(body.email ?? "").trim().toLowerCase();
        const password = String(body.password ?? "");
        const role = body.role as Role;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Fail("Please enter a valid email address.");
        if (password.length < 10) throw new Fail("The temporary password must be at least 10 characters.");
        if (!ROLES.includes(role)) throw new Fail("Choose a role.");
        // Reuse an existing account with this email if there is one
        let userId: string | null = null;
        const { data: created, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
        if (error) {
          const { data: list } = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
          const found = list?.users.find((u) => u.email?.toLowerCase() === email);
          if (!found) throw new Fail(error.message);
          userId = found.id;
          await db.auth.admin.updateUserById(found.id, { password });
        } else userId = created.user!.id;
        await db.from("user_roles").upsert({ user_id: userId, role }, { onConflict: "user_id,role", ignoreDuplicates: true });
        await audit("create_account", userId, { email, role });
        return json({ ok: true, id: userId });
      }

      case "set_role": {
        const id = String(body.user_id ?? "");
        const role = body.role as Role;
        if (!ROLES.includes(role)) throw new Fail("Choose a role.");
        if (id === me.id && role !== "admin") throw new Fail("You can't remove your own administrator access.");
        const { data: current } = await db.from("user_roles").select("role").eq("user_id", id);
        const wasAdmin = (current ?? []).some((r: any) => r.role === "admin");
        if (wasAdmin && role !== "admin" && (await adminCount()) <= 1) throw new Fail("There must always be at least one administrator.");
        await db.from("user_roles").delete().eq("user_id", id).neq("role", role);
        await db.from("user_roles").upsert({ user_id: id, role }, { onConflict: "user_id,role", ignoreDuplicates: true });
        await audit("change_role", id, { from: (current ?? []).map((r: any) => r.role), to: [role] });
        return json({ ok: true });
      }

      case "reset_password": {
        const id = String(body.user_id ?? "");
        const password = String(body.password ?? "");
        if (password.length < 10) throw new Fail("The new password must be at least 10 characters.");
        const { data: roles } = await db.from("user_roles").select("role").eq("user_id", id);
        if (!roles?.length) throw new Fail("That account has no dashboard access.");
        const { error } = await db.auth.admin.updateUserById(id, { password });
        if (error) throw new Fail(error.message);
        await audit("reset_password", id, { by: me.email });
        return json({ ok: true });
      }

      case "remove_access": {
        const id = String(body.user_id ?? "");
        if (id === me.id) throw new Fail("You can't remove your own access.");
        const { data: current } = await db.from("user_roles").select("role").eq("user_id", id);
        if ((current ?? []).some((r: any) => r.role === "admin") && (await adminCount()) <= 1)
          throw new Fail("There must always be at least one administrator.");
        await db.from("user_roles").delete().eq("user_id", id);
        // Their session stops working for anything protected straight away: every check reads user_roles live.
        await audit("remove_access", id, { roles: (current ?? []).map((r: any) => r.role) });
        return json({ ok: true });
      }

      default:
        throw new Fail("Unknown action");
    }
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Something went wrong" }, 500);
  }
});
