# JollyRx Admin – Plant Vault and RFQ pipeline

Admin panel for **JollyRx**, a prototype B2B pharma contract-manufacturing platform. It holds the
**Plant Vault**: fictional plants with confidential fields (real plant name, factory address, licence
number) mapped to a public **Masked Node ID**, and the RFQs buyers send from the storefront.

- **Live:** https://jollyrx.onrender.com (the home URL opens the admin login)
- **Storefront and API:** [zoho-commerce](https://github.com/Sj14122004/zoho-commerce) ·
  https://jollyrx-storefront.onrender.com

## Pages

| Page | What it does |
|---|---|
| Dashboard | RFQ totals, conversion, demand by product, latest RFQs |
| Plants | The vault: add/edit plants; confidential fields stay hidden until "Reveal", which is logged |
| RFQ Inquiries | Storefront RFQs by Node ID: board or table view, status changes, notes, delete closed RFQs |
| Requests | Quotes, orders, batches, documents and payments for logged-in buyers (via the Worker) |
| Buyers | Approve or reject buyer accounts; see email and phone (call / WhatsApp links) |
| Messages | Contact messages from buyers |

Login uses a Supabase account listed in `public.admins`, with a text CAPTCHA on the login page.

## Code layout

| File | Contents |
|---|---|
| `admin/js/db.js` | Supabase client, loading screen, all vault and RFQ queries, commerce API calls |
| `admin/js/core/helpers.js` | Formatting, escaping, badges, toasts |
| `admin/js/core/shell.js` | Shared page shell: logout, signed-in user, New badge, realtime |
| `admin/js/pages/login.js` | Login page and its CAPTCHA |
| `admin/js/pages/dashboard.js` | Dashboard stats, charts and pipeline |
| `admin/js/pages/plants.js` | Plant Vault page |
| `admin/js/pages/rfqs.js` | RFQ Inquiries: board, table, drawer, notes, delete, CSV |
| `admin/js/commerce/shared.js` | Buyer-portal constants and helpers shared by the pages below |
| `admin/js/commerce/dashboard.js` | Sidebar badges and the dashboard's buyer-portal panel |
| `admin/js/commerce/requests.js` | Buyer Requests page |
| `admin/js/commerce/buyers.js` | Buyers page |
| `admin/js/commerce/messages.js` | Messages page |
| `admin/js/charts.js` | SVG charts |
| `admin/js/app.js` | Router: runs the current page's code (loaded last) |

Code is formatted with Prettier at 100 characters per line (`.prettierrc`).

## Data and security (Supabase)

| Table / function | Notes |
|---|---|
| `plants` | Public role can read only `node, molecule, form, cert, moq` (column privileges). `name, address, license` are admin-only. |
| `reveal_plant(node, context)` | Admin-only; returns the real identity and writes to `reveal_log` |
| `rfqs`, `rfq_events` | RFQs mapped to a Node ID, with a status history and notes |
| `log_rfq_from_api(...)` | Lets the commerce Worker log RFQs; needs a key whose SHA-256 is in `private.api_keys` |
| `set_rfq_status_from_api(...)` | Lets the Worker move an RFQ forward when the buyer acts on it (same key) |
| `match_plants(...)` | Public match-finder over the masked columns |

Migrations are in `supabase/migrations/`.

## Run locally

```bash
cd admin
cp .env.example .env      # SUPABASE_URL, SUPABASE_KEY (publishable key), COMMERCE_API (Worker URL)
npm start                 # writes js/config.js and serves the site
```

Or serve the repo root with any static server (for example `python -m http.server 8080`) and open
http://localhost:8080.

## Deploy (Render)

Static site, build command:

```
mkdir -p dist && cp -r index.html admin dist/ && rm -rf dist/admin/scripts dist/admin/package.json dist/admin/.env*
```

Publish directory `dist`. `admin/js/config.js` is committed and holds only public values.
