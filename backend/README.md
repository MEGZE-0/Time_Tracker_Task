# Time Tracker Backend (`backend/`)

Fastify + TypeScript + Zod REST API for the OrderKing Egypt Full-Stack Time Tracker.

## Setup

1. Copy `.env.example` to `.env` and fill in values as needed (`STORAGE_MODE=memory` works offline without Supabase).
2. Install dependencies:
   ```bash
   npm install
   ```

## Scripts

- `npm run dev` — Start development server with `tsx watch` on port `3001`
- `npm run build` — Compile TypeScript to `dist/` via `tsconfig.build.json`
- `npm start` — Run compiled production server (`node dist/server.js`)
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — Run ESLint (`eslint .`)
- `npm test` — Run Vitest test suite (`vitest run`)

## Endpoints

| Area | Routes |
|---|---|
| Health and OpenAPI | `GET /health`, `GET /docs/json`, and `GET /docs` when Swagger UI is enabled |
| Authentication | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/forgot-password`, `GET /auth/me` |
| Shifts | `GET /shifts/my`, `GET /shifts`, `POST /shifts`, `PATCH /shifts/:id` |
| Attendance | `GET /time-entries/active`, `GET /time-entries/my`, `GET /time-entries`, `POST /time-entries/clock-in`, `POST /time-entries/clock-out`, `POST /time-entries/offline-sync`, `PATCH /time-entries/:id`, `PATCH /time-entries/:id/approve` |
| Breaks | `POST /time-entries/:id/breaks`, `PATCH /breaks/:id/end`, `GET /break-rules` |
| People | `GET /employees`, `POST /profile/avatar` |
| Dashboard and reporting | `GET /dashboard/summary`, `GET /reports/summary`, `GET /reports/export`, `GET /reports/export/download`, `GET /reports/exports/download` |

HTTP errors use the JSON envelope `{ "statusCode": 409, "error": "Conflict", "message": "..." }`. Protected routes accept a bearer JWT. Employees can access their own attendance and shifts. Admins and managers can manage shifts and entries, list employees, and access dashboard summaries and reports. Public signup creates employee accounts.

## Storage modes and tests

`STORAGE_MODE=memory` runs the API with in-memory data and local demo accounts. `STORAGE_MODE=supabase` uses Supabase Auth, PostgreSQL, and Storage and requires the project configuration listed in the environment template. From `backend/`, run `npm test` for the Vitest suite in memory mode and `npx tsc --noEmit` for the TypeScript check.

## Security model

On every protected request, the API verifies the JWT and reads the caller’s role from their `profiles` row. In Supabase mode the API accesses PostgreSQL through the service role, and row-level security is enabled on every application table as defence in depth for direct Supabase access. Among application API roles, only the service role has permission to execute `sync_offline_attendance`. The authenticated identity and stored role determine the caller’s permissions, and client-supplied user IDs are treated only as target identifiers subject to authorization.
