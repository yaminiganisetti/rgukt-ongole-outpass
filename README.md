# CampusPass — RGUKT Ongole Digital Outpass Management System

A full-stack, paperless **Digital Outpass & Hostel Movement Management System** built for **RGUKT Ongole** with an institutional **maroon & white** theme. It replaces handwritten outpass letters with role-based approvals, mandatory parent phone verification by the warden, separate single-use **`OUT` and `IN` QR passes**, and real-time gate tracking.

---

## Key Features

- **Role-Based Portals**: Isolated **Student**, **Warden**, **Security Gate**, and **Admin** portals enforced by backend RBAC middleware.
- **RGUKT Student Onboarding & Login**:
  - Students can **create an account** or sign in using their **College ID** (e.g. `O220001`) or RGUKT email (e.g. `o220001@rguktong.ac.in`).
  - Strictly accepts student IDs starting with **`O22`, `S22`, `R22`, or `N22`** (case-insensitive) on login, self-registration, admin provisioning, and CSV bulk import.
  - Collects **Academic Year** (`PUC-1`, `PUC-2`, `E1`, `E2`, `E3`, `E4`) and **Hostel Block** (`A-BLOCK`, `B-BLOCK`, `C-BLOCK`, `D-BLOCK`, `I-BLOCK`, `J-BLOCK`).
- **Simple Outpass Categories**: **Going to Home**, **General Outing**, and **Emergency** (mapped safely to database enums).
- **Warden Phone Verification**: Requests route directly to the assigned hostel warden, who sees the parent's phone number with a clickable `tel:` **Call Parent** button and must confirm permission before approving.
- **Dual Separate QR Codes (`OUT` & `IN`)**:
  - On approval, the backend generates two opaque, domain-separated HMAC-SHA256 tokens with **zero PII**:
    - **`OUT` QR** (`cp1.out.<mac>`) — scanned at exit (`OUTSIDE_CAMPUS`).
    - **`IN` QR** (`cp1.in.<passCode>.<mac>`) — scanned on return (`COMPLETED` / `USED`).
  - Scanning the wrong QR type returns `409 WRONG_QR_TYPE`. Duplicate scans, entry-without-exit, revoked, and expired passes are blocked with row-level locking (`FOR UPDATE`).
- **Smart Operations & Security**:
  - Live movement-based hostel occupancy (computed from verified gate scans, not just approvals).
  - Automatic overdue detection job (never auto-closes overdue passes).
  - Outpass extension requests with audit history.
  - Emergency overrides with mandatory justification.
  - Argon2id password hashing, JWT access tokens, rotating HTTP-only refresh cookies with reuse detection, account lockout, Helmet CSP/HSTS, rate limiting, and immutable audit logs.
  - Installable **PWA** (`sw.js` caches static shell only; `/api/*` is strictly network-only).

---

## Application Workflow

```mermaid
flowchart LR
  S["Student (O22/S22/R22/N22)"] -->|"Apply: Home / Outing / Emergency"| W["Warden Queue"]
  W -->|"Call Parent & Confirm"| D{"Approve?"}
  D -->|No| R["Rejected"]
  D -->|Yes| Q["Dual QR Generated (OUT + IN)"]
  Q -->|"Scan OUT QR"| E["Security Exit (OUTSIDE_CAMPUS)"]
  E -->|"Scan IN QR"| I["Security Entry (COMPLETED)"]
```

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, Vite, JavaScript, Tailwind CSS, React Router DOM, Axios, Lucide React, React Hook Form, Zod, `html5-qrcode` |
| **Backend** | Node.js (≥ 20), Express, REST API, Prisma ORM, Argon2id, JWT, `qrcode`, Helmet, Zod |
| **Database** | PostgreSQL (**Neon** serverless PostgreSQL) |
| **Deployment** | Frontend: **Vercel** · Backend: **Render** · Database: **Neon** |

---

## Project Structure

