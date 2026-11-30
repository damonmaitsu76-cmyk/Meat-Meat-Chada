# Meat Me at Chada

QR-based dining and reservation system for Samgyup Chada (IT 14 project).
React + Vite on the front end, Supabase (PostgreSQL, Auth, Realtime, pg_cron, Edge Functions) behind it.

## Run it locally

1. `npm install`
2. Create a `.env` file in the project root:

   ```
   VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```

3. `npm run dev`

Other scripts: `npm run lint`, `npm run build`, `npm run preview`.

## Set up the database

`supabase/sql` holds three files. Run them in the Supabase SQL Editor (paste the whole file, Run):

1. `reset.sql` – **only if the database already has the app's tables** (from the old files `01_schema.sql` … `14_hardening.sql`). It deletes every app table, function and scheduled job **and all their data**: reservations, requests, dishes, tables, settings, the activity log and staff profiles. Logins in Supabase Auth are kept. Export anything you need first (Reports > Export CSV). Printed QR codes stop working, because the tables get new codes.
2. `schema.sql` – the complete schema: tables, rules, functions, security, realtime and the three scheduled jobs (needs the `pg_cron` extension; if its first line fails, enable pg_cron under Database > Extensions and run the file again). It also creates every setting row.
3. `seed.sql` – sample tables and dishes, and links the first login to an admin profile (create `admin@chada.app` under Authentication > Users first; the steps are inside the file).

`schema.sql` is not an upgrade script: on a database that already has the tables, run `reset.sql` first. Deploy the matching front end right after, because function names and status words changed (see below).

What the schema guarantees:

