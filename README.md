# CampusPass — Smart Digital Outpass & Hostel Movement Management System

Production-oriented, end-to-end digital outpass and hostel movement management platform replacing paper-based college outpass workflows.

> **Workspace Note:** The pre-existing RGUKT Ongole project at the repository root (`backend/`, `frontend/`, `supabase/`, `standalone-demo/`) was preserved completely untouched. All **CampusPass** code lives cleanly inside `campuspass/`.

## Implementation Status

| Phase | Scope | Status |
| :--- | :--- | :--- |
| **Phase 1** | Prisma schema (21 PostgreSQL tables), SQL migration, seed script, Argon2id auth, rotating HTTP-only refresh sessions, account lockout, password reset, RBAC middleware & 5 role dashboards | **Complete** |
| **Phase 2** | Student portal, outpass application form, rule-based validation, state machine, 7-stage timeline, cancellation, extensions, active pass, history, notifications & editable contact profile | **Complete** |
| **Phase 3** | Verified parent accounts, admin guardian linking (blocks self-guardian), parent approval/rejection with remarks, `PARENT_TIMEOUT` deadline enforcement & notifications | **Complete** |
| **Phase 4** | Warden dashboard, hostel-scoped filters, final approval engine, SHA-256 hashed QR pass issuance, emergency override with mandatory audit justification, extension decisions & sanitized CSV export | **Complete** |
| **Phase 5** | Opaque HMAC-derived QR passes (`qrcode`), camera scanner (`html5-qrcode`), transactional EXIT/ENTRY with row-level locking (`FOR UPDATE`), duplicate/expired/revoked rejection, offline safety banner & movement history | **Complete** |
| **Phase 6** | Admin user provisioning, CSV bulk student import, hostels/rooms/gates/departments CRUD, staff assignments, policy settings, holidays & live movement-based occupancy reports | **Complete** |
| **Phase 7** | Automatic overdue detection scheduler (never auto-closes), honest multi-channel notification tracking (never fakes unconfigured delivery), PWA service worker (network-only for `/api/*`), Helmet CSP/HSTS & request correlation IDs | **Complete** |
| **Phase 8** | Full end-to-end lifecycle test suite, React lazy code-splitting, Render blueprint (`render.yaml`) & Vercel config (`frontend/vercel.json`) | **Complete** |

## Stack

- **Frontend:** React 18, Vite, JavaScript, Tailwind CSS, React Router DOM, Axios, Lucide React, React Hook Form, Zod, `html5-qrcode` (PWA ready)
- **Backend:** Node.js, Express, REST API, Prisma ORM, PostgreSQL (Neon), Argon2id, JWT, `qrcode`, Helmet, Zod
- **Deployment:** Frontend on **Vercel**, Backend on **Render**, Database on **Neon PostgreSQL**

## Quick Start (Local Development)

### 1. Backend (`campuspass/backend`)

```powershell
cd campuspass/backend
npm install
Copy-Item .env.example .env
```

Set `DATABASE_URL` and `DIRECT_URL` in `backend/.env` to your **Neon PostgreSQL** (or local PostgreSQL 15+) connection strings, and set strong random values for `JWT_ACCESS_SECRET` and `QR_SIGNING_SECRET` (32+ characters each).

```powershell
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Health checks:
- Liveness: `GET http://localhost:5000/api/health`
- Readiness (verifies DB): `GET http://localhost:5000/api/health/ready`

### 2. Frontend (`campuspass/frontend`)

```powershell
cd campuspass/frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to `http://localhost:5000` in development.

## Automated Tests

```powershell
cd campuspass/backend
npm test
```

Test suites:
- `tests/auth.test.js` — Auth, lockout, refresh rotation/reuse detection, password reset, RBAC across all 5 roles
- `tests/outpass.test.js` — State machine, student submission, curfew/duration/overlap/guardian checks, cancellation, extensions, notifications
- `tests/parent.test.js` — Guardian verification, self-approval/unverified blocking, approve/reject, `PARENT_TIMEOUT`, admin parent provisioning
- `tests/warden.test.js` — Hostel scoping, parent-first enforcement, hashed QR pass issuance, emergency override, extension approval, sanitized CSV export
- `tests/security.test.js` — Opaque QR generation, invalid/expired/revoked/entry-without-exit rejection, concurrent duplicate EXIT prevention, full EXIT→ENTRY lifecycle
- `tests/e2e.test.js` — Complete paperless workflow end-to-end across all 5 roles, CSV bulk import, overdue detection, live occupancy & honest notification status

## Deployment Guide

### Database (Neon PostgreSQL)
1. Create a Neon project and copy both the **pooled** URL (`DATABASE_URL`) and **direct** URL (`DIRECT_URL`).
2. Run `npx prisma migrate deploy` and optionally `npm run db:seed` (do **not** use sample accounts in production!).
3. Enable Neon Point-in-Time Restore / scheduled `pg_dump` backups for production recovery.