```text
campuspass/
├── backend/
│   ├── prisma/
│   │   ├── migrations/          # PostgreSQL SQL migrations
│   │   ├── schema.prisma        # Relational Prisma schema
│   │   └── seed.js              # Institutional bootstrap (A/B/C/D/I/J-BLOCK, departments, staff)
│   ├── src/
│   │   ├── config/              # env, logger, Prisma client
│   │   ├── controllers/         # HTTP controllers
│   │   ├── middleware/          # auth, RBAC, rate limits, validation, error handler
│   │   ├── routes/              # Modular Express routers
│   │   ├── services/            # Business logic (auth, outpass, warden, security, admin, reports)
│   │   ├── utils/               # Argon2, JWT, cookies, dual QR HMAC signing
│   │   └── validators/          # Zod schemas
│   ├── tests/                   # Node test runner + Supertest suites (27 tests)
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── public/                  # PWA manifest, icon, service worker (sw.js)
│   ├── src/
│   │   ├── components/          # AppShell, ErrorBoundary, QR card, timeline, primitives
│   │   ├── context/             # AuthContext (StrictMode-safe refresh deduplication)
│   │   ├── lib/                 # Axios client, Zod schemas, formatters
│   │   └── pages/               # Student, Warden, Security, Admin & Auth pages
│   ├── .env.example
│   ├── tailwind.config.js       # RGUKT Ongole maroon & white palette
│   ├── vercel.json              # Vercel SPA rewrites & headers
│   └── package.json
├── render.yaml                  # Render backend deployment blueprint
└── .gitignore
```

---

## Local Development Setup

### Prerequisites
- Node.js **20+**
- PostgreSQL database (**Neon** recommended)

### 1. Backend Setup

```bash
cd backend
npm install
cp .env.example .env
```

> On Windows PowerShell, use `Copy-Item .env.example .env`.

Update `backend/.env` with your Neon connection strings and strong secrets (32+ characters each):
- `DATABASE_URL` — Neon **pooled** connection string
- `DIRECT_URL` — Neon **direct** (non-pooled) connection string
- `JWT_ACCESS_SECRET` — random 32+ char secret
- `QR_SIGNING_SECRET` — random 32+ char secret (optional; derived from `JWT_ACCESS_SECRET` if omitted)

Run migrations, bootstrap institutional config (departments, `A-BLOCK`–`J-BLOCK` hostels, gates, staff accounts — no mock student or outpass data), and start the API:

```bash
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run dev
```

Health checks:
- Liveness: `GET http://localhost:5000/api/health`
- Readiness (checks DB connection): `GET http://localhost:5000/api/health/ready`

### 2. Frontend Setup

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` requests to `http://localhost:5000` in development.

---

## Testing & Build

```bash
# Run all backend tests (6 suites, 27 tests)
cd backend
npm test

# Build frontend production bundle
cd ../frontend
npm run build
```

Test suites:
- `tests/auth.test.js` — Auth, `O22`/`S22`/`R22`/`N22` login & self-registration, role mismatch, lockout, refresh rotation/reuse detection, password reset, RBAC
- `tests/outpass.test.js` — State machine, student outpass submission, curfew/duration/overlap checks, cancellation, extensions, notifications
- `tests/warden.test.js` — Hostel scoping, approval engine, dual QR issuance, emergency override, extension approval, CSV export
- `tests/security.test.js` — Dual `OUT`/`IN` QR generation, `WRONG_QR_TYPE` rejection, invalid/expired/revoked/entry-without-exit checks, concurrent duplicate scan prevention
- `tests/e2e.test.js` — Complete lifecycle from admin provisioning & CSV import through overdue detection, extension, `EXIT`/`ENTRY` scans, and live occupancy

---

## Bootstrap Accounts (Development)

Override passwords before running `npm run db:seed` via `SEED_ADMIN_PASSWORD`, `SEED_WARDEN_PASSWORD`, and `SEED_SECURITY_PASSWORD` (rotate all defaults before production use):

| Role | Email |
| :--- | :--- |
| **Admin** | `admin@campuspass.example.edu` |
| **Warden** | `warden.bh1@campuspass.example.edu` |
| **Security** | `security.gate1@campuspass.example.edu` |

No mock student or outpass records are seeded. Students self-register from the **Student → Create account** option using an **`O22`, `S22`, `R22`, or `N22`** College ID, or are provisioned by an Admin (individually or via CSV import).

