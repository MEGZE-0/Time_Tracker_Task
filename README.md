# OrderKing Egypt — Full-Stack Time Tracker

A complete, production-structured workforce attendance & time-tracking system consisting of:
- **Employee Mobile App (`mobile/`)** — Expo SDK 58, React Native, TypeScript, Expo SecureStore, 4 protected bottom tabs (`Clock`, `Shifts`, `History`, `Profile`).
- **REST API Backend (`backend/`)** — Fastify 5, TypeScript, Zod, JWT + RBAC middleware, OpenAPI/Swagger (`/docs`), `Africa/Cairo` timezone engine, formula-safe CSV export.
- **Admin Web Dashboard (`dashboard/`)** — React 19, Vite 8, Tailwind CSS v3, TypeScript, KPI overview, Time Entries (filter, paginate, correct, approve), Weekly Shift Planner, Reports & CSV export.
- **Supabase Database & Storage (`supabase/`)** — five PostgreSQL migrations covering schema, storage, realtime, privileges, and offline sync, RLS policies, private `avatars` & `exports` buckets, and idempotent seed script (`supabase/seed/seed.ts`).

---

## Submission and Live Demo

| Deliverable | Link |
|---|---|
| Source code | [GitHub repository](https://github.com/MEGZE-0/Time_Tracker_Task) |
| Application walkthrough (6:21) | [Watch on Google Drive](https://drive.google.com/file/d/1xeDqmUDuKI_rdUCUD70HFPBi2DNgGFFW/view?usp=sharing) |
| Strength showcase (3:50) | [Watch on Google Drive](https://drive.google.com/file/d/1gNnTT7dGEASqOoRkp2ZnTEL44aehYfNY/view?usp=sharing) |
| Admin dashboard | [Open the live dashboard](https://time-tracker-admin-two.vercel.app) |
| Employee app for Android | [Download the APK](https://expo.dev/artifacts/eas/_H6cg9X052a6x4oGYfMl0DYdmXeG-eAYKjLmQrweLUI.apk) · [Expo build and install page](https://expo.dev/accounts/megeze/projects/time-tracker-mobile/builds/b91acb04-db77-4370-8653-b52fea8628ba) |
| Live API | [Health check](https://time-tracker-production-api.vercel.app/health) · [OpenAPI specification](https://time-tracker-production-api.vercel.app/docs/json) |

### Demo sign-in

For a local evaluation, start the API with `STORAGE_MODE=memory` and use these built-in accounts.

| Role | Where to sign in | Email | Password |
|---|---|---|---|
| Admin | Local dashboard | `admin@orderking.local` | `Admin1234!` |
| Employee | Mobile app connected to your local API | `employee1@orderking.local` | `Employee1234!` |

The hosted dashboard and downloadable APK use separate test accounts. On the submission workstation, see the [hosted test accounts file](<C:/Users/M03GZA/AppData/Local/TimeTracker/phone-test-accounts.txt>). Reviewers need a private copy of the file to sign in.

**Suggested demo flow:** Sign in on Android, clock in, start and end a break, and clock out. In the dashboard, open **Time Entries**, find the employee entry, and approve it. Open **Reports** to view or export the weekly summary.

## Repository Structure

```text
e:\Time_Tracker_Task\
├── backend/                 # Fastify + TypeScript + Zod REST API (Port 3001)
├── dashboard/               # React + Vite + Tailwind Admin Dashboard (Port 5173)
├── mobile/                  # Expo React Native Employee Mobile App (Port 8081)
├── supabase/
│   ├── config.toml          # Local Supabase CLI config
│   ├── migrations/          # SQL migrations in application order
│   └── seed/seed.ts         # Idempotent dev seed script
├── docs/                    # API, DB, Business Rules, Deployment, Video Scripts, Checklists
└── *.md                     # Setup, requirements, and verification notes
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

- [Backend setup](backend/README.md) and [environment template](backend/.env.example)
- [Dashboard setup](dashboard/README.md) and [environment template](dashboard/.env.example)
- [Mobile setup](mobile/README.md) and [environment template](mobile/.env.example)
- [API Reference](docs/API_REFERENCE.md)
- [Database Schema & RLS](docs/DATABASE_SCHEMA.md)
- [Business Rules](docs/BUSINESS_RULES.md)
- [Deployment & Connectivity](docs/DEPLOYMENT.md)
- [Manual 12-Step E2E Checklist](docs/MANUAL_TESTING_CHECKLIST.md)
- [Walkthrough Video Script](docs/WALKTHROUGH_VIDEO_SCRIPT.md)
- [Strength Showcase Video Script](docs/STRENGTH_SHOWCASE_SCRIPT.md)
- [Submission Checklist](docs/SUBMISSION_CHECKLIST.md)