### Backend (Render)
Use the included [`render.yaml`](render.yaml) blueprint (`rootDir: backend`, `buildCommand: npm ci && npx prisma generate`, `preDeployCommand: npx prisma migrate deploy`, `healthCheckPath: /api/health/ready`). Configure:
- `DATABASE_URL`, `DIRECT_URL`
- `CORS_ORIGINS` (your Vercel domain, e.g. `https://campuspass.vercel.app`)
- `FRONTEND_URL` (your Vercel domain)
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `TRUST_PROXY=1`
- `JWT_ACCESS_SECRET`, `QR_SIGNING_SECRET` (auto-generated by Render Blueprint)
- Optional external providers: `EMAIL_PROVIDER`, `SMS_PROVIDER`, `FIREBASE_*`

### Frontend (Vercel)
Import `campuspass/frontend` in Vercel (uses included [`frontend/vercel.json`](frontend/vercel.json) SPA rewrites and security headers). Set:
- `VITE_API_BASE_URL=https://YOUR_RENDER_API_URL/api`
- `VITE_APP_TIMEZONE=Asia/Kolkata`

## Security & PWA Guarantees

- **Zero PII in QR codes:** QR carries only an opaque HMAC-SHA256 token (`cp1.<mac>`). Only its SHA-256 hash (`qrTokenHash`) is stored in PostgreSQL.
- **No sensitive caching:** `public/sw.js` caches static app shell assets only; `/api/*` requests are strictly network-only.
- **Offline gate safety:** Security scanner explicitly displays `OFFLINE — PASS NOT VERIFIED` if the backend cannot be reached and provides a manual gate register contingency procedure.
- **Immutable audit & movement records:** Admins cannot silently alter past movement logs; every scan, approval, rejection, override, and login is logged.

## Complete REST API Overview

- **Health:** `GET /api/health` · `GET /api/health/ready`
- **Auth:** `POST /api/auth/login` · `/refresh` · `/logout` · `/forgot-password` · `/reset-password` · `/change-password` · `GET /api/auth/me` · `/sessions` · `DELETE /api/auth/sessions/:id`
- **Student:** `GET/PATCH /api/students/me` · `GET /api/students/dashboard` · `POST /api/outpasses` · `GET /api/outpasses/my` · `GET /api/outpasses/:id` · `GET /api/outpasses/:id/qr` · `POST /api/outpasses/:id/cancel` · `POST /api/outpasses/:id/extension`
- **Parent:** `GET /api/parent/dashboard` · `GET /api/parent/requests` · `GET /api/parent/requests/:id` · `POST /api/parent/requests/:id/decision`
- **Warden:** `GET /api/warden/dashboard` · `GET /api/warden/requests` · `GET /api/warden/requests/:id` · `POST /api/warden/requests/:id/decision` · `POST /api/warden/extensions/:id/decision` · `GET /api/warden/reports/export`
- **Security:** `GET /api/security/dashboard` · `POST /api/security/verify` · `POST /api/security/scan` · `GET /api/security/movements`
- **Notifications:** `GET /api/notifications` · `PATCH /api/notifications/:id/read` · `PATCH /api/notifications/read-all`
- **Admin:** `GET /api/admin/dashboard` · `GET/POST /api/admin/users` · `PUT /api/admin/users/:id` · `PATCH /api/admin/users/:id/status` · `POST /api/admin/users/:id/reset-password` · `POST /api/admin/students/import` · `GET/POST /api/admin/parents` · `GET /api/admin/students` · `GET/POST /api/admin/guardian-links` · `PATCH /api/admin/guardian-links/:id` · `GET/POST /api/admin/hostels` · `PUT /api/admin/hostels/:id` · `POST /api/admin/hostels/:id/rooms` · `GET/POST /api/admin/gates` · `PUT /api/admin/gates/:id` · `GET/POST /api/admin/departments` · `GET /api/admin/staff` · `POST /api/admin/staff-assignments` · `PATCH /api/admin/staff-assignments/:id/revoke` · `GET /api/admin/settings` · `PUT /api/admin/settings/:key` · `GET/POST /api/admin/holidays` · `DELETE /api/admin/holidays/:id` · `POST /api/admin/jobs/parent-timeouts` · `POST /api/admin/jobs/overdue-scan`
- **Reports:** `GET /api/reports/occupancy` · `GET /api/reports/movements` · `GET /api/reports/outpasses` · `GET /api/reports/overdue`

## Development Seed Accounts (Fictional Only)

Override passwords before seeding via `SEED_STUDENT_PASSWORD`, `SEED_PARENT_PASSWORD`, `SEED_WARDEN_PASSWORD`, `SEED_SECURITY_PASSWORD`, and `SEED_ADMIN_PASSWORD`:
- `admin@campuspass.example.edu` (ADMIN)
- `warden.bh1@campuspass.example.edu` (WARDEN)
- `security.gate1@campuspass.example.edu` (SECURITY)
- `parent.demo1@campuspass.example.edu` (PARENT)
- `cp2026001@campuspass.example.edu` · `cp2026002@campuspass.example.edu` (STUDENT)
