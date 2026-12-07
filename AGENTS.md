# AGENTS.md

## Project

B2B ordering portal for remote bakery/pastry shops ordering from the central warehouse. Two independent packages, no workspace tooling: `client/` (React 18 + Vite + TS) and `server/` (Node/Express, CommonJS).

All data is in-memory mock. The UI reads `client/src/lib/data.ts`; the API has its own copies in `server/routes/data.js` plus in-process feature stores (webhooks, deliveries, API keys, audit, stock). There is a `POST /orders` endpoint that creates orders, reserves stock and writes audit, but the client OrderPage submits orders locally only (no API call). Server `ORDERS` is separate demo data used by `GET /orders`, `GET /orders/:id`, `POST /orders`, `PATCH /orders/:id/status` and `PATCH /api/orders/:id/tracking`; the client never calls these routes. MS SQL is a stub in `server/services/mssql.js` (`query()` returns `null` unless `MSSQL_SERVER` is set).

## Commands

- Client dev: `cd client && npm install && npm run dev` (port 5173, proxies `/api` → `:5000` via `vite.config.ts`)
- API dev: `cd server && cp .env.example .env && npm install && npm run dev` (nodemon, port 5000). `server/.env` is loaded from the CWD, so run it from `server/`.
- Client typecheck: `cd client && npm run typecheck` (`tsc --noEmit`)
- Client build: `cd client && npm run build` (runs `tsc --noEmit && vite build`)
- Forecast math tests: `cd client && npm run test:forecast` (Node `--experimental-strip-types`, 8 assertions in `client/scripts/check-forecast.mjs`, no test framework)
- API start (prod): `cd server && npm start` (`node server.js`)
- API tests: `cd server && npm test` (Jest, `--runInBand`, 61 tests in 6 suites — `api`, `login`, `webhook`, `authz`, `orders`, `manager` — in-memory; `server.js` only listens when run directly, so `supertest` can import it without starting the server)
- Single test: `cd server && npx jest tests/api.test.js -t "health"`
- E2E: `cd client && npx playwright test` (specs in `client/e2e/`, baseURL `:5173`; requires **both** dev servers running on :5173 and :5000; first run needs `npx playwright install chromium`)

Lint: `cd client && npm run lint`, `cd server && npm run lint`. CI: `.github/workflows/ci.yml` (typecheck, build, server tests, E2E smoke).

## Architecture

