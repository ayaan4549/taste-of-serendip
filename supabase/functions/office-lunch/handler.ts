// office-lunch server function: request handling, independent of how the database is reached (so it can be
// tested against an isolated database or with mocks).
import { AuthError, resolveCaller, type AuthDeps, type Caller } from "./auth.ts";
import { buildPayload, CheckoutError, districtOf, mapDbError, normalisePostcode } from "./validate.ts";

export interface Db {
  /** Calls ol_place_checkout(_p, _caller). Returns its JSON or throws a database error ({ code, message }). */
  placeCheckout(payload: unknown, callerId: string | null): Promise<any>;
  /** Active delivery or collection windows (id, kind, start_time, end_time, weekdays). */
  activeWindows(): Promise<{ id: string; kind: string; start_time: string; end_time: string; weekdays: number[] }[]>;
  /** The active Office Lunch zone for a postcode district, or null. */
  zoneForDistrict(district: string): Promise<{ name: string; fee_pence: number; minimum_type: string | null; minimum_amount: number | null } | null>;
  /** Customer-facing settings (ol_public_settings), or null when not installed. */
  publicSettings(): Promise<{ delivery: boolean; collection: boolean; ordering_enabled: boolean } | null>;
  /** A private view link for each order (existing order_access tokens). */
  orderLinks(orders: { id: string; order_number: string }[], site: string | null): Promise<Record<string, string>>;
  /** Tells staff a genuine order arrived (existing push notifications). Never called for tests. */
  notifyStaff(reference: string, days: number, totalPence: number): Promise<void>;
}

export interface Result { status: number; body: Record<string, unknown> }
const ok = (body: Record<string, unknown>): Result => ({ status: 200, body });
const err = (e: { message: string; code: string; status?: number }): Result => ({ status: e.status ?? 400, body: { error: e.message, code: e.code } });

export async function handle(req: Request, db: Db, auth: AuthDeps): Promise<Result> {
  let body: Record<string, any>;
  try { body = await req.json(); } catch { return err({ message: "Invalid request.", code: "BAD_JSON" }); }
  let caller: Caller;
  try { caller = await resolveCaller(req, auth); } catch (e) {
    if (e instanceof AuthError) return err(e);
    throw e;
  }
  try {
    switch (body.action) {
      case "options": {
        // Delivery and collection times customers can choose. Zones and fees are never listed.
        const settings = await db.publicSettings();
        if (!settings) throw new CheckoutError("Office Lunch ordering isn't available yet.", "NOT_AVAILABLE", 503);
        const windows = await db.activeWindows();
        return ok({
          delivery: settings.delivery, collection: settings.collection, ordering_enabled: settings.ordering_enabled, is_admin: caller.isAdmin,
          windows: windows.filter((w) => (w.kind === "delivery" ? settings.delivery : settings.collection))
            .map((w) => ({ id: w.id, kind: w.kind, start: w.start_time.slice(0, 5), end: w.end_time.slice(0, 5), weekdays: w.weekdays })),
        });
      }
      case "check_postcode": {
        const pc = normalisePostcode(body.postcode);
        if (!pc) throw new CheckoutError("Please enter a valid UK postcode.", "POSTCODE");
        const zone = await db.zoneForDistrict(districtOf(pc));
        if (!zone) return ok({ postcode: pc, deliverable: false, message: `Sorry, we don't deliver Office Lunch to ${districtOf(pc)} yet.` });
        return ok({ postcode: pc, deliverable: true, zone: zone.name, fee_pence: zone.fee_pence, minimum_type: zone.minimum_type, minimum_amount: zone.minimum_amount });
      }
      case "place": {
        // Test orders: only an administrator's verified session may ask for one.
        const wantsTest = body.test === true;
        if (wantsTest && !caller.isAdmin) throw new CheckoutError("Test orders can only be placed by an administrator.", "TEST_NOT_ALLOWED", 403);
        const payload = await buildPayload(body, wantsTest);
        let result: any;
        try { result = await db.placeCheckout(payload, caller.id); } catch (e) { throw mapDbError(e as any); }
        const days = (result.days ?? []) as { date: string; order_id: string; order_number: string; total_pence: number }[];
        const links = await db.orderLinks(days.map((d) => ({ id: d.order_id, order_number: d.order_number })), req.headers.get("origin"));
        if (!result.already_submitted && !wantsTest) await db.notifyStaff(result.reference, days.length, result.total_pence).catch(() => undefined);
        return ok({
          reference: result.reference, total_pence: result.total_pence, already_submitted: !!result.already_submitted, test: wantsTest,
          days: days.map((d) => ({ date: d.date, order_number: d.order_number, total_pence: d.total_pence, view_url: links[d.order_id] ?? null })),
        });
      }
      default:
        throw new CheckoutError("Unknown action.", "UNKNOWN");
    }
  } catch (e) {
    if (e instanceof CheckoutError) return err(e);
    console.error("office-lunch", e);
    return err({ message: "Something went wrong. Nothing has been ordered. Please try again.", code: "SERVER", status: 500 });
  }
}
