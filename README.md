# SafeShelf — Household Pantry & Freshness Ledger

SafeShelf is a full-stack household pantry, expiration tracking, appliance warranty, and shopping list web application. It pairs a **React 18 / Vite SPA frontend** with **local-first browser persistence** (`localStorage`, `sessionStorage`, and a bundled 112-product catalog) and a **Node.js / Express + MongoDB** backend supporting JWT authentication, Optimistic Concurrency Control (OCC), validated image uploads, and RFC 4180 CSV shopping list imports.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Technology Stack](#2-technology-stack)
3. [Architecture](#3-architecture)
4. [Features](#4-features)
5. [Installation and Setup](#5-installation-and-setup)
6. [Running and Building](#6-running-and-building)
7. [Testing](#7-testing)
8. [Security and Data Handling](#8-security-and-data-handling)
9. [Project Structure](#9-project-structure)
10. [Known Limitations](#10-known-limitations)

---

## 1. Project Overview

SafeShelf helps households track what they have on hand, catch items before they expire, monitor appliance warranties, and maintain a replenishment list even when MongoDB is unavailable.

**Key capabilities:**
- Multi-tenant household accounts with JWT authentication (`POST /api/auth/register`, `POST /api/auth/login`, `PUT /api/auth/profile`)
- Pantry inventory management with Table and Grid views, category/status filters, detail drawer, and product photo uploads
- Visual expiry timeline, 4-stage expiry triage board, and appliance warranty ledger
- Smart shopping list with low-stock/out-of-stock auto-sync, CSV import preview, and print layout
- Offline-first catalog search backed by 112 local household items (`data/products.json`) and optional DummyJSON enrichment
- Schema-validated JSON export and restore backups

---

## 2. Technology Stack

| Layer | Technology / Version | Role in SafeShelf |
| :--- | :--- | :--- |
| **UI & Syntax** | React `18.3.1` (UMD vendor), ReactDOM `18.3.1`, JSX | Component rendering, hooks, and declarative UI templates (`src/**/*.jsx`) compiled via Vite classic JSX transform |
| **Build Tool** | Vite `^8.4.0` | Development server (`:5173`) with `/api` proxy and production bundling into `dist/` |
| **Routing** | React Router (`react-router-dom@^6.30.6`) | `BrowserRouter`, `Routes`, `Route`, `NavLink`, `Link`, and `ProtectedRoute` auth gating |
| **State Management** | React Context API (`createContext`, `useContext`) | `AppContext` / `useAppContext()` in `src/context/AppContext.jsx` for shared user/auth, alert preferences, cloud sync status, and toasts |
| **HTTP Clients** | Axios `^1.21.1` & native `fetch()` | Axios (`src/services/api.js`) handles React JSON auth/profile/catalog API calls with JWT interceptors; native `fetch()` handles Multer `FormData` uploads, classic `js/*.js` module sync/CRUD, and backend DummyJSON fetches |
| **Styling** | CSS3 + Tailwind CSS `4.3.5` (`@tailwindcss/vite`) | `css/styles.css` provides the core design system and responsive breakpoints; Tailwind CSS v4 is configured with Preflight disabled and `tw:` prefix in a 3-component pilot |
| **Client Storage** | `localStorage`, `sessionStorage` | Offline inventory, shopping lists, JWT token, OCC revision tracking, dismissed alerts, and tab-scoped telemetry (`SessionModule`) |
| **Backend Server** | Node.js, Express `^4.21.2` | REST API routing, static asset/SPA serving, error handling, and MongoDB fallback handling |
| **Database & ODM** | MongoDB, Mongoose `^8.9.5` | `User`, `Product`, and versioned `UserData` collections with multi-tenant `userId` isolation |
| **Security & Uploads** | `jsonwebtoken@^9.0.2`, `bcryptjs@^2.4.3`, `multer@^1.4.5-lts.1`, `helmet@^8.0.0`, `express-rate-limit@^7.5.0`, `dotenv@^16.4.7` | HS256 JWT auth, cost-12 bcrypt hashing, in-memory image/CSV uploads, CSP headers, IP rate limiting, and env config |
| **Dev & QA Tooling** | `nodemon@^3.1.9`, `playwright@^1.64.1`, EmailJS browser SDK CDN | Backend auto-reload (`dev:server`), browser E2E QA scripts, and optional client-side EmailJS hook (placeholder config only) |

---

## 3. Architecture

SafeShelf uses a **hybrid architecture** that pairs a modern Vite-bundled React/JSX application (`src/`) with existing global browser modules (`js/`) and a single Express backend (`server.js`).

```mermaid
flowchart TB
    HTML["index.html<br/>UMD React 18.3.1 + Classic js/* Modules + /src/main.js"]
    ReactApp["Vite React/JSX App (src/)<br/>BrowserRouter -> AppProvider -> SafeShelfApp"]
    Axios["Axios Client (src/services/api.js)<br/>JSON Auth, Profile & Picker Calls"]
    ClassicJS["Classic Domain Modules (js/)<br/>StorageModule (fetch), CatalogStore, BackupModule"]
    Express["Express Server (server.js)<br/>Helmet | Rate Limit | Auth | Multer | SPA Fallback"]
    Mongo[("MongoDB (Mongoose)<br/>Users | Products | UserData")]
    LocalData[("Local Fallback<br/>data/products.json + dataset_assets/")]

    HTML --> ReactApp
    ReactApp --> Axios
    ReactApp <-->|"Bridges & CustomEvents"| ClassicJS
    Axios -->|"REST JSON + Bearer JWT"| Express
    ClassicJS -->|"Inventory CRUD, OCC Sync & Uploads (fetch)"| Express
    Express <-->|"Mongoose ODM"| Mongo
    Express -.->|"Offline fallback"| LocalData
```

### Entry Point, Script Loading Order & Single React Runtime
1. [index.html](index.html) defines `<div id="root"></div>` and sets `window.__SAFESHELF_REACT__ = true` (which prevents [js/dashboard.js](js/dashboard.js) from running its legacy non-React DOM bootstrapper).
2. Classic `<script>` tags load sequentially before the Vite module entry:
   - Self-hosted React 18.3.1 UMD bundles: `js/vendor/react.js` and `js/vendor/react-dom.js`
   - Global domain modules: `js/config.js` → `js/auth.js` → `js/inventory.js` → `js/dataset-catalog.js` → `js/features.js` → `js/dashboard.js`
3. `<script type="module" src="/src/main.js"></script>` loads `css/styles.css`, `src/styles/tailwind.css`, and the JSX modules, then calls `mountSafeShelfApp()` ([src/components/App.jsx](src/components/App.jsx)).
4. **Single React Runtime:** [vite.config.js](vite.config.js) aliases `/^react$/` and `/^react-dom$/` to [src/shims/react.js](src/shims/react.js) and [src/shims/react-dom.js](src/shims/react-dom.js), re-exporting `window.React` and `window.ReactDOM`. Both `react-router-dom` and Vite-compiled classic JSX (`React.createElement`) run against the same `18.3.1` runtime without bundling a duplicate copy of React.

### Key Directories & Compatibility Bridges
- **`src/`:** Active React/JSX frontend — routes (`ProtectedRoute`, `routeMap.js`), `AppContext`, Axios client (`src/services/api.js`), views (`ViewsCore.jsx`, `ViewsSecondary.jsx`), overlays (`Modals.jsx`), primitives (`UiHelpers.jsx`), React shims, and Tailwind entry CSS.
- **`js/`:** Classic global modules owning client-side `localStorage`/`sessionStorage` persistence, OCC cloud sync (`StorageModule`), catalog storage (`CatalogStore`), backup serialization (`BackupModule`), and validation helpers. `src/components/App.jsx` bridges legacy calls (`window.navigateToView`, `NavigationModule.navigateToView`, `window.__SAFESHELF_UI__`, and `'safeshelf:change'` custom events) directly into React Router and React state.
- **`server/`:** Express middleware (`auth.js`), Mongoose models (`User.js`, `Product.js`, `UserData.js`), and route modules (`auth.js`, `products.js`, `userData.js`, `uploads.js`, `shoppingImport.js`).
- **`data/` & `dataset_assets/`:** `data/products.json` holds the 112-item reference pantry dataset (alongside category summary/slice exports in `data/category-summary.json` and `data/products-by-category/`), paired with 112 product images under `dataset_assets/`.
- **Development vs Production Serving:** During development, Vite serves `index.html` on `:5173` and proxies `/api`, `/uploads`, and `/dataset_assets` to Express on `:3000`. In production, `npm run build` compiles `src/` and copies the required classic `js/` scripts into `dist/`. `server.js` serves `dist/` (when `dist/index.html` exists) with an SPA history fallback (`app.get('*', ...)`) while returning JSON `404` for unmatched `/api/*` requests.

---

## 4. Features

- **Authentication & Household Settings (`/login`, `/settings`):** Email/password registration and sign-in, household display name/email updates (`PUT /api/auth/profile`), alert visibility toggles, and configurable expiry reminder thresholds (`3`, `7`, `14`, or `30` days).
- **Dashboard (`/dashboard`):** Freshness integrity ring, needs-attention summary, interactive expiry timeline across urgency zones, top categories breakdown, and quick navigation.
- **Pantry Inventory (`/inventory`):** Full create, edit, quick quantity adjustment, and delete workflows with Table/Grid toggle, search, category and status URL query filtering (`?category=...&status=...`), product detail slide-over drawer, and Multer image uploads.
- **Catalog Explorer (`/catalog`) & Picker:** Browse and search 112 bundled items across 10 departments (plus optional DummyJSON API results when reachable), inspect reference metadata in a preview modal, and autofill new pantry items or add directly to the shopping list.
- **Expiry Tracker (`/expiry`):** Groups inventory items into expired, expiring soon, upcoming, and fresh views with quick replenishment actions.
- **Appliance Warranty Ledger (`/warranty`):** Tracks items with warranty end dates, active/expiring/expired counts, and remaining coverage bars.
- **Shopping List (`/shopping`):** Quick-add items, purchased state toggles, automatic inclusion of low-stock or out-of-stock pantry items (with dismissal/suppression support), RFC 4180 CSV file preview/import, and `@media print` sheet formatting.
- **Analytics (`/analytics`):** Freshness distribution, department breakdown charts, and tab-scoped `SessionModule` activity stats (session start, products added, catalog searches).
- **Notification Center (`/notifications`) & Popover:** Surfaces active expiry and low-stock alerts with per-item dismissal and restore controls.
- **JSON Backup & Restore (`/settings`):** Schema-validated household export (`BackupModule.exportCurrentUser`) and import (`handleRestoreBackup`) covering inventory, shopping list, suppression/dismissal lists, and alert preferences, plus household data clear confirmation.

---

## 5. Installation and Setup

### Prerequisites
- **Node.js** (`v22.12+` or `v24` LTS recommended; verified in this workspace on `v24.18.0`)
- **npm** (`v9+` recommended; verified on `11.16.0`)
- **MongoDB** (optional for catalog-only offline mode; required for user accounts, cloud sync, and database persistence tests)
- **Chromium / Microsoft Edge / Google Chrome** (optional; used by Playwright browser QA and interactive demo scripts)

### Steps
1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```
3. Configure environment variables in `.env` (never commit real secrets):

| Variable | Default in `.env.example` | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP port Express listens on |
| `NODE_ENV` | `development` | Set to `production` to enforce strict `JWT_SECRET` startup check and `upgradeInsecureRequests` CSP |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/safeshelf` | MongoDB connection URI (`server.js`, seed scripts, persistence tests) |
| `JWT_SECRET` | `generate-a-unique-random-secret-at-least-32-characters` | HMAC-SHA256 signing secret (must be >= 32 chars and non-placeholder; required in `production`) |
| `JWT_EXPIRES_IN` | `7d` | JWT expiration window passed to `jsonwebtoken` |
| `TRUST_PROXY` | `false` | Enables Express `trust proxy` (`1`) when set to `'true'` |
| `EXTERNAL_PRODUCTS_ENABLED` | `true` | Set `'false'` to disable outbound DummyJSON enrichment |
| `EXTERNAL_PRODUCTS_URL` | `https://dummyjson.com/products?limit=100` | Optional external catalog feed URL |
| `RESEND_API_KEY` | *(empty)* | Optional server-side Resend API key for email features |
| `EMAIL_FROM` | `SafeShelf <onboarding@resend.dev>` | Sender address; use a verified sender in production |
| `APP_URL` | `http://localhost:3000` | Public app URL used in email links |
| `UPLOAD_DIR` | *(unset)* | Optional absolute directory for uploaded images; use a mounted persistent disk path on Render |
| `EXPIRY_REMINDER_ENABLED` | `true` | Enables the scheduled pantry reminder scan; coordinated across instances through MongoDB |
| `EXPIRY_REMINDER_INTERVAL_MINUTES` | `60` | Reminder scan interval, minimum 5 minutes |
| `GEOLOCATION_TIMEOUT_MS` | `4000` | Optional external geolocation lookup timeout in milliseconds |

   Generate a random 32-byte hex `JWT_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. *(Optional, requires MongoDB)* Seed catalog records and the demo household (`demo@safeshelf.com` / `password`):
   ```bash
   npm run import:products
   npm run seed:demo
   ```

---

## 6. Running and Building

### Exact Commands (`package.json`)
- **Development (two terminals):**
  1. Start the Express API server (with `nodemon` auto-reload):
     ```bash
     npm run dev:server
     ```
  2. Start the Vite dev server on `http://localhost:5173` (proxies `/api`, `/uploads`, `/dataset_assets` to `http://localhost:3000`):
     ```bash
     npm run dev
     ```
- **Production Build:**
  ```bash
  npm run build
  ```
  Compiles `src/` and CSS into `dist/` and copies the required classic `js/` scripts into `dist/js/`.
- **Production Server (`http://localhost:3000`):**
  ```bash
  npm start
  ```
  Express serves `dist/` when `dist/index.html` is present. If the build is missing, API routes remain available and frontend routes return a clear `503`.
- **Vite Preview (`http://localhost:4173`):**
  ```bash
  npm run preview
  ```
  Previews the `dist/` bundle with the same proxy rules to Express `:3000` (requires backend running on `:3000`).

### Deploying on Render
[render.yaml](render.yaml) defines a Node web service using `npm ci && npm run build`, `npm start`, and `/api/health`. `autoDeploy` is disabled so connecting the repository does not automatically deploy each push.

Set the prompted `MONGODB_URI`, `JWT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_URL` values in Render's environment settings. Use a unique random JWT secret of at least 32 characters and a verified sender address. Render supplies `PORT`; the service also sets `NODE_ENV=production` and `TRUST_PROXY=true`.

The app keeps the existing `/uploads/<filename>` URLs and accepts an optional absolute `UPLOAD_DIR`. For durable images, attach a Render persistent disk and set `UPLOAD_DIR` to its mount path (for example `/var/data/uploads`). The blueprint deliberately does not provision a disk, avoiding an immediate paid resource. Without a persistent disk, uploads remain functional but are stored on the instance's ephemeral filesystem and can disappear after a restart, redeploy, or instance replacement. Existing uploads are not migrated automatically.

Expiry reminders use a MongoDB-backed lease so only one running instance performs each scheduled scan; the lease is renewed during long scans and released on completion. All instances must use the same MongoDB database for this coordination. If MongoDB is unavailable, the reminder scan is skipped. Render's free web service may sleep when idle, so in-process reminder timers are not reliable on that plan; use an always-on instance if scheduled emails must run on time.

---

## 7. Testing

SafeShelf separates Node-based checks/API suites from browser E2E automation.

### Node Verification Suites
- **`npm test`** executes six sequential steps:
  1. **`npm run check`** — `node --check` syntax validation across `server.js`, `server/**`, `js/**`, and `scripts/**` (note: JSX files under `src/` are compiled by `npm run build` rather than `node --check`).
  2. **`npm run test:concurrency`** (`scripts/test-batch2-concurrency.js`) — In-memory Express + `MockUserData` OCC version checks (`409 Conflict`, `400`, `E11000` race) and `StorageModule`/`AuthModule` logout checks in Node `vm`.
  3. **`npm run test:resilience`** (`scripts/test-db-resilience.js`) — Simulates MongoDB offline fallback (`503` on auth/user-data, `200` on local catalog/categories) and reconnection.
  4. **`npm run test:non-db`** (`scripts/test-non-db-features.js`) — Tests Helmet headers, offline catalog/cache, Multer CSV parsing/errors/`413` row cap, magic-byte image validation, backup schema checks, and form validators without requiring MongoDB.
  5. **`npm run test:persistence`** (`scripts/test-product-persistence.js`) — Runs live `Product` CRUD, `GET /api/products/:id` access control (public dataset vs authenticated owner vs cross-user isolation), and dataset preservation against MongoDB.
  6. **`npm run test:email`** (`scripts/test-email-system.js`) — Validates email behavior and pantry reminder scheduling against MongoDB with a mocked email transport.
- **`npm run test:api`** (`scripts/qa-api-security-tests.js`) — Runs API/security checks against a running Express server on `:3000` + MongoDB (health, Helmet, auth validation/409/401, profile updates, OCC 409, `user-data` & `products/:id` multi-tenant isolation, Multer image/CSV rejection & uploads, forged/non-ObjectId JWT rejection).

### Playwright Browser QA & Demo Scripts
*(Expect a running Express + MongoDB instance on `:3000` with the seeded demo user via `npm run seed:demo`; supports `HEADLESS=true`, `CHROME_PATH`, and `ARTIFACT_SCREENSHOTS_DIR` env vars)*
- **Browser QA Suite:**
  ```bash
  HEADLESS=true npm run test:browser
  ```
  Executes `scripts/qa-browser-tests.js` end-to-end across auth, dashboard, all views, inventory CRUD, Multer photo upload, catalog picker, shopping list, CSV import, settings update, reload persistence, mobile `390px` viewport, delete confirmation, and logout. Generates screenshots in `screenshots/` and results in `scripts/qa-browser-results.json` (both gitignored).
- **Interactive Chrome Demo:**
  ```bash
  npm run demo:live
  ```
  Runs `scripts/live-demo.js` in visible Chrome for walkthrough demonstrations.

---

## 8. Security and Data Handling

- **Password Hashing & Auth:** Passwords are hashed with `bcryptjs` (`12` rounds in `server/routes/auth.js`). Protected routes verify `HS256` JWTs (`jsonwebtoken`) and ensure `decoded.sub` is a valid MongoDB `ObjectId` (`server/middleware/auth.js`).
- **Route Access Control:** `GET /api/products/:id` allows public lookups only for `source !== 'user'` catalog/dataset items; user-created records require JWT authentication and strict `userId: req.user.sub` ownership (`server/routes/products.js`), matching `PUT` and `DELETE` scoping.
- **Rate Limiting & Headers:** Express applies `express-rate-limit` (`300` req / 15 min on `/api`; `30` req / 15 min on `/api/auth`), disables `x-powered-by`, enforces `1mb` strict JSON parsing, and sets `helmet` security headers (`crossOriginResourcePolicy: 'same-site'`, CSP directives).
- **Upload & CSV Bounds:** Image uploads (`POST /api/uploads/image`) require JWT auth, buffer in memory up to `5 MB`, inspect raw magic bytes (`PNG`, `JPEG`, `WebP`), and write randomized UUID filenames (`0o640`) with `nosniff` static serving. CSV imports (`POST /api/shopping-import/preview`) buffer up to `1 MB`, enforce `.csv` extensions/MIME types, strip BOM, cap at `500` data rows (`413`), and reject control characters.
- **Client XSS & Storage:** Dynamic HTML templates and image URLs in classic scripts are filtered via `escapeHTML()` and `safeImageURL()` (`js/config.js`). Offline-first data persists in `localStorage` and syncs to `/api/user-data` via integer OCC versioning (`version`).

**Security & Data Caveats:**
- JWT tokens are stored client-side in `localStorage` (`safeshelf_auth_token`) rather than `HttpOnly` cookies so offline/SPA flows can attach Bearer headers directly; this relies on XSS protections (`escapeHTML`, CSP, React auto-escaping) to protect stored tokens.
- Helmet CSP includes `'unsafe-inline'` in `scriptSrc`, `scriptSrcAttr`, and `styleSrc` (`server.js`) and `index.html` loads `@emailjs/browser@4` from jsDelivr without an SRI `integrity` hash.
- In-memory rate limiting resets across server restarts and assumes single-instance deployment unless backed by a shared store.

---

## 9. Project Structure

```text
SafeShelf-main/
├── css/
│   └── styles.css                 # Core editorial CSS theme, responsive rules & @media print
├── data/
│   ├── products.json              # Master 112-product local catalog dataset
│   ├── category-summary.json      # Category count summary export
│   └── products-by-category/      # Per-category JSON exports
├── dataset_assets/                # 112 bundled product images
├── dist/                          # Generated Vite production build (served by Express when built)
├── js/
│   ├── config.js, auth.js, inventory.js, dataset-catalog.js, features.js, dashboard.js
│   └── vendor/                    # Self-hosted React 18.3.1 & ReactDOM 18.3.1 UMD scripts
├── scripts/                       # Seeders, API/concurrency/resilience/persistence tests & Playwright QA
├── server/
│   ├── middleware/                # JWT authentication middleware (auth.js)
│   ├── models/                    # Mongoose schemas: User, Product, UserData
│   └── routes/                    # Express routers: auth, products, userData, uploads, shoppingImport
├── src/
│   ├── main.js                    # Vite module entry point
│   ├── components/                # Active JSX components (App.jsx, views/, modals/, ui/)
│   ├── context/                   # AppContext & useAppContext()
│   ├── routes/                    # routeMap.js & ProtectedRoute.jsx
│   ├── services/                  # Centralized Axios instance & interceptors (api.js)
│   ├── shims/                     # React / ReactDOM shims pointing to window globals
│   └── styles/                    # Tailwind CSS v4 pilot entry (tailwind.css)
├── uploads/                       # Runtime user-uploaded images (.gitkeep tracked)
├── render.yaml                    # Render Node web-service blueprint
├── .env.example                   # Environment template
├── index.html                     # Root HTML shell mounting #root
├── package.json                   # Dependencies and npm scripts
├── server.js                      # Express server, middleware, static hosting & SPA fallback
└── vite.config.js                 # Vite config, React aliases, @tailwindcss/vite & dev proxy
```

---

## 10. Known Limitations

- **Hybrid Frontend & Legacy Files:** Core persistence, backup, and inventory REST calls (`StorageModule`) remain in global `js/*.js` scripts alongside the modern Vite/JSX layer in `src/`.
- **Scoped Axios Migration:** Axios (`src/services/api.js`) handles React JSON auth/profile/catalog requests (`login`, `register`, `profile`, modal catalog search), whereas `StorageModule` (`js/auth.js`), `js/dataset-catalog.js`, and multipart `FormData` uploads (`Modals.jsx`, `ViewsSecondary.jsx`) continue using `fetch()`.
- **Selective Tailwind CSS Pilot:** Tailwind CSS v4 (`src/styles/tailwind.css`) is intentionally scoped with the `tw:` prefix and Preflight disabled, and is currently applied only to three pilot components (`SubpageHeader`, `CatalogPreviewModal`, and `ConfirmDialog`) while the rest of the UI uses `css/styles.css`.
- **Placeholder EmailJS Integration:** `EMAIL_CONFIG` in [js/config.js](js/config.js) contains `YOUR_SERVICE_ID` / `YOUR_TEMPLATE_ID` / `YOUR_PUBLIC_KEY` placeholders; the UI notifies users that configuration is required unless real credentials are supplied.
- **Client-Only Alert Preferences & Upload Cleanup:** `notificationsEnabled` and `reminderDays` are stored in client `localStorage` rather than MongoDB `User` documents, so they reset to defaults (`true`, `7` days) on fresh sign-in. Deleted inventory items do not automatically remove image files from `uploads/`.
