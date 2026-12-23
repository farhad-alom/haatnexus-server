# HaatNexus — API Server

Backend REST API for **HaatNexus**, a community buy & sell marketplace for pre-owned goods.

## Purpose

Handles authentication verification (BetterAuth JWKS/JWT), role-based authorization (`user`, `seller`, `admin`), listings, categories, seller applications, orders, dual payment gateways (Stripe in USD via `BDT_TO_USD_RATE` and SSLCommerz in BDT), PDF receipts, reviews, wishlists, notifications, analytics aggregations, ImgBB image uploads, Gmail email notifications, and the **HaatNexus Assistant** (Google Gemini).

## Live URL

- **API:** [https://haatnexus-api.vercel.app](https://haatnexus-api.vercel.app/)
- **Web App:** [https://haatnexus-web.vercel.app](https://haatnexus-web.vercel.app/)

## Key Features

- BetterAuth JWT verification via remote JWKS with fresh MongoDB user/ban checks (`401`/`403`)
- Strict role guards (`anyLoggedIn`, `onlyUser`, `onlySeller` approved-only, `onlyAdmin`)
- Categories CRUD with delete protection when listings exist
- Seller application workflow (apply, approve, reject, suspend)
- Listings CRUD with soft delete, moderation (`pending` → `active`/`rejected`), public search/filter/sort/pagination, and automatic per-category featured picks with admin pin/unpin
- Orders lifecycle (`pending` → `confirmed` → `shipped` → `delivered` / `cancelled` / `refunded`) with status history
- Dual payment gateways: **Stripe (USD)** with BDT→USD conversion (`BDT_TO_USD_RATE`) and **SSLCommerz (BDT)** with v4 session creation, server-side validation & IPN (`POST /api/payments/sslcommerz/*`), verified fail/cancel checks, safe gateway switching, idempotent fulfillment, and duplicate protection
- Admin risk review (`PATCH /api/payments/:orderId/resolve-risk` for `risk_level=1` SSLCommerz holds with re-validation and atomic double-click locks) and gateway-aware refunds (including SSLCommerz `"processing"` status checks)
- A4 PDF payment receipts (`GET /api/payments/:orderId/receipt`) showing the actual gateway and currency (Stripe USD or SSLCommerz BDT)
- Reviews (1 per delivered order, seller average rating aggregation, latest testimonials)
- Wishlist and in-app notifications + optional Gmail SMTP notifications
- Analytics aggregation pipelines for user, seller, and admin dashboards
- Public AI shopping assistant (`POST /api/assistant/chat`) grounded in active listings
- Public base64 image upload proxy to ImgBB with size checks and rate limiting

## Test Credentials

> **Note:** enter the email and password exactly as shown in the table.

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@haatnexus.com` | `Admin@haatnexus.com` |
| Seller (approved) | `Seller@haatnexus.com` | `Seller@haatnexus.com` |
| Buyer | `Buyer@haatnexus.com` | `Buyer@haatnexus.com` |

## npm Packages Used

**Dependencies:**
- `@google/genai` — Google Gemini SDK for HaatNexus Assistant
- `cors` — Cross-origin resource sharing restricted to `CLIENT_URL`
- `dotenv` — Environment variable loading
- `express` — HTTP server and routing
- `jose` — Remote JWKS JWT verification
- `jsonwebtoken` — JWT utilities
- `mongodb` — Official MongoDB Node.js driver
- `nodemailer` — Gmail SMTP email notifications
- `pdfkit` — A4 PDF receipt generation
- `stripe` — Stripe Checkout Sessions & refunds

**DevDependencies:**
- `@types/cors`, `@types/express`, `@types/node`, `@types/pdfkit`
- `tsx` — TypeScript runner and watch mode
- `typescript` — TypeScript compiler

## Environment Variables

Copy `.env.example` to `.env` and fill in values (never commit `.env`):

- `PORT`
- `MONGODB_URI`
- `CLIENT_URL`
- `SERVER_URL`
- `BETTER_AUTH_URL`
- `IMGBB_API_KEY`
- `STRIPE_SECRET_KEY`
- `STRIPE_CURRENCY`
- `BDT_TO_USD_RATE`
- `SSLCOMMERZ_STORE_ID`
- `SSLCOMMERZ_STORE_PASSWORD`
- `SSLCOMMERZ_IS_LIVE`
- `GEMINI_API_KEY`
- `GMAIL_USER`
- `GMAIL_APP_PASSWORD`
- `NODE_ENV` (optional, set automatically in production)

## How to Run Locally

```bash
npm install
cp .env.example .env
# Fill in all required values in .env

npm run dev
```

Health check: `GET http://localhost:5000/api/health`

### Useful Scripts

- `npm run typecheck` — Run TypeScript type check
- `npm run build` — Compile production build to `dist/`
- `npm start` — Run compiled server (`node dist/server.js`)
- `npm run seed:categories` — Seed default marketplace categories (safe to rerun)
- `npm run make-admin -- <email>` — Promote an existing registered user to `admin`
- `npm run clear:featured` — Clear manual featured pins