- **One transition table per status**, enforced by a trigger on the table, so nothing can skip a step, including direct edits: requests go sent → accepted → ready → served (or rejected); reservations go pending → approved / declined / expired / cancelled by guest, approved → arrived / no-show / cancelled by guest / cancelled by staff; dining sessions go seated → ended by staff / ended by system.
- **Separate final states**, so Reports can tell them apart: `declined` (staff) vs `expired` (nobody answered), `cancelled_by_guest` vs `cancelled_by_staff`, `no_show`, a request's `rejected`, a session's `ended_by_system`.
- **Table status is derived, never stored.** The view `tables_now` works it out from seated sessions (dining), approved bookings whose time has come or a hold by hand (reserved), and nothing else (available). Staff change the hold only through "Mark as reserved/available".
- **No sentinel values.** A removed phone number is empty with `contact_removed_at`; the activity log says who acted in `actor` (`staff`, `guest`, `system`); a walk-in without a name is empty and shown as "Walk-in"; table and reservation links are tied to the status by CHECK constraints.
- **Column privileges.** Admins edit only the columns the screens edit (table number, seats, active, QR code; dish fields; an account's role and status; setting values). Everything else goes through the functions.
- **Shared rules.** Seats per table, usernames, roles, menu categories and name lengths live in `supabase/functions/_shared/rules.js` (used by the app and the Edge Function) and as CHECK constraints in `schema.sql`. `src/lib/rules.test.js` fails if the two disagree. The status words live in `src/lib/vocab.js` and are checked the same way.

Changed names, for anything outside this repo: `cancel_refill_request` is now `reject_refill_request`; reservation statuses `cancelled` and `auto_cancelled` are now `cancelled_by_guest` / `cancelled_by_staff` and `no_show`; the request status `cancelled` is now `rejected`; `restaurant_tables.status` is gone (read `tables_now`).

## Price

The unlimited-grill price (₱299 per person) is shown on the home page, the reservation form and the QR menu. It lives in one place, `src/lib/price.js`. The link-preview image (`public/og-image.jpg`) shows it too; after changing the price, set `PRICE` in `scripts/og-image.py` and make the image again from the project root:

```
pip install pillow fonttools brotli
python scripts/og-image.py
```

## Settings worth filling in

- **Contact** (phone number, Facebook or Messenger link): shown on the home page, on the reservation page, to big groups, and in the "online reservations are full" message. Empty fields stay hidden.
- **Only seated tables can order** (Tables card, off by default): a table can send requests only while a party is seated there, so a photo of a QR code is useless from home. Seat walk-ins on the dashboard before they order.

## Deploy the account function

Creating logins and resetting passwords runs on the server (`supabase/functions/manage-staff`). It imports `supabase/functions/_shared/rules.js`, which the CLI bundles with it. With the Supabase CLI installed and the project linked:

```
supabase functions deploy manage-staff
```

Staff change their own password by tapping their name at the top of any staff screen.

## Security headers

`public/_headers` adds security headers on Cloudflare. The Content-Security-Policy is enforced. If something new is blocked (the console says "Refused to ..."), add its site to the matching part of that line.

The app also asks tablets to keep the screen on while a staff page is open (Screen Wake Lock), so the live connection and the request alarm do not drop. It needs HTTPS, which Cloudflare provides.

## Turn off the old addresses

Once `VITE_PUBLIC_SITE_URL` and `VITE_STAFF_SITE_URL` are set, the app only runs on those two addresses (plus `www` and `localhost`). Any other address, such as the old `*.workers.dev` one, shows an "address retired" page with a button to the same page on the right address (`src/pages/Blocked.jsx`). That is a courtesy, not a lock, so also switch the old addresses off in Cloudflare:

1. Worker > Settings > Domains & Routes: disable **workers.dev** and, separately, **Preview URLs**. Disabling workers.dev does not disable preview, version or deployment URLs.
2. Put the same two settings in the Worker's config file, or the next deploy turns them back on (a dashboard-only change is undone by the next `wrangler deploy`, which is what Workers Builds runs):

   ```jsonc
   // wrangler.jsonc: keep your existing name and assets settings, add the last two lines
   {
     "workers_dev": false,
     "preview_urls": false
   }
   ```

   `name` must match the Worker's name in Cloudflare exactly. `npm run build` output goes to `dist`.

Clearing the DNS cache on your computer (`ipconfig /flushdns`) does not matter here: a workers.dev address is answered by Cloudflare, not by a DNS record you control.

## Branded blocked page

Cloudflare's default "Sorry, you have been blocked" page can only be replaced on a paid plan (Pro or higher). `public/blocked.html` is a ready, self-contained replacement in the app's look. After deploying:

1. Cloudflare dashboard > your domain > **Rules** > **Error Pages** (or **Custom Errors**) > WAF block > **Edit** > **Custom page**.
2. Enter `https://meat-me-at-chada.tech/blocked.html` and confirm.
3. After any later change to the file, select **Fetch custom page again** (Cloudflare keeps its own copy).

**On the Free plan** the Cloudflare page cannot be replaced, so stop using a Block rule for things a visitor can be sent away from:

- A rule that only blocks `/staff` or `/login` on `meat-me-at-chada.tech`: delete it. The app itself shows a branded "Forbidden" page for those paths on every address except the staff one, and never names or links to the staff address.
- A rule you want to keep (bots, a country, an IP list): the block page stays Cloudflare's. To show the branded one instead, turn the Block rule into a Redirect rule (**Rules** > **Redirect Rules** > **Create rule**): keep the same expression, add `and http.request.uri.path ne "/blocked-plain.html"` (without it, a country or IP rule catches the redirect itself and loops), choose **Static** and enter `https://meat-me-at-chada.tech/blocked-plain.html`. `public/blocked-plain.html` is `blocked.html` without Cloudflare's request code, which only the Custom page route can fill in.

A redirect sends the visitor on, it does not stop the request, so do not use it for anything that must be kept out. Keep a real Block rule for those and accept Cloudflare's page.

## Roles

| Role | Can do |
| --- | --- |
| Staff | Dashboard, request queue, reservations, dish availability |
| Manager | Everything staff can do, plus tables and QR codes, import, reports, accounts, settings, and editing the menu |

## Pages

| Address | Who | What |
| --- | --- | --- |
| `/menu/<qr-token>` | Customers | QR menu, tray, request status |
| `/reserve` | Customers | Reserve a table, check or cancel a reservation |
| `/login` | Staff, manager | Sign in with a username (the app adds `@chada.app`) |
| `/staff/dashboard` | All logged-in roles | Floor view, walk-ins, seating |
| `/staff/requests` | All logged-in roles | Request queue |
| `/staff/reservations` | All logged-in roles | Approve, decline, confirm arrival |
| `/staff/menu` | All logged-in roles | Dish availability; managers also add, edit, delete |
| `/staff/tables` | Manager | Tables and printable QR codes |
| `/staff/import` | Manager | Load the menu or table list from a CSV file |
| `/staff/reports` | Manager | Reservations, no-shows, guests served, busy days, activity log |
| `/staff/accounts` | Manager | Create accounts, reset passwords, change roles, deactivate |
| `/staff/settings` | Manager | Grace period, slot length, opening hours |

## Deploying

The app is a static site (Cloudflare Pages works). Set the two `VITE_` variables in the host's
settings, build with `npm run build`, and publish the `dist` folder. `public/_redirects` makes
links like `/menu/<token>` work after a page refresh.

Print the QR codes from the live site, or set the optional `VITE_PUBLIC_SITE_URL` in Cloudflare Pages if the live site is reached through a different address.

### Before you print the QR codes

1. Deploy the site.
2. Open the live site and log in.
3. Open **Tables & QR**, then select **Print all QR codes**.

A printed code contains the full web address. If the address changes later, print the codes again; the table tokens do not change.

## Before the restaurant uses it

The tables and dishes from `supabase/sql/seed.sql` are placeholders. Replace them with the real ones through
**Import** or the **Tables & QR** and **Menu** pages.