---

## REST API Overview

- **Health:** `GET /api/health` · `GET /api/health/ready`
- **Auth:** `GET /api/auth/hostels` · `POST /api/auth/register` · `/login` · `/refresh` · `/logout` · `/forgot-password` · `/reset-password` · `/change-password` · `GET /api/auth/me` · `/sessions` · `DELETE /api/auth/sessions/:id`
- **Student:** `GET/PATCH /api/students/me` · `GET /api/students/dashboard` · `POST /api/outpasses` · `GET /api/outpasses/my` · `GET /api/outpasses/:id` · `GET /api/outpasses/:id/qr` · `POST /api/outpasses/:id/cancel` · `POST /api/outpasses/:id/extension`
- **Warden:** `GET /api/warden/dashboard` · `GET /api/warden/requests` · `GET /api/warden/requests/:id` · `POST /api/warden/requests/:id/decision` · `POST /api/warden/extensions/:id/decision` · `GET /api/warden/reports/export`
- **Security:** `GET /api/security/dashboard` · `POST /api/security/verify` · `POST /api/security/scan` · `GET /api/security/movements`
- **Notifications:** `GET /api/notifications` · `PATCH /api/notifications/:id/read` · `PATCH /api/notifications/read-all`
- **Admin:** `GET /api/admin/dashboard` · `GET/POST /api/admin/users` · `PUT /api/admin/users/:id` · `PATCH /api/admin/users/:id/status` · `POST /api/admin/users/:id/reset-password` · `POST /api/admin/students/import` · `GET /api/admin/students` · `GET/POST /api/admin/hostels` · `PUT /api/admin/hostels/:id` · `POST /api/admin/hostels/:id/rooms` · `GET/POST /api/admin/gates` · `PUT /api/admin/gates/:id` · `GET/POST /api/admin/departments` · `GET /api/admin/staff` · `POST /api/admin/staff-assignments` · `PATCH /api/admin/staff-assignments/:id/revoke` · `GET /api/admin/settings` · `PUT /api/admin/settings/:key` · `GET/POST /api/admin/holidays` · `DELETE /api/admin/holidays/:id` · `POST /api/admin/jobs/overdue-scan`
- **Reports:** `GET /api/reports/occupancy` · `GET /api/reports/movements` · `GET /api/reports/outpasses` · `GET /api/reports/overdue`

---

## Deployment

### Database (Neon PostgreSQL)
1. Create a Neon project and copy both the **pooled** (`DATABASE_URL`) and **direct** (`DIRECT_URL`) connection strings.
2. Run `npx prisma migrate deploy` and `npm run db:seed`.

### Backend (Render)
Deploy using [`render.yaml`](render.yaml) (`rootDir: backend`, `buildCommand: npm ci && npx prisma generate`, `preDeployCommand: npx prisma migrate deploy`, `healthCheckPath: /api/health/ready`). Set:
- `DATABASE_URL`, `DIRECT_URL`
- `CORS_ORIGINS` (your Vercel URL)
- `FRONTEND_URL` (your Vercel URL)
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=none`, `TRUST_PROXY=1`
- `JWT_ACCESS_SECRET`, `QR_SIGNING_SECRET`

### Frontend (Vercel)
Import `frontend/` (uses [`frontend/vercel.json`](frontend/vercel.json)) and configure:
- `VITE_API_BASE_URL=https://<your-render-api-url>/api`
- `VITE_APP_TIMEZONE=Asia/Kolkata`

---

## Pushing to GitHub

`.env` files, `node_modules/`, and `dist/` are already ignored in [`.gitignore`](.gitignore). Before pushing, verify no secret files are staged:

```bash
git status
git add .
git commit -m "Initial commit: RGUKT Ongole CampusPass"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

---

## Security & Privacy Notes

- Never commit `backend/.env` or `frontend/.env` to GitHub.
- QR tokens contain no student name, roll number, or phone number.
- `sw.js` never caches `/api/*` responses or authentication tokens.
- Security gate verification requires live backend confirmation; offline state is clearly flagged.
