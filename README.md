# SafeShelf — Household Pantry & Freshness Ledger

**SafeShelf** is a full-stack household inventory, expiration tracking, appliance warranty, and shopping management web application. It combines an **offline-first browser experience** (`localStorage` + bundled 112-product catalog) with an **Express.js + MongoDB** backend supporting multi-tenant JWT authentication, Optimistic Concurrency Control (OCC), validated image uploads, and RFC 4180 CSV shopping list imports.

---

## Table of Contents

1. [Features](#1-features)
2. [Technology Stack](#2-technology-stack)
3. [System Architecture & Data Flow](#3-system-architecture--data-flow)
4. [Project Structure](#4-project-structure)
5. [Dataset Overview](#5-dataset-overview)
6. [Getting Started](#6-getting-started)
7. [Running the Application](#7-running-the-application)
8. [Testing & Verification](#8-testing--verification)
9. [Security & Viva Quick Reference](#9-security--viva-quick-reference)
10. [Known Scope & Notes](#10-known-scope--notes)

---

## 1. Features

### Dashboard & Freshness Overview
- Dynamic KPI summary cards for **Total Provisions**, **Expiring Soon**, **Low Stock**, and **Expired** items.
- **Urgent Alerts**, **Freshness Health** progress bar, **Category Distribution**, and **Recent Provisions** table with quick actions.
- Live cloud sync badge (`☁️ Synced`, `☁️ Syncing…`, `☁️ Offline`, `⚠️ Conflict`, `⚠️ Sync error`).

### Pantry Inventory Management
- Full **Create, Read, Update, Delete (CRUD)** workflow via a slide-over drawer and inline action controls.
- Switch between **Table View** and **Retail Card Grid View** with department filtering and real-time search.
- Detailed **Product Specification Modal** showing quantity, expiry countdown, warranty metadata, and notes.
- Form validation (required name up to 100 chars, valid category, numeric/unit quantity checks, ISO date validation) and category-based expiration date suggestions.

### Product Catalog & External Enrichment
- Bundled **112-product household catalog** across **10 pantry departments** with local images and estimated shelf-life durations.
- Instant client-side search & category filtering with offline fallback when MongoDB is unreachable.
- Optional DummyJSON external catalog enrichment with an in-memory **30-minute TTL cache** and duplicate suppression.

### Expiry Tracker & Appliance Warranty Ledger
- **Expiry Tracker:** Groups inventory into **Urgent** (`≤ 3` days / expired), **Upcoming** (`4–7` days), and **Safe** (`> 7` days) buckets.
- **Warranty Ledger:** Tracks household appliances and electronics with countdowns and active/expiring/expired status badges.

### Shopping List & Automation
- Quick-add grocery items, adjust quantities, toggle purchased status (with strikethrough styling), and **Clear Completed** items.
- **Auto Low-Stock Sync:** Items at low stock (`≤ 1` unit or out of stock) automatically populate the shopping list unless suppressed until replenished.
- **CSV Bulk Import (`/api/shopping-import/preview`):** Upload `.csv` grocery lists with interactive preview before adding items.
- Print-ready shopping layout (`@media print`).

### Analytics, Notifications & Settings
- **Analytics:** Freshness health score gauge, department allocation breakdown, and browser session telemetry.
- **Notification Center:** Urgent alerts popover and dedicated view with user-scoped alert dismissals.
- **Settings & Backup:** Update household profile details, toggle low-stock EmailJS alerts, and perform schema-validated **JSON Export / Restore** backups.

---

## 2. Technology Stack

| Layer | Technologies Used | Role in SafeShelf |
| :--- | :--- | :--- |
| **Frontend UI** | React 18 (UMD bundles in `js/vendor/`), ES6+ JavaScript, HTML5, CSS3 Custom Properties | Renders the responsive Single-Page Application (SPA), modals, drawers, and design system without requiring a bundler build step. |
| **Client Domain Logic** | Vanilla ES6+ modules (`js/config.js`, `auth.js`, `inventory.js`, `features.js`, `dashboard.js`, `dataset-catalog.js`) | Handles XSS sanitization, `localStorage` persistence, OCC cloud sync, catalog merging, low-stock rules, and analytics math. |
| **Backend Server** | Node.js (v18.17+ / v20+), Express 4.21 | Serves static frontend files, REST API endpoints, security middleware, and graceful offline handling. |
| **Database** | MongoDB, Mongoose 8.9 | Stores `User`, `Product`, and versioned `UserData` documents with multi-tenant `userId` isolation. |
| **Security & Uploads** | `helmet`, `express-rate-limit`, `jsonwebtoken` (HS256), `bcryptjs`, `multer` | Enforces CSP headers, rate limiting, JWT auth, salted password hashing, magic-byte image checks, and streaming CSV parsing. |
| **Testing** | Node.js native test scripts, Playwright (Google Chrome) | Validates API security, OCC concurrency, DB offline resilience, CRUD persistence, and end-to-end browser flows. |

---

## 3. System Architecture & Data Flow

SafeShelf follows a **Client-Server Architecture with Offline-First Local Persistence**:

```mermaid
flowchart TB
    Browser["Browser SPA (index.html + React 18 + Client Modules)<br/>Local Cache: localStorage & sessionStorage"]
    Server["Express.js REST API (server.js)<br/>Helmet CSP | Rate Limiter | JWT Auth | Multer"]
    DB[("MongoDB via Mongoose<br/>Users | Products | UserData")]
    Fallback[("Local Dataset Fallback<br/>data/products.json + dataset_assets/")]

    Browser <-->|"HTTP REST + Bearer JWT + JSON / FormData"| Server
    Server <-->|"Mongoose ODM (when online)"| DB
    Server -.->|"Automatic fallback when offline"| Fallback
```

### Key Architectural Flows
1. **Authentication (`POST /api/auth/register`, `POST /api/auth/login`):**
   - Passwords are hashed using `bcryptjs` (`12` salt rounds).
   - Valid login issues a signed JWT (`safeshelf_auth_token` stored client-side) checked by `server/middleware/auth.js`.
2. **Multi-Tenant Isolation:**
   - Every user provision and `UserData` document is scoped by `userId: req.user.sub`, preventing cross-account reads or writes.
3. **Optimistic Concurrency Control (OCC):**
   - Each user's cloud state (`UserData`) carries an integer `version`.
   - Updates verify the client's base `version` against MongoDB; mismatches return **HTTP 409 Conflict** with the latest server payload instead of silently overwriting concurrent edits.
4. **Offline Resilience:**
   - If MongoDB is stopped or unreachable, `server.js` sets `app.locals.mongoReady = false`.
   - Catalog routes continue serving all 112 items from `data/products.json`, while auth/cloud-sync endpoints return `503 Service Unavailable` and the UI remains usable via `localStorage`.

---

## 4. Project Structure

```text
SafeShelf-main/
├── css/
│   └── styles.css                    # Design tokens, responsive layouts, print styles
├── data/
│   ├── products.json                 # Master 112-product local catalog dataset
│   ├── category-summary.json         # Summary of all 10 categories & counts
│   └── products-by-category/         # Per-department JSON dataset slices
├── dataset_assets/                   # 112 high-resolution product images
├── js/
│   ├── config.js                     # XSS escaping (escapeHTML), URL sanitizers, EmailJS config
│   ├── auth.js                       # AuthModule, StorageModule (localStorage + OCC sync), SessionModule
│   ├── inventory.js                  # CatalogStore, InventoryModule, resolveProductImage()
│   ├── features.js                   # ShoppingListModule, low-stock sync, EmailModule
│   ├── dashboard.js                  # Dashboard metrics, expiry/warranty calculators, backup/restore
│   ├── dataset-catalog.js            # Bundled catalog helper & external merge logic
│   ├── react/
│   │   ├── app.js                    # Root React app shell, navigation & auth view
│   │   ├── ui-helpers.js             # Shared UI primitives & badges
│   │   ├── views-core.js             # Dashboard, Inventory, Expiry & Catalog views
│   │   ├── views-secondary.js        # Shopping, Warranties, Analytics, Notifications & Settings views
│   │   └── modals.js                 # Add/Edit drawer, Details modal, Confirm dialog & Backup modal
│   └── vendor/
│       ├── react.js                  # React 18 production UMD runtime
│       └── react-dom.js              # ReactDOM 18 production UMD runtime
├── scripts/
│   ├── import-products.js            # Seeds the 112-product dataset into MongoDB
│   ├── seed-demo.js                  # Seeds demo account (demo@safeshelf.com) into MongoDB
│   ├── live-demo.js                  # Playwright automated interactive demo walkthrough
│   ├── test-non-db-features.js       # Security headers, CSV, magic-byte uploads, backup & validators
│   ├── test-batch2-concurrency.js    # OCC conflict handling & logout cleanup tests
│   ├── test-db-resilience.js         # MongoDB disconnect/recovery resilience suite
│   ├── test-product-persistence.js   # Live MongoDB Product CRUD & isolation tests
│   ├── test-shopping-list-images.js  # Shopping list image & initials fallback verification
│   ├── qa-api-security-tests.js      # Live backend API & security integration tests
│   └── qa-browser-tests.js           # Playwright end-to-end browser QA suite
├── server/
│   ├── middleware/
│   │   └── auth.js                   # JWT verification & ObjectId validation
│   ├── models/
│   │   ├── Product.js                # Catalog & user inventory Mongoose schema
│   │   ├── User.js                   # User account & password hash schema
│   │   └── UserData.js               # Versioned per-user settings, shopping list & state schema
│   └── routes/
│       ├── auth.js                   # Register, login & profile update endpoints
│       ├── products.js               # Catalog search, categories & user product CRUD
│       ├── shoppingImport.js         # RFC 4180 streaming CSV preview endpoint
│       ├── uploads.js                # Multer image upload with binary magic-byte validation
│       └── userData.js               # OCC-protected user cloud state synchronization
├── uploads/
│   └── .gitkeep                      # Runtime directory for user-uploaded product photos
├── .env.example                      # Environment variable template
├── .gitignore                        # Excludes .env, node_modules, logs, runtime uploads & QA artifacts
├── index.html                        # Application entry HTML mounting the React 18 SPA
├── package.json                      # Dependencies and npm scripts
├── package-lock.json                 # Locked dependency tree
├── README.md                         # Project documentation
└── server.js                         # Express server entry point & MongoDB lifecycle
```

---

## 5. Dataset Overview

- The master catalog in `data/products.json` contains **112 curated products** across **10 pantry departments**, accompanied by per-category slices in `data/products-by-category/` and category counts in `data/category-summary.json`.
- All bundled product images reside in `dataset_assets/` using relative paths from the project root.
- Prices in the dataset are illustrative estimates rather than live retail pricing.
- One source item (`Himalyan Facewash`, originally unlabeled) is categorized under `Personal Care` by name inference.
- In MongoDB, products are stored in a single `products` collection indexed by `category` and normalized name rather than separate collections per department.

---

## 6. Getting Started

### Prerequisites
- **Node.js:** v18.17+ or v20+ LTS
- **npm:** v9+
- **MongoDB (Optional for offline mode, required for cloud accounts):** Local `mongod` on port `27017` or a MongoDB Atlas connection string
- **Google Chrome (Optional, for Playwright suites):** Required if running `npm run test:browser` or `npm run demo:live`

### Installation & Environment Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env` from `.env.example`:
   ```bash
   cp .env.example .env
   ```

3. Configure `.env` using placeholder/generated values (never commit real secrets):
   ```env
   PORT=3000
   NODE_ENV=development
   MONGODB_URI=mongodb://127.0.0.1:27017/safeshelf
   JWT_SECRET=<generate-a-random-32+-character-secret>
   JWT_EXPIRES_IN=7d
   TRUST_PROXY=false
   EXTERNAL_PRODUCTS_ENABLED=true
   EXTERNAL_PRODUCTS_URL=https://dummyjson.com/products?limit=100
   ```

   To generate a 256-bit random `JWT_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

---

## 7. Running the Application

### Option A: Local-First / Offline Mode (No MongoDB Needed)
```bash
npm start
```
Open `http://localhost:3000`. If MongoDB is offline, SafeShelf serves the bundled 112-product catalog from `data/products.json` and stores pantry updates in browser `localStorage` (`☁️ Offline` status badge).

### Option B: Connected MongoDB Mode
1. Ensure MongoDB is running at `MONGODB_URI`.
2. Seed the 112-product catalog (idempotent):
   ```bash
   npm run import:products
   ```
3. Optional: Seed the demo account (`demo@safeshelf.com` / `password`):
   ```bash
   npm run seed:demo
   ```
4. Start the server (or use `npm run dev` with `nodemon` during development):
   ```bash
   npm start
   ```

---

## 8. Testing & Verification

### Standard Verification Suite
```bash
npm test
```
Runs five sequential checks:
1. `npm run check` — Syntax verification (`node --check`) across all server, client, and test scripts.
2. `npm run test:concurrency` — OCC conflict detection (`409`), E11000 race-condition handling, and logout state cleanup.
3. `npm run test:resilience` — Database offline fallback behavior, HTTP `503` handling on auth/sync, and reconnection recovery.
4. `npm run test:non-db` — Helmet headers, DummyJSON cache, Multer CSV limits/validation (`413` over 500 rows), magic-byte image checks, JSON backup schema validation, and form validators.
5. `npm run test:persistence` — Live MongoDB `Product` CRUD, multi-tenant isolation, and 112-product baseline dataset preservation.

### Live Integration & Browser Suites (Require Running Server + MongoDB)
- **API & Security Integration Suite:**
  ```bash
  npm run test:api
  ```
- **Playwright End-to-End Browser Suite** (expects seeded demo user via `npm run seed:demo`):
  ```bash
  HEADLESS=true npm run test:browser
  ```
- **Interactive Browser Demo:**
  ```bash
  npm run demo:live
  ```

---

## 9. Security & Viva Quick Reference

- **XSS Prevention:** All dynamic non-React templates and untrusted strings pass through `escapeHTML()` (`js/config.js`), backed by Helmet Content Security Policy headers in `server.js`.
- **Password Storage:** Passwords are never stored in plaintext; `User.js` uses `bcryptjs` with `12` salt rounds.
- **Image Upload Spoofing Defense:** `server/routes/uploads.js` inspects raw file **magic bytes** (`FF D8 FF` for JPEG, `89 50 4E 47` for PNG, `RIFF`...`WEBP` for WebP) and enforces a 5 MB limit instead of trusting file extensions.
- **CSV Injection & Memory Bounds:** `server/routes/shoppingImport.js` parses buffered CSVs up to 500 rows (`413` above limit), strips UTF-8 BOM, rejects control characters, and prevents unclosed-quote malformed payloads.
- **Concurrent Multi-Device Edits:** `server/routes/userData.js` prevents lost updates via integer `version` checking (Optimistic Concurrency Control).

---

## 10. Known Scope & Notes

- **Uploaded Image Lifecycle:** User-uploaded images are stored with UUID filenames inside `uploads/`. Automated garbage collection of orphaned upload files upon item deletion is left as a future enhancement.
- **External Grocery Delivery:** Direct checkout integrations with external quick-commerce providers are outside the V1 scope.
- **Email Alerts:** Low-stock email alerts use client-side EmailJS identifiers configured in `js/config.js` and require internet access when enabled.
