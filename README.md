# OrderKing Egypt — Full-Stack Time Tracker

A complete, production-structured workforce attendance & time-tracking system consisting of:
- **Employee Mobile App (`mobile/`)** — Expo SDK 58, React Native, TypeScript, Expo SecureStore, 4 protected bottom tabs (`Clock`, `Shifts`, `History`, `Profile`).
- **REST API Backend (`backend/`)** — Fastify 5, TypeScript, Zod, JWT + RBAC middleware, OpenAPI/Swagger (`/docs`), `Africa/Cairo` timezone engine, formula-safe CSV export.
- **Admin Web Dashboard (`dashboard/`)** — React 19, Vite 8, Tailwind CSS v3, TypeScript, KPI overview, Time Entries (filter, paginate, correct, approve), Weekly Shift Planner, Reports & CSV export.
- **Supabase Database & Storage (`supabase/`)** — PostgreSQL migrations (`0001_initial_schema.sql`, `0002_rls_and_storage.sql`), RLS policies, private `avatars` & `exports` buckets, and idempotent seed script (`supabase/seed/seed.ts`).

---

## Repository Structure

```text
e:\Time_Tracker_Task\
├── backend/                 # Fastify + TypeScript + Zod REST API (Port 3001)
├── dashboard/               # React + Vite + Tailwind Admin Dashboard (Port 5173)
├── mobile/                  # Expo React Native Employee Mobile App (Port 8081)
├── supabase/
│   ├── config.toml          # Local Supabase CLI config
│   ├── migrations/          # 0001_initial_schema.sql, 0002_rls_and_storage.sql
│   └── seed/seed.ts         # Idempotent dev seed script
├── docs/                    # API, DB, Business Rules, Deployment, Video Scripts, Checklists
└── *.md                     # Setup, architecture, requirements, and verification notes
```

---

## Prerequisites & Setup

- Node.js 22+ and npm
- Optional: Docker Desktop + Supabase CLI for local Supabase (`supabase start`), or a remote Supabase project

### 1. Install Dependencies
```bash
cd backend && npm install
cd ../dashboard && npm install
cd ../mobile && npm install
```

### 2. Environment Variables
Copy `.env.example` to `.env` in `backend/`, `dashboard/`, and `mobile/`.
- For **live Supabase mode**: set `STORAGE_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in `backend/.env`. Set `SUPABASE_JWT_SECRET` only for legacy HS256 signing. Set `VITE_API_URL` and `EXPO_PUBLIC_API_URL` to the Fastify URL.
- For **offline / memory dev mode**: `STORAGE_MODE=memory` works out of the box with deterministic seeded accounts.

### 3. Supabase Migrations & Seed (Live Mode)
Apply the SQL files in `supabase/migrations/` in filename order, then run the seed command for a test environment:
```bash
cd backend
npx tsx ../supabase/seed/seed.ts
```

### 4. Run All Three Applications
```bash
# Terminal 1 — Backend (http://localhost:3001, Swagger at /docs)
cd backend && npm run dev

# Terminal 2 — Admin Dashboard (http://localhost:5173)
cd dashboard && npm run dev

# Terminal 3 — Mobile App (Expo Metro on :8081)
cd mobile && npm start
```

---

## Demonstration Accounts

### Offline / Memory Mode (`STORAGE_MODE=memory`)
- **Admin**: `admin@orderking.local` / `Admin1234!`
- **Manager**: `manager@orderking.local` / `Manager1234!`
- **Employee**: `employee1@orderking.local` / `Employee1234!` (also `employee2`..`employee5`)

### Supabase Seed Script (`supabase/seed/seed.ts`)
- **Admin**: `admin@orderking.demo` / `$SEED_DEMO_PASSWORD` (default dev: `DemoPass123!`)
- **Employee**: `employee1@orderking.demo` / `$SEED_DEMO_PASSWORD` (default dev: `DemoPass123!`)

---

## Testing & Verification Commands
```bash
cd backend && npm run typecheck && npm run lint && npm run build && npm test
cd dashboard && npm run typecheck && npm run lint && npm run build && npm test
cd mobile && npm run typecheck && npm run lint && npm test && npm run export:web
```

---

## Implemented Bonus Features
- **Bonus A (Realtime Attendance)**: Dashboard Overview subscribes to Supabase Realtime `time_entries` changes when Supabase credentials are configured, with REST polling/refresh fallback.
- **Bonus C (Dark & Light Themes)**: Persistent Light/Dark theme toggle in both Dashboard (`localStorage`) and Mobile (`SecureStore`/web).
- *(Bonus B — Expo local notifications: not implemented; prioritized mandatory features and automated verification).*

---

## Documentation & Submission Deliverables
- [API Reference](docs/API_REFERENCE.md)
- [Database Schema & RLS](docs/DATABASE_SCHEMA.md)
- [Business Rules](docs/BUSINESS_RULES.md)
- [Deployment & Connectivity](docs/DEPLOYMENT.md)
- [Manual 12-Step E2E Checklist](docs/MANUAL_TESTING_CHECKLIST.md)
- [Walkthrough Video Script](docs/WALKTHROUGH_VIDEO_SCRIPT.md)
- [Strength Showcase Video Script](docs/STRENGTH_SHOWCASE_SCRIPT.md)
- [Submission Checklist](docs/SUBMISSION_CHECKLIST.md)

## Video Links & Deployment
- **Walkthrough Video (4–5 min MP4)**: *Pending manual recording & upload*
- **Strength Showcase Video (2–3 min MP4)**: *Pending manual recording & upload*
- **Live Deployment URLs**: *Pending manual deployment & Supabase credentials*
