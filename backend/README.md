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

## Endpoints (M1 Scaffold)

- `GET /health` — Health check returning `{ status, timestamp, timezone, mode }`
- `GET /docs` — Swagger / OpenAPI UI (`/docs/json` for OpenAPI spec)

*Full Auth, Shifts, Time Entries, Breaks, Reports, and Supporting endpoints are scheduled for Milestone M3.*