- `client/src/pages` — LoginPage, ShopDashboard, OrderPage (asortyment + torty konfigurator + szablon z archiwum), ArchivePage, ManagerDashboard, AdminDashboard (lazy-loaded via `React.lazy`)
- `client/src/components/Shell.tsx` — app shell (sidebar, top bar, notifications, theme toggle)
- `client/src/lib/auth.tsx` — auth context (USERS, roles, permissions); `login()` returns `"ok" | "invalid" | "unavailable"` and falls back to mock USERS **only** when the API is unreachable (a login rejected by the API never succeeds from mock data); `logout()` calls `POST /api/auth/logout` and clears `auth_token` + `auth_user` from localStorage
- `client/src/lib/data.ts` — mock data + shared types (Order, OrderLine, Cake, Stock, AuditEntry, …)
- `client/src/lib/api.ts` — `apiFetch` helper (adds `auth_token` Bearer header + `credentials: include`)
- `client/src/lib/i18n.tsx` — `useT()` / `LanguageProvider` (PL/EN); wrap app in `LanguageProvider`
- `client/src/lib/reports.ts` — raporty managera: klasy ABC (A≤80%, B≤95%, C), dane do wykresu Pareto, koszt–przychód (koszt = 60% przychodu, marża 40%), tygodniowy przychód z `SALES_HISTORY`
- `client/src/lib/templates.ts` — szablony zamówień zapisane w `localStorage` (`order_templates`), z seedami demo dla sklepów s1–s3; współdzielone w ramach sklepu, edycja w `OrderPage`
- `client/src/lib/forecastMath.ts` — czysta matematyka prognozy (bez zależności): EMA z wagą per kategoria, nachylenie regresji z tłumieniem φ i clampem ±15–30%, mnożnik sezonowy, bufor `z·σ` z błędów jednokrokowych, przedział ufności, rolling-origin `backtest()` z baseline'ami (poprzedni tydzień, średnia 4 tygodni), `recommendQty()` z capem stanu magazynu. Testy: `client/scripts/check-forecast.mjs`
- `client/src/lib/forecast.ts` — warstwa danych prognozy: agregacja `SALES_HISTORY` per sklep/produkt, parametry per kategoria, zimny start skalowany udziałem sklepu, `forecastRows()` (z `lower`/`upper`/`buffer`/`coldStart`), `forecastTotalByWeek()` (4 tygodnie z przedziałem), `forecastQuality()` (MAPE/WAPE modelu vs baseline'y). Używana w `ShopDashboard` (tabela z przedziałem 95%), `ManagerDashboard` (karta jakości + wykres) i `OrderPage` („Użyj prognozy” z capem `STOCK`)
- `server/server.js` — helmet, CORS (`CLIENT_ORIGIN`), rate-limit 20/15min on `/api/auth/login`, cookie-parser, 1MB body limit, `Cache-Control: no-store`, 404/500 handlers; exports `app`, listens only when run directly (so supertest can import it)
- `server/routes/data.js` — shops/products/min-qty/dashboard/audit/stock/webhooks/api-keys/backup/price-history/tracking; zod validation on `:shopId` params; `min-qty`/`dashboard`/`shop-settings` limited to `req.user.shops`, `stock/adjust` needs `admin`/`approve`/`manage_stock`, `POST /suppliers` needs `manage_suppliers`, `PATCH /shop-settings` needs `manage_settings` (see Security)
- `server/middleware/auth.js` — `auth` verifies Bearer token or `kortex_session` cookie; `sign()` hardcodes 8h expiry

## Roles & permissions

Roles: `user` / `manager` / `admin`. Granular permissions: `view`, `order`, `approve`, `admin`, `manage_stock`, `manage_suppliers`, `manage_settings`. Order submission gated on `order` permission. Manager sees assigned shops; admin sees all. Stock adjustment (`POST /api/stock/adjust`) requires `admin`, `approve` or `manage_stock`. `maria.manager` and `admin` also have `manage_suppliers` and `manage_settings` — they can add suppliers (`POST /api/suppliers`) and edit settings of assigned shops (`PATCH /api/shop-settings/:shopId`), while `anna.sklep1` and `jan.sklep1` get `403`. Demo logins: `anna.sklep1/demo`, `piotr.sklep2/demo`, `maria.manager/demo` (2FA), `admin/demo` (2FA), `jan.sklep1/demo` (view-only).

## Design

Design direction "Framed sheet" (light): tokens in `client/src/styles.css` (plain CSS with CSS variables, no Tailwind/CSS modules). `--ground`, `--surface`, `--accent` #1b6c80, IBM Plex Sans/Mono loaded from Google Fonts in `index.html`. 8px sheet inset, 16px sheet radius, 24px gaps, no shadows or gradients at rest. Dark mode overrides tokens under `html.dark`, toggled in `Shell` and persisted in `localStorage`.

- Do not introduce gradients, shadows, icon-in-tinted-square cards, or a second typeface.
- Cake/tort images are hotlinked AVIF/JPG URLs from bagietka.pl inside `data.ts` — there are no local copies, so they break offline and under a strict CSP.
- Copy the existing patterns: `.card`, `.btn`, `.input`, `.pill`, `.tabs/.tab/.tab-active`, `.grid-2/3/4`.

## PWA / service worker

`client/public/sw.js` is registered in `main.tsx` in **every** mode, and it serves non-API assets cache-first with a `piekarnia-v1` cache. A rebuild can appear unchanged in the browser until you unregister the worker or hard-reload; do that before trusting any visual check.

## Security (already wired)

- `server/server.js`: helmet, strict CORS (`CLIENT_ORIGIN`), rate-limit on `/api/auth/login`, body limit 1MB, `Cache-Control: no-store`, 404/500 handlers.
- `routes/auth.js`: zod validation on login body; optional httpOnly cookie (`AUTH_COOKIE_MODE` = `off` / `dual` / `only`).
- `routes/data.js`: zod validation on `:shopId`, supplier body and shop-settings body; `POST /suppliers` requires `manage_suppliers`, `PATCH /shop-settings/:shopId` requires `manage_settings` plus shop scope; covered by `server/tests/manager.test.js`. Webhook SSRF guard (`WEBHOOK_BLOCK_PRIVATE`, `1` = block private ranges) and HMAC signing.
- Secrets only in `server/.env` (never commit). Root `.env.example` + `server/.env.example`.
- `.gitignore` excludes `.env`, `dist/`, `node_modules/`, `test-results/`, `.taste-skill/`.

## Conventions

- Polish UI copy; keep terms consistent (sklep, zamówienie, asortyment, magazyn, tort).
- Keep demo logins identical in `client/src/lib/auth.tsx` and `server/middleware/auth.js`: `anna.sklep1/demo`, `piotr.sklep2/demo`, `maria.manager/demo`, `admin/demo`, `jan.sklep1/demo`.
- When wiring real data, update both `client/src/lib/data.ts` and `server/routes/data.js`.
- Key env vars: `PORT`, `CLIENT_ORIGIN`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `AUTH_COOKIE_MODE` (off/dual/only), `WEBHOOK_BLOCK_PRIVATE` (1/0).
- GitHub: https://github.com/Kristuff123/piekarnia-zamowienia (branch `main`).