# Taste of Serendip

**One Island. Many Cultures. One Unforgettable Food Journey.**

Website and online ordering platform for Taste of Serendip, a Sri Lankan cloud kitchen in Glasgow.
Powered by GNEI AI Labs Ltd.

- **Website:** React + TypeScript + Vite + Tailwind CSS, hosted on Cloudflare Pages (https://taste-of-serendip.pages.dev)
- **Database, login, photo storage:** Supabase (project `taste-of-serendip`, London region)
- **Payments:** Stripe Checkout (GBP), confirmed only by verified Stripe webhooks
- **Emails:** Resend (optional until a domain is set up)

---

## What's included

| Area | Where |
| --- | --- |
| Public site: Home, Menu, Order Online, Our Story, Heritage, Delivery & Collection, Contact, FAQ, Allergens, Privacy, Terms, Refunds | `src/pages` |
| Basket (saved in the browser), dish options, portions, extras, instructions | `src/store/cart.ts`, `src/components` |
| Guest checkout, collection or delivery, postcode check, time slots, discount codes | `src/pages/Checkout.tsx` |
| Server-side pricing, slot checks, order creation, Stripe session | `supabase/functions/checkout` |
| Payment confirmation (the only place an order becomes "paid") | `supabase/functions/stripe-webhook` |
| Customer order tracking (order number + email or private link) | `supabase/functions/track-order` |
| Staff refunds through Stripe | `supabase/functions/admin-refund` |
| Our Story (`/our-story`) and Sri Lankan Food Heritage (`/heritage`): editorial pages built from editable sections | `src/pages/StoryPage.tsx`, admin: `src/admin/StoryAdmin.tsx` |
| Admin dashboard at `/admin` | `src/admin` |
| Database tables, security rules, menu seed | `supabase/migrations` |

### Security design
- Browsers only ever get the **publishable** Supabase key. Secret keys (Stripe secret, webhook secret, Resend key, Supabase service role) live only in Supabase Edge Function secrets.
- **Row Level Security** is on for every table. Customers cannot read orders at all from the browser. Guests see their own order only via `track-order`, which needs the order number **plus** the email used, or the private token in the confirmation link.
- Only users with the `admin` role can change the menu, prices, delivery rules, settings and discount codes. `staff` users can view and update orders.
- Prices are recalculated on the server from the database for every quote and order. Prices sent by the browser are ignored.
- An order is marked **paid** only when Stripe's signed webhook confirms it and the amount matches. Reaching the success page does nothing on its own.
- Each checkout has an idempotency key, so double-clicks or refreshes never create duplicate orders or duplicate Stripe sessions.
- Card details never touch this system (Stripe-hosted checkout).

---

## Setup guide

### 1. Supabase (already done)
The project `taste-of-serendip` (ref `axnmvzpmofhmjlzszhqy`, region eu-west-2) has all migrations and the four edge functions deployed.

To recreate it elsewhere: create a Supabase project, run each file in `supabase/migrations` in order (SQL editor or `supabase db push`), then deploy the functions in `supabase/functions` with `verify_jwt = false` (each function does its own checks).

### 2. Create the first admin account
1. Supabase dashboard → **Authentication → Users → Add user → Create new user**. Enter your email and a strong password and tick **Auto confirm user**.
2. Supabase dashboard → **SQL Editor**, run (with your email):
   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin' from auth.users where email = 'you@example.com';
   ```
3. Go to `https://<your-site>/admin` and sign in.

For kitchen staff who should only manage orders, use `'staff'` instead of `'admin'`.

Tip: in Supabase → Authentication → Sign In / Providers, turn **off** "Allow new users to sign up". Customers never need accounts, and this stops strangers creating logins.

### 3. Stripe
1. In Stripe, create a **sandbox** (test mode) for Taste of Serendip.
2. **Developers → API keys**: copy the **Secret key** (`sk_test_…`).
3. **Developers → Webhooks → Add endpoint**:
   - URL: `https://axnmvzpmofhmjlzszhqy.supabase.co/functions/v1/stripe-webhook`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`
   - Copy the **Signing secret** (`whsec_…`).
4. Supabase dashboard → **Edge Functions → Secrets**, add:
   - `STRIPE_SECRET_KEY` = `sk_test_…`
   - `STRIPE_WEBHOOK_SECRET` = `whsec_…`
   - `SITE_URL` = your site address, e.g. `https://taste-of-serendip.pages.dev`

**Going live:** complete Stripe account activation for the business, then repeat steps 2–4 with the **live** secret key and a live webhook endpoint. Do a real £1 test order and refund it.

### 4. Confirmation emails (Resend)
1. Create a free account at resend.com and verify your domain (this needs a domain you own).
2. Add Supabase secrets: `RESEND_API_KEY` and `EMAIL_FROM`, e.g. `Taste of Serendip <orders@yourdomain.co.uk>`.

Until then, orders still work and customers see their confirmation page and tracking. Only the email is skipped.

### 5. Hosting (Cloudflare Pages)
Cloudflare Pages project `taste-of-serendip` is connected to GitHub `ayaan4549/taste-of-serendip`; every push to `main` redeploys.
Build command `npm run build`, output folder `dist`. Environment variables (Cloudflare → Workers & Pages → taste-of-serendip → Settings → Variables), plus `NODE_VERSION` = `22`:
- `VITE_SUPABASE_URL` = `https://axnmvzpmofhmjlzszhqy.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` = the publishable key from Supabase → Settings → API Keys

`public/_redirects` handles page routing and `public/_headers` sets security headers. (`netlify.toml` is kept only in case you move back to Netlify; the site was moved off Netlify after its free credits ran out.)

**Custom domain:** Cloudflare → Workers & Pages → taste-of-serendip → Custom domains, then update `SITE_URL` in Supabase secrets.

### 6. Local development
```bash
cp .env.example .env    # fill in the two VITE_ values
npm install
npm run dev
```

---

## Kitchen dashboard (/admin)

Sign in at `/admin`. **Administrators** see every section; **Staff** see only Dashboard Overview, Live Orders and All Orders.

| Section | What it does |
|---|---|
| Dashboard Overview | Today's orders and sales, active orders, this week's weekend set menu bookings |
| Live Orders | Updates by itself (Supabase Realtime) with an optional chime; move orders New → Accepted → Preparing → Ready / Out for delivery → Completed |
| All Orders | Search by order number, name, email or phone; filter by status, type, payment and dates; CSV export; print; full status history and kitchen ticket per order |
| Menu Management / Categories | Dishes, prices, portions, extras, photos, availability; category order and visibility |
| Weekend Set Menus | Days, date range, order cut-off, maximum portions per day, allowed slots, delivery charge, sides; publish/unpublish and pause. The checkout server enforces all of these |
| Special Offers | Discount codes |
| Allergens & Ingredients | 14-allergen matrix per dish, ingredients, verification, printable chart |
| Customers | Built from orders (admin only), with marketing consent and CSV export |
| Delivery / Collection Management | Delivery areas, postcodes, charges, minimums; time slots, max orders per slot, pay on collection |
| Opening Hours | Weekly hours, pause ordering, temporary closures |
| Payment Management | Card / pay-on-collection switches, Stripe status, captured vs pending vs refunded, payment records |
| Sales & Reports | Daily/weekly/monthly sales, order count, average order value, best sellers, weekend set menu sales, collection vs delivery, refunds and cancellations |
| Website Content | Announcement banner, homepage text and photo, FAQs, policy pages, reviews, newsletter export |
| Restaurant Settings | Ordering switches, business and contact details, social links, allergen notice, halal statement |
| Administrator Accounts | Add staff/admins with a temporary password, change roles, reset passwords, remove access, activity (audit) log |

Every change made in the dashboard is written to `admin_audit_log` automatically and cannot be edited.

**New-order alerts.** The bell (top right of every dashboard page) shows how many orders are waiting to be accepted, pops up an alert and, if sound is on for that device, chimes (repeating every 30 seconds until accepted). To get alerts when the dashboard is closed, open the bell and tap **Turn on notifications** on each phone, tablet or computer. On iPhone, first add the dashboard to the Home Screen (Share → Add to Home Screen) and open it from there. Notifications are sent only for real orders: card payments confirmed by Stripe, or pay-on-collection orders. The signing keys are generated by the server and never leave it.

## Before you open: owner checklist
In `/admin`:
1. **Menu:** add a price, description, photo and allergens to each dish, and tick the "verified" boxes only after checking recipes and supplier labels. Dishes without a price show "Price to be confirmed" and can't be ordered.
2. **Opening Hours:** set your days and times (all days start closed).
3. **Delivery & Slots:** add delivery areas (postcode districts like `G3, G11`), fees and minimums, then create collection and delivery time slots.
4. **Settings:** contact details, WhatsApp number, social links, homepage photo. Add the halal statement only once ingredients, suppliers and preparation are verified.
5. **Our Story:** write your own story, upload a hero photo of Sri Lanka and food photos (pittu, babath curry, string hoppers, kottu, lamprais, rice and curry, watalappam, coconut toffee), and review every heritage section and its history label. Use only photos you own or have licensed.
6. **Pages & Reviews:** and have the Privacy, Terms and Refund drafts checked. Add your legal business name and address.
7. **Opening Hours → Accept online orders:** switch on when ready.

Also outside the website:
- Register the food business with Glasgow City Council at least 28 days before trading.
- Register with the ICO (data protection fee) if required for your business.

---

## Testing checklist

Use Stripe test card `4242 4242 4242 4242`, any future expiry date, any CVC and any postcode.

**Menu and basket**
- [ ] Menu loads on mobile and desktop; category chips jump to sections; search filters dishes
- [ ] Dishes with no price show "Price to be confirmed" and cannot be added
- [ ] Unverified allergens show the "being confirmed" warning
- [ ] Portion size, extras, quantity and instructions are added correctly; basket count updates
- [ ] Basket survives a page refresh; quantities can be changed and items removed

**Checkout**
- [ ] With ordering paused, checkout explains and blocks ordering
- [ ] Postcode outside the delivery areas shows "we don't deliver" and offers collection
- [ ] Postcode inside an area shows the fee; minimum order is enforced
- [ ] Only future slots appear (respecting preparation time, opening hours, holidays); full slots are disabled
- [ ] Valid, expired, used-up and minimum-order discount codes behave correctly
- [ ] Total = items + extras − discount + delivery

**Payments**
- [ ] Card payment → Stripe → back to confirmation, which shows "Confirming…" then "Thank you" once the webhook arrives
- [ ] Cancel on the Stripe page → back to checkout with the basket intact; order stays unpaid and is cancelled when the session expires (about 30 minutes)
- [ ] Declined card `4000 0000 0000 0002` → no paid order
- [ ] Double-clicking "Pay" creates only one order
- [ ] Order in Supabase shows `payment_status = paid` and a row in `payments` with the Stripe reference
- [ ] Pay on collection (if enabled) creates an order straight away

**Orders and admin**
- [ ] New paid order appears on the admin Overview within 20 seconds with the alert
- [ ] Accept → Preparing → Ready / Out for delivery → Completed; customer tracking page updates
- [ ] Reject/cancel works; Refund issues a Stripe refund and the order becomes Refunded
- [ ] Kitchen ticket prints cleanly
- [ ] Search by order number and filter by date/status work
- [ ] Reports show daily/weekly/monthly sales, best sellers, collection vs delivery

**Security**
- [ ] Signed-out visitors cannot open `/admin` pages or read orders (try the Supabase REST URL with the publishable key: `orders` returns nothing)
- [ ] Order tracking with the right order number but wrong email returns "not found"
- [ ] A staff account cannot see Menu, Settings or Promotions
- [ ] No secret keys appear in the website's JavaScript files

**Accessibility and performance**
- [ ] All forms work with keyboard only; focus outlines visible
- [ ] Lighthouse mobile score checked after adding real photos (compress photos to under ~300 KB)

### Our Story content rules
Each heritage section carries a label that is shown publicly: **Documented history**, **Cultural influence**, **Origins debated** or **Modern adaptation**. Keep these honest when editing. Few Sri Lankan dishes have one definite foreign origin. The starting text was written to be cautious and should still be reviewed by the owner.
