# SafeShelf — Household Pantry & Freshness Ledger

SafeShelf is a full-stack household pantry, expiration tracking, appliance warranty, and shopping list web application. It pairs a **React 18 / Vite SPA frontend** with **local-first browser persistence** (`localStorage`, `sessionStorage`, and a bundled 112-product catalog) and a **Node.js / Express + MongoDB** backend featuring JWT authentication, Optimistic Concurrency Control (OCC), validated image uploads, RFC 4180 CSV shopping list imports, and server-side **Resend** email notifications.

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Technology Stack](#2-technology-stack)
3. [Architecture](#3-architecture)
4. [Features](#4-features)
5. [API Endpoints Overview](#5-api-endpoints-overview)
6. [Installation and Setup](#6-installation-and-setup)
7. [Running, Building, and Deployment](#7-running-building-and-deployment)
8. [Testing and QA](#8-testing-and-qa)
9. [Security and Data Handling](#9-security-and-data-handling)
10. [Project Structure](#10-project-structure)
11. [Known Limitations](#11-known-limitations)

---

## 1. Project Overview

SafeShelf helps households track what is on their shelves, catch items before they expire, monitor appliance warranties, send shopping lists and pantry alerts via email, and keep a replenishment workflow available even when MongoDB is offline.

**Key capabilities:**
- Multi-tenant household accounts with JWT authentication (`POST /api/auth/register`, `POST /api/auth/login`, `PUT /api/auth/profile`) and OTP/link password recovery (`/reset-password`)
- Pantry inventory management with Table and Grid views, category/status filters, detail drawer, and Multer image uploads
- Visual expiry timeline, urgency triage views, and appliance warranty ledger
- Smart shopping list with low-stock/out-of-stock auto-sync, RFC 4180 CSV import preview, print layout, and one-click email delivery
- Server-side Resend email workflows: welcome emails, login security notices (with approximate IP geolocation), password reset OTPs/links, shopping list emails, and deduplicated pantry expiry/low-stock alerts
- Offline-first catalog search backed by 112 local household items (`data/products.json`) and optional DummyJSON enrichment, merged through a shared product-identity policy
- Schema-validated JSON export and restore backups

---

## 2. Technology Stack

| Layer | Technology / Version | Role in SafeShelf |
| :--- | :--- | :--- |
| **UI & Syntax** | React `18.3.1` (UMD vendor), ReactDOM `18.3.1`, JSX | Component rendering, hooks, and declarative UI (`src/**/*.jsx`) compiled via Vite classic JSX transform (`oxc.jsx.runtime: 'classic'`) |
| **Build Tool** | Vite `^8.4.0` | Dev server (`:5173`) with `/api`, `/uploads`, and `/dataset_assets` proxies, plus production bundling into `dist/` |
| **Routing** | React Router (`react-router-dom@^6.30.6`) | `BrowserRouter`, `Routes`, `Route`, `NavLink`, `Link`, and `ProtectedRoute` auth gating |
| **State Management** | React Context API (`createContext`, `useContext`) | `AppContext` / `useAppContext()` in [src/context/AppContext.jsx](src/context/AppContext.jsx) for auth identity, email preferences, cloud sync status, and toasts |
| **HTTP Clients** | Axios `^1.21.1` & native `fetch()` | Axios ([src/services/api.js](src/services/api.js)) handles React JSON auth/profile/preferences/catalog calls; native `fetch()` handles Multer `FormData` uploads, `StorageModule` OCC sync, classic `js/*.js` catalog/email calls, and backend outbound fetches |
| **Styling** | CSS3 + Tailwind CSS `^4.3.5` (`@tailwindcss/vite`) | [css/styles.css](css/styles.css) provides the editorial theme, responsive layout, and `@media print`; Tailwind CSS v4 ([src/styles/tailwind.css](src/styles/tailwind.css)) is configured with Preflight disabled and `tw:` prefix in a 3-component pilot |
| **Client Storage** | `localStorage`, `sessionStorage` | Offline inventory, shopping lists, JWT token, OCC revision tracking, dismissed alerts, and tab-scoped telemetry (`SessionModule`) |
| **Backend Server** | Node.js, Express `^4.21.2` | REST API routing, static asset/SPA serving, error handling, and MongoDB fallback handling |
| **Database & ODM** | MongoDB, Mongoose `^8.9.5` | `User`, `Product`, `UserData`, `PasswordReset`, and `EmailAlertState` collections with multi-tenant `userId` isolation |
| **Email Delivery** | Resend (`resend@^6.43.0`) | Server-only transactional emails (welcome, login alerts, password resets, shopping list delivery, scheduled pantry alerts) |
| **Security & Uploads** | `jsonwebtoken@^9.0.2`, `bcryptjs@^2.4.3`, `multer@^1.4.5-lts.1`, `helmet@^8.0.0`, `express-rate-limit@^7.5.0`, `dotenv@^16.4.7` | HS256 JWT auth, cost-12 bcrypt hashing, in-memory image/CSV uploads, CSP headers, IP/user rate limiting, and env config |
| **Dev & QA Tooling** | `concurrently@^10.1.0`, `nodemon@^3.1.9`, `playwright@^1.64.1` | Combined frontend/backend dev runner (`dev:full`), backend auto-reload (`dev:server`), and browser E2E QA & demo scripts |

---

## 3. Architecture

SafeShelf uses a **hybrid architecture** pairing a Vite-bundled React/JSX application (`src/`) with classic browser domain modules (`js/`) and a single Express backend (`server.js`).

```mermaid
flowchart TB
    HTML["index.html<br/>UMD React 18.3.1 + Classic js/* Modules + /src/main.js"]
    ReactApp["Vite React/JSX App (src/)<br/>BrowserRouter -> AppProvider -> SafeShelfApp"]
    Axios["Axios Client (src/services/api.js)<br/>Auth, Reset, Preferences, Profile & Picker Calls"]
    ClassicJS["Classic Domain Modules (js/)<br/>StorageModule (fetch), CatalogStore, BackupModule, EmailModule"]
    Express["Express Server (server.js)<br/>Helmet | Rate Limit | Auth | Multer | Resend | SPA Fallback"]
    Mongo[("MongoDB (Mongoose)<br/>User | Product | UserData | PasswordReset | EmailAlertState")]
    Resend["Resend API & ipwho.is<br/>Transactional Email & Approx Login Location"]
    LocalData[("Local Fallback<br/>data/products.json + dataset_assets/")]

    HTML --> ReactApp
    ReactApp --> Axios
    ReactApp <-->|"Bridges & CustomEvents"| ClassicJS
    Axios -->|"REST JSON + Bearer JWT"| Express
    ClassicJS -->|"OCC Sync, Uploads & Email (fetch)"| Express
    Express <-->|"Mongoose ODM"| Mongo
    Express -->|"Server-side HTTPS"| Resend
    Express -.->|"Offline fallback"| LocalData
```

### Entry Point, Script Loading Order & Single React Runtime
1. [index.html](index.html) mounts `<div id="root"></div>` and sets `window.__SAFESHELF_REACT__ = true` (preventing [js/dashboard.js](js/dashboard.js) from executing its legacy non-React DOM bootstrapper).
2. Classic `<script>` tags load sequentially before the Vite module entry:
   - Self-hosted React 18.3.1 UMD bundles: `js/vendor/react.js` and `js/vendor/react-dom.js`
   - Global domain modules: `js/config.js` → `js/auth.js` → `js/inventory.js` → `js/dataset-catalog.js` → `js/features.js` → `js/dashboard.js`
3. `<script type="module" src="/src/main.js"></script>` bundles the canonical `data/products.json` into the offline browser catalogue, loads styles and the JSX app, then calls `mountSafeShelfApp()` ([src/components/App.jsx](src/components/App.jsx)).
4. **Single React Runtime:** [vite.config.js](vite.config.js) aliases `/^react$/` and `/^react-dom$/` to [src/shims/react.js](src/shims/react.js) and [src/shims/react-dom.js](src/shims/react-dom.js), re-exporting `window.React` and `window.ReactDOM`. Both `react-router-dom` and Vite-compiled classic JSX run against the same `18.3.1` runtime without bundling a second copy of React.

### Key Directories & Compatibility Bridges
- **`src/`:** Active React/JSX frontend — routes (`ProtectedRoute`, `routeMap.js`), `AppContext`, Axios client (`src/services/api.js`), views (`ViewsCore.jsx`, `ViewsSecondary.jsx`), overlays (`Modals.jsx`), primitives (`UiHelpers.jsx`), React shims, and Tailwind entry CSS.
- **`js/`:** Classic global modules owning client-side `localStorage`/`sessionStorage` persistence, OCC cloud sync (`StorageModule`), catalog storage (`CatalogStore`), backup serialization (`BackupModule`), server-backed shopping list email calls (`EmailModule`), and validation helpers. `src/components/App.jsx` bridges legacy globals (`window.navigateToView`, `NavigationModule.navigateToView`, `window.__SAFESHELF_UI__`, and `'safeshelf:change'` custom events) directly into React Router and React state.
- **`server/`:** Express middleware (`auth.js`), Mongoose models (`User.js`, `Product.js`, `UserData.js`, `PasswordReset.js`, `EmailAlertState.js`), route modules (`auth.js`, `products.js`, `userData.js`, `uploads.js`, `shoppingImport.js`, `email.js`), and backend services (`emailService.js`, `emailTemplates.js`, `geolocationService.js`, `pantryAlertService.js`).
- **`data/` & `dataset_assets/`:** `data/products.json` holds the 112-item reference pantry dataset (alongside category summary and per-category exports under `data/category-summary.json` and `data/products-by-category/`), paired with 112 product images under `dataset_assets/`.
- **Catalogue source and synchronization:** `data/products.json` is the single canonical offline catalogue and is bundled into the browser build. The API overlays matching MongoDB dataset records by `datasetId`, then adds genuinely distinct external results. Matching uses barcodes when available, otherwise normalized singular/plural names with compatible brand and package/variant attributes; differing brands or explicit sizes remain separate. External API results are cached in memory and are not inserted into MongoDB. The browser clears its older example-product entries, rebuilds from the bundled data, then idempotently adds API-only products.
- **Development vs Production Serving:** In development, Vite serves `index.html` on `:5173` and proxies `/api`, `/uploads`, and `/dataset_assets` to Express on `:3000`. In production, `npm run build` compiles `src/` and copies the required classic `js/` scripts into `dist/`. `server.js` serves `dist/` (when `dist/index.html` exists) with an SPA history fallback (`app.get('*', ...)`) while returning JSON `404` for unmatched `/api/*` requests.

---

## 4. Features

- **Authentication, Recovery & Household Settings (`/login`, `/reset-password`, `/settings`):** Email/password registration and sign-in, forgot-password recovery with single-use 6-digit OTP or tokenized reset link, household display name/email updates (`PUT /api/auth/profile`), and server-synced notification preferences (`notificationsEnabled`, `reminderDays` of `3`/`7`/`14`/`30`, `loginNotifications`, `lowStockAlerts`, `expiryReminders`).
- **Dashboard (`/dashboard`):** Freshness integrity ring, needs-attention summary, interactive expiry timeline across urgency zones, top categories breakdown, and quick navigation.
- **Pantry Inventory (`/inventory`):** Full create, edit, quick quantity adjustment, and delete workflows with Table/Grid toggle, search, category and status URL query filtering (`?category=...&status=...`), product detail slide-over drawer, and Multer image uploads.
- **Catalog Explorer (`/catalog`) & Picker:** Browse and search 112 bundled items across 10 departments (plus optional DummyJSON API results when reachable), inspect reference metadata in a preview modal, and autofill new pantry items or add directly to the shopping list.
- **Expiry Tracker (`/expiry`):** Groups inventory items into expired, expiring soon, upcoming, and fresh views with quick replenishment actions.
- **Appliance Warranty Ledger (`/warranty`):** Tracks items with warranty end dates, active/expiring/expired counts, and remaining coverage bars.
- **Shopping List (`/shopping`):** Quick-add items, purchased state toggles, automatic inclusion of low-stock or out-of-stock pantry items (with dismissal/suppression support), RFC 4180 CSV file preview/import, `@media print` sheet formatting, and Resend email delivery to your registered or custom recipient address.
- **Analytics (`/analytics`):** Freshness distribution, department breakdown charts, and tab-scoped `SessionModule` activity stats (session start, products added, catalog searches).
- **Notification Center (`/notifications`) & Popover:** Surfaces active expiry and low-stock alerts with per-item dismissal and restore controls, complemented by server-side deduplicated email alerts.
- **JSON Backup & Restore (`/settings`):** Schema-validated household export (`BackupModule.exportCurrentUser`) and import (`handleRestoreBackup`) covering inventory, shopping list, suppression/dismissal lists, and alert preferences, plus household data clear confirmation.

---

## 5. API Endpoints Overview

| Prefix / Route | Auth | Purpose |
| :--- | :--- | :--- |
| `GET /api/health` | Public | Reports server status, MongoDB connectivity, local fallback, and JWT readiness |
| `POST /api/auth/register` | Public | Creates user account (bcrypt cost 12), issues JWT, sends async welcome email |
| `POST /api/auth/login` | Public | Authenticates user, issues JWT, sends async deduplicated login alert email |
| `POST /api/auth/forgot-password` | Public | Generates SHA-256 hashed 6-digit OTP + 64-hex reset link (15 min TTL) and sends email |
| `POST /api/auth/reset-password` | Public | Validates OTP or URL token (max 5 OTP attempts) and updates password |
| `GET/PUT /api/auth/preferences` | JWT | Reads or updates persisted `emailPreferences` on the `User` document |
| `PUT /api/auth/profile` | JWT | Updates household display name and email address |
| `GET /api/products`, `GET /api/products/categories` | Public | Searches local 112-item dataset, MongoDB catalog, and optional DummyJSON cache |
| `GET /api/products/:id` | Public / JWT | Public for `source !== 'user'`; requires JWT + owner `userId` for user items |
| `GET/POST/PUT/DELETE /api/products/inventory...` | JWT | Multi-tenant user inventory CRUD synced with `UserData.inventory` |
| `GET/PUT /api/user-data` | JWT | Cloud sync for `inventory` and `shoppingList` using integer OCC `version` (`409` on conflict) |
| `POST /api/uploads/image` | JWT | Validates JPEG/PNG/WebP MIME + magic bytes (max `5 MB`) and saves UUID file to `UPLOAD_DIR` |
| `POST /api/shopping-import/preview` | JWT | Parses RFC 4180 `.csv` uploads (max `1 MB`, 500 data rows) into structured preview items |
| `GET /api/email/status`, `POST /api/email/shopping-list` | JWT | Checks Resend configuration and emails the user's latest cloud shopping list |

---

## 6. Installation and Setup

### Prerequisites
- **Node.js** (`v22.12+` or `v24` LTS recommended; `render.yaml` targets `24.18.0`)
- **npm** (`v9+` recommended)
- **MongoDB** (optional for offline catalog-only mode; required for user accounts, cloud sync, email alerts, and database persistence tests)
- **Chromium / Google Chrome / Microsoft Edge** (optional; used by Playwright browser QA and interactive demo scripts)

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
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/safeshelf` | MongoDB connection URI (`server.js`, seed scripts, DB test suites) |
| `JWT_SECRET` | `generate-a-unique-random-secret-at-least-32-characters` | HMAC-SHA256 signing secret (must be >= 32 chars and non-placeholder; required in `production`) |
| `JWT_EXPIRES_IN` | `7d` | JWT expiration window passed to `jsonwebtoken` |
| `TRUST_PROXY` | `false` | Enables Express `trust proxy` (`1`) when set to `'true'` |
| `EXTERNAL_PRODUCTS_ENABLED` | `true` | Set `'false'` to disable outbound DummyJSON enrichment |
| `EXTERNAL_PRODUCTS_URL` | `https://dummyjson.com/products?limit=100` | Optional external catalog feed URL |
| `RESEND_API_KEY` | *(empty)* | Server-side Resend API key for transactional emails (never exposed to clients) |
| `EMAIL_FROM` | `SafeShelf <onboarding@resend.dev>` | Sender address; use a verified domain sender in production |
| `APP_URL` | `http://localhost:3000` | Public app URL used in password reset and email CTAs |
| `UPLOAD_DIR` | *(unset)* | Optional absolute directory for uploaded images; defaults to `./uploads` |
| `EXPIRY_REMINDER_ENABLED` | `true` | Enables the scheduled pantry reminder scan (coordinated across instances via MongoDB lease) |
| `EXPIRY_REMINDER_INTERVAL_MINUTES` | `60` | Reminder scan interval in minutes (minimum 5 minutes) |
| `GEOLOCATION_TIMEOUT_MS` | `4000` | Outbound timeout (`100`–`5000` ms enforced; `1500` ms default if unset) for `ipwho.is` login location lookup |

   Generate a random 32-byte hex `JWT_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

4. *(Optional, requires MongoDB)* Seed the 112 catalog records and the demo household (`demo@safeshelf.com` / `password`):
   ```bash
   npm run import:products
   npm run seed:demo
   ```

---

## 7. Running, Building, and Deployment

### Development & Build Commands (`package.json`)
- **Full Development (single command):**
  ```bash
  npm run dev:full
  ```
  Uses `concurrently` to run Express (`npm run start` on `:3000`) and Vite (`npm run dev` on `:5173`) together.
- **Development (two terminals with backend auto-reload):**
  1. Start the Express API server with `nodemon`:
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
  Compiles `src/` and CSS into `dist/` and copies the required classic `js/` runtime scripts into `dist/js/`.
- **Production Server (`http://localhost:3000`):**
  ```bash
  npm start
  ```
  Express serves `dist/` when `dist/index.html` is present. If the build is missing, API routes remain available and frontend routes return a `503` JSON error.
- **Vite Preview (`http://localhost:4173`):**
  ```bash
  npm run preview
  ```
  Previews `dist/` with the same proxy rules to Express `:3000` (requires the backend running on `:3000`).

### Deploying on Render
[render.yaml](render.yaml) defines a Node web service (`NODE_VERSION: "24.18.0"`, `NODE_ENV: production`, `TRUST_PROXY: "true"`) using `npm ci && npm run build`, `npm start`, and `/api/health`. `autoDeploy` is disabled so connecting the repository does not automatically deploy each push.

Configure the prompted `MONGODB_URI`, `JWT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_URL` environment variables in Render. Use a unique random `JWT_SECRET` of at least 32 characters and a verified sender domain for `EMAIL_FROM`.

- **Persistent Uploads:** Uploaded images keep `/uploads/<filename>` URLs and respect an optional absolute `UPLOAD_DIR`. Attach a Render persistent disk and set `UPLOAD_DIR` to its mount path (e.g., `/var/data/uploads`) for durable image storage; otherwise uploads stay on the ephemeral instance filesystem.
- **Scheduled Reminders:** Expiry reminders use a MongoDB-backed lease (`safeshelf_scheduler_locks`) so only one instance runs each scan. Because Render's free web service sleeps when idle, an always-on instance is required for reliable scheduled expiry emails.

---

## 8. Testing and QA

SafeShelf separates Node-based checks/API suites from Playwright browser E2E automation.

### Node Verification Suites
- **`npm test`** executes seven sequential steps:
  1. **`npm run check`** — `node --check` syntax validation across `server.js`, `server/**`, `js/**`, and `scripts/**` (JSX files under `src/` are compiled by `npm run build`).
  2. **`npm run test:catalog`** ([scripts/test-catalog-deduplication.js](scripts/test-catalog-deduplication.js)) — Verifies catalogue identity matching, size/brand distinction, database overlay, and browser offline/API merge behavior.
  3. **`npm run test:concurrency`** ([scripts/test-batch2-concurrency.js](scripts/test-batch2-concurrency.js)) — In-memory Express + `MockUserData` OCC version checks (`409 Conflict`, `400`, `E11000` race) and `StorageModule`/`AuthModule` logout checks in Node `vm`.
  4. **`npm run test:resilience`** ([scripts/test-db-resilience.js](scripts/test-db-resilience.js)) — Simulates MongoDB offline fallback (`503` on auth/user-data, `200` on local catalog/categories) and reconnection.
  5. **`npm run test:non-db`** ([scripts/test-non-db-features.js](scripts/test-non-db-features.js)) — Tests Helmet headers, offline catalog/cache, Multer CSV parsing/errors/`413` row cap, magic-byte image validation, backup schema checks, and scheduler lease logic without requiring MongoDB.
  6. **`npm run test:persistence`** ([scripts/test-product-persistence.js](scripts/test-product-persistence.js)) — Runs live `Product` CRUD, `GET /api/products/:id` access control (public dataset vs authenticated owner vs cross-user isolation), and dataset preservation against MongoDB.
  7. **`npm run test:email`** ([scripts/test-email-system.js](scripts/test-email-system.js)) — Validates all email features against MongoDB using a mocked email transport (`setEmailTransport`) and mocked geolocation (`setGeolocationFetcher`): welcome emails, password reset OTP/token security & lockout, deduplicated login alerts, shopping list email delivery & XSS escaping, and pantry expiry/low-stock scheduler alerts.
- **`npm run test:api`** ([scripts/qa-api-security-tests.js](scripts/qa-api-security-tests.js)) — Runs live API/security checks against a running Express server on `:3000` + MongoDB (health, Helmet, auth validation/409/401, profile updates, OCC 409, `user-data` & `products/:id` multi-tenant isolation, Multer image/CSV rejection & uploads, forged/non-ObjectId JWT rejection).

### Playwright Browser QA & Demo Scripts
*(Expect a running Express + MongoDB instance on `:3000` with the seeded demo user via `npm run seed:demo`; supports `HEADLESS=true`, `CHROME_PATH`, and `ARTIFACT_SCREENSHOTS_DIR` env vars)*
- **Browser QA Suite:**
  ```bash
  HEADLESS=true npm run test:browser
  ```
  Executes [scripts/qa-browser-tests.js](scripts/qa-browser-tests.js) end-to-end across auth, dashboard, all views, inventory CRUD, Multer photo upload, catalog picker, shopping list, CSV import, settings update, reload persistence, mobile `390px` viewport, delete confirmation, and logout. Generates screenshots in `screenshots/` and results in `scripts/qa-browser-results.json` (both gitignored).
- **Interactive Chrome Demo:**
  ```bash
  npm run demo:live
  ```
  Runs [scripts/live-demo.js](scripts/live-demo.js) in visible Chrome for walkthrough demonstrations.

---

## 9. Security and Data Handling

- **Password Hashing & Auth:** Passwords are hashed with `bcryptjs` (`12` rounds in [server/routes/auth.js](server/routes/auth.js)). Protected routes verify `HS256` JWTs (`jsonwebtoken`) and ensure `decoded.sub` is a valid MongoDB `ObjectId` ([server/middleware/auth.js](server/middleware/auth.js)).
- **Password Reset Hardening:** 6-digit OTPs and 64-hex reset tokens are stored only as SHA-256 hashes in `PasswordReset` with a 15-minute MongoDB TTL index, single-use invalidation (`usedAt`), constant-time hash comparison (`crypto.timingSafeEqual`), and a 5-attempt OTP lockout. `POST /api/auth/forgot-password` returns a generic response regardless of whether the email exists.
- **Email & Geolocation Safety:** `RESEND_API_KEY` remains strictly server-side. Email headers and recipients reject control characters/CRLF injection, email HTML templates escape user-supplied strings, and `POST /api/email/shopping-list` loads shopping list items exclusively from the authenticated user's `UserData` document (rate-limited per user). Login notifications resolve approximate location via `ipwho.is` only for public IPs (skipping loopback/RFC1918/link-local addresses) and never expose raw IPs in logs or emails.
- **Route Access Control:** `GET /api/products/:id` allows public lookups only for `source !== 'user'` catalog/dataset items; user-created records require JWT authentication and strict `userId: req.user.sub` ownership ([server/routes/products.js](server/routes/products.js)), matching `PUT` and `DELETE` scoping.
- **Rate Limiting & Headers:** Express applies `express-rate-limit` (`300` req / 15 min on `/api`; `30` req / 15 min on `/api/auth`; `10` req / 15 min on `/api/auth/forgot-password`; `15` req / 15 min on `/api/auth/reset-password` and `/api/email/shopping-list`), disables `x-powered-by`, enforces `1mb` strict JSON parsing, and sets `helmet` security headers (`crossOriginResourcePolicy: 'same-site'`, CSP directives).
- **Upload & CSV Bounds:** Image uploads (`POST /api/uploads/image`) require JWT auth, buffer in memory up to `5 MB`, inspect raw magic bytes (`PNG`, `JPEG`, `WebP`), and write randomized UUID filenames (`0o640`) with `nosniff` static serving. CSV imports (`POST /api/shopping-import/preview`) buffer up to `1 MB`, enforce `.csv` extensions/MIME types, strip BOM, cap at `500` data rows (`413`), and reject control characters.
- **Client XSS & Storage:** Dynamic HTML templates and image URLs in classic scripts are filtered via `escapeHTML()` and `safeImageURL()` ([js/config.js](js/config.js)). Offline-first data persists in `localStorage` and syncs to `/api/user-data` via integer OCC versioning (`version`).

**Security & Data Caveats:**
- JWT tokens are stored client-side in `localStorage` (`safeshelf_auth_token`) rather than `HttpOnly` cookies so offline/SPA flows can attach Bearer headers directly; this relies on XSS protections (`escapeHTML`, CSP, React auto-escaping) to protect stored tokens.
- Helmet CSP includes `'unsafe-inline'` in `scriptSrc`, `scriptSrcAttr`, and `styleSrc` ([server.js](server.js)).
- In-memory rate limiting resets across server restarts and assumes single-instance deployment unless backed by a shared store.

---

## 10. Project Structure

```text
SAFESHELF/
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
├── scripts/                       # Seeders, API/concurrency/resilience/persistence/email tests & Playwright QA
├── server/
│   ├── middleware/                # JWT authentication middleware (auth.js)
│   ├── models/                    # Mongoose schemas: User, Product, UserData, PasswordReset, EmailAlertState
│   ├── routes/                    # Express routers: auth, products, userData, uploads, shoppingImport, email
│   └── services/                  # emailService, emailTemplates, geolocationService, pantryAlertService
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

## 11. Known Limitations

- **Hybrid Frontend & Legacy Files:** Core persistence, backup, shopping-list email calls, and inventory REST calls (`StorageModule`) remain in global `js/*.js` scripts alongside the modern Vite/JSX layer in `src/`.
- **Scoped Axios Migration:** Axios ([src/services/api.js](src/services/api.js)) handles React JSON auth/profile/preferences/catalog requests, whereas `StorageModule` ([js/auth.js](js/auth.js)), [js/dataset-catalog.js](js/dataset-catalog.js), `EmailModule` ([js/features.js](js/features.js)), and multipart `FormData` uploads (`Modals.jsx`, `ViewsSecondary.jsx`) continue using `fetch()`.
- **Selective Tailwind CSS Pilot:** Tailwind CSS v4 ([src/styles/tailwind.css](src/styles/tailwind.css)) is intentionally scoped with the `tw:` prefix and Preflight disabled, and is currently applied only to three pilot components (`SubpageHeader`, `CatalogPreviewModal`, and `ConfirmDialog`) while the rest of the UI uses [css/styles.css](css/styles.css).
- **Optional Email Configuration & Upload Cleanup:** Transactional emails and password-reset deliveries require a valid `RESEND_API_KEY` (and verified `EMAIL_FROM` domain in production); otherwise email endpoints report unconfigured (`503`) or skip background dispatch. Deleted inventory items do not automatically remove uploaded image files from `uploads/`.
