# Ammachi Kolukattai — Multi-Page Food Delivery Web App & Admin Panel

A production-quality, mobile-first multi-page food delivery web application and full administrative panel for **Ammachi Kolukattai** (Madurai, Tamil Nadu — `9°56'49.8"N 78°07'46.4"E`).

Built with **plain HTML5, CSS3, and vanilla JavaScript** on the frontend (no React, Vue, or Angular) and **Node.js + Express + MySQL (`mysql2/promise`)** on the backend.

## Folder Structure

```
├── database/
│   ├── schema.sql              # Normalized MySQL schema (15 tables, FKs, indexes)
│   ├── seed.sql                # Sample catalog, inventory, offers, combos & settings
│   ├── supabase-schema.sql     # PostgreSQL / Supabase schema with live tracking & RLS
│   └── supabase-seed.sql       # PostgreSQL seed data & sequence sync
├── server/
│   ├── config/env.js           # Environment loader
│   ├── db/
│   │   ├── index.js            # DB adapter (Supabase -> MySQL -> local JSON fallback)
│   │   ├── supabase.js         # @supabase/supabase-js server-side repository
│   │   ├── mysql.js            # Parameterized mysql2/promise queries only
│   │   ├── jsonStore.js        # Persistent file-backed store for zero-config preview
│   │   └── seedData.js         # Shared Madurai seed dataset
│   ├── middleware/
│   │   ├── auth.js             # JWT HttpOnly cookie auth + RBAC + first-run admin setup
│   │   ├── csrf.js             # Double-submit CSRF token & Origin protection
│   │   └── upload.js           # Safe image upload handler (MIME/extension/size check)
│   ├── utils/
│   │   ├── distance.js         # Haversine formula + ceil rounding + Google Maps Distance Matrix
│   │   ├── pricing.js          # Server-authoritative totals, offers & ₹12/km delivery fee
│   │   └── validation.js       # Input validation & URL sanitization
│   ├── routes/
│   │   ├── public.js           # Storefront API + sitemap.xml + dynamic SEO metadata
│   │   ├── auth.js             # Customer signup, login, logout, forgot-password
│   │   ├── user.js             # Profile, saved addresses, cart sync, order history
│   │   ├── orders.js           # Guest & authenticated checkout, live tracking
│   │   ├── adminAuth.js        # Admin login, logout, status & first-run claim setup
│   │   └── admin.js            # Protected CRUD for every module + tracking + reports/CSV
│   └── app.js                  # Express app (Helmet, rate limits, static pages, APIs)
├── public/
│   ├── css/                    # main.css (storefront) & admin.css (admin panel)
│   ├── js/                     # Vanilla JS modules (incl. map-widget.js & track.js) & admin/
│   ├── admin/                  # Separate admin HTML pages
│   ├── index.html, menu.html, offers.html, about.html, cart.html,
│   │   checkout.html, order-success.html, track.html, login.html, signup.html, account.html
│   └── robots.txt
├── server.js                   # Entry point (port 3000)
└── .env.example
```

## Setup Instructions

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Database option A — Supabase (PostgreSQL, recommended)**
   - Create a project in Supabase and open the **SQL Editor**.
   - Run `database/supabase-schema.sql` first, then `database/supabase-seed.sql`.
   - Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in `.env` (keep the service role key strictly server-side — never expose it in client code).

3. **Database option B — MySQL**
   ```bash
   mysql -u root -p < database/schema.sql
   mysql -u root -p < database/seed.sql
   ```

4. **Configure environment variables**
   Copy `.env.example` to `.env` and set your Supabase or MySQL credentials, `JWT_SECRET`, and optional `ADMIN_PASSWORD` and `GOOGLE_MAPS_API_KEY`:
   ```bash
   cp .env.example .env
   ```

5. **Start the server**
   ```bash
   npm start
   ```
   Open `http://localhost:3000` for the customer storefront, `http://localhost:3000/track.html` for live order tracking, and `http://localhost:3000/admin/login.html` for the admin panel.

## Delivery Location & Order Tracking

- **Delivery Pin & GPS Picker**: On `/checkout.html` (and optional GPS capture on `/account.html`), customers can use browser GPS, tap the interactive Madurai SVG map to drop a delivery pin, enter latitude/longitude manually, or click **Calculate from address** for live Haversine distance & fee calculation.
- **Customer Live Tracking**: `/track.html` accepts an Order ID (plus optional phone number to unlock full delivery address and rider contact) and displays the 4-stage progress bar, route map with live rider pin, ETA, status history timeline, and 15-second auto-refresh while an order is active.
- **Admin Rider Dispatch**: In `/admin/orders.html`, open any order to update rider name, phone, ETA, and live coordinates (with one-click midway/destination presets).

## First-Time Admin Access

- If `ADMIN_PASSWORD` is configured in `.env`, sign in at `/admin/login.html` using `ADMIN_INITIAL_EMAIL` (default `admin@ammachikolukattai.in`) and that password.
- If `ADMIN_PASSWORD` is not set and no admin exists yet, `/admin/login.html` presents a **one-time First-Time Admin Setup** form where you create your password (hashed with bcryptjs and persisted on the server). Once claimed, setup locks automatically.

## Key Safeguards

- Supabase uses the server-side service role key only in Express, with RLS enabled on all 15 tables.
- All MySQL queries use `mysql2` parameterized placeholders (`?`) — zero string concatenation.
- Public order lookup masks full delivery address and rider phone unless the caller is the owning logged-in user or provides a matching phone number (last 6 digits).
- Passwords are hashed with `bcryptjs`; sessions use `HttpOnly; SameSite=None` cookies with CSRF double-submit token verification on every mutation route.
- Helmet security headers, strict rate limiting on auth/order endpoints, safe file upload validation, and server-side order pricing recalculation.
- **Note on Preview Mode**: If neither Supabase nor MySQL is configured in the current runtime, the server transparently uses a persistent local JSON datastore (`data/ammachi-store.json`) with identical schema and seed data so every storefront, tracking, and admin feature works immediately.
