// office-lunch server function — identity and test-order authorisation. Not deployed until approved (step 3d).
// Everything here runs on the server. Nothing the browser sends can choose the account (user_id) or make
// itself an administrator: both come only from a session token verified by Supabase Auth.

export interface Caller { id: string | null; email: string | null; isAdmin: boolean; kind: "guest" | "customer" | "admin" }

export interface AuthDeps {
  /** Supabase Auth: verifies the token's signature, expiry and that the session still exists. null = invalid. */
  getUser(token: string): Promise<{ id: string; email: string | null } | null>;
  /** Database check (service role): does this account have the admin role in user_roles? */
  isAdmin(userId: string): Promise<boolean>;
  /** The public (anon / publishable) key a signed-out browser sends. It identifies the site, not a person. */
  anonKey: string;
}

export class AuthError extends Error {
  constructor(message: string, public code: string, public status: number) { super(message); }
}

/** Works out who is calling, from the Authorization header only. */
export async function resolveCaller(req: Request, deps: AuthDeps): Promise<Caller> {
  const header = req.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // Guest checkout: no token, or only the site's public key.
  if (!token || token === deps.anonKey) return { id: null, email: null, isAdmin: false, kind: "guest" };
  const user = await deps.getUser(token);
  // A token that is forged, expired or signed out is refused — never quietly treated as a guest,
  // so a customer is never left thinking an order is in their account when it isn't.
  if (!user) throw new AuthError("Your sign-in has expired. Please sign in again, or continue as a guest.", "SESSION_INVALID", 401);
  const admin = await deps.isAdmin(user.id);
  return { id: user.id, email: user.email, isAdmin: admin, kind: admin ? "admin" : "customer" };
}

/** Builds the call to ol_place_checkout. The browser's body is untrusted. */
export function buildCheckoutCall(body: Record<string, unknown>, caller: Caller): { payload: Record<string, unknown>; callerId: string | null } {
  // Drop any identity or authority fields the browser may have added.
  const { user_id: _u, is_test: _t, test, _caller: _c, ...rest } = body as Record<string, any>;
  const wantsTest = test === true;
  if (wantsTest) {
    if (!caller.isAdmin) throw new AuthError("Test orders can only be placed by an administrator.", "TEST_NOT_ALLOWED", 403);
    const email = String(rest.customer?.email ?? "").toLowerCase();
    if (!email.endsWith("@example.invalid")) throw new AuthError("Test orders must use an @example.invalid email address.", "TEST_EMAIL", 400);
  }
  return { payload: { ...rest, is_test: wantsTest }, callerId: caller.id };
}

/*
  How index.ts will use it (sketch):

  const caller = await resolveCaller(req, {
    anonKey: Deno.env.get("SUPABASE_ANON_KEY")!,
    getUser: async (t) => (await createClient(URL, ANON, { global: { headers: { Authorization: `Bearer ${t}` } } }).auth.getUser()).data.user,
    isAdmin: async (id) => !!(await db.rpc("has_role", { _user_id: id, _role: "admin" })).data,
  });
  const { payload, callerId } = buildCheckoutCall(await req.json(), caller);
  const { data, error } = await db.rpc("ol_place_checkout", { _p: payload, _caller: callerId });   // db = service role

  The database function then checks again on its own: it refuses is_test unless _caller has the admin
  role, refuses an unknown _caller, and takes user_id only from _caller (tests T39-T43).
*/
