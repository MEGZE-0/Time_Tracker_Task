# Video 2 — Mandatory Strength Showcase Script (2–3 Minutes)

- **Format**: MP4 screen recording with English voice-over (**no slides**).
- **Duration**: 2:00 – 3:00 minutes.
- **Chosen Strength**: **Backend Architecture & Data Integrity** (Fastify + TypeScript + Zod + PostgreSQL/Supabase RLS).
- **Upload Link**: `[PENDING]`

## Script

### 0:00 – 0:20 | Declare Strength Immediately
- "For my Strength Showcase, I am focusing on **Backend Architecture & Data Integrity** in the Fastify, TypeScript, and PostgreSQL layer."

### 0:20 – 1:25 | Live Flows in the Running Application
1. Show Swagger/OpenAPI docs at `http://localhost:3001/docs` and run/demonstrate:
   - Role isolation: an employee token calling `GET /time-entries` receives `403 Forbidden`, while an admin token succeeds.
   - Concurrent clock-in & active-break guard: clocking out while a break is active returns `409 Conflict` (`End your active break before clocking out`).
   - Formula-safe CSV export via `GET /reports/export`.

### 1:25 – 2:15 | Source Code Walkthrough
- Show `backend/src/routes/time-entries.ts`, `backend/src/lib/metrics.ts`, and `supabase/migrations/0001_initial_schema.sql`.
- Highlight:
  - Zod schema validation on every route + centralized `{ statusCode, error, message }` error handler.
  - Pure-TS `Africa/Cairo` timezone & break-compliance calculation engine (never deducting untaken breaks from net working time).

### 2:15 – 2:50 | One Technical Decision
- Explain why we implemented both **database-level partial unique indexes + triggers** (`idx_time_entries_one_open_per_user`, `idx_breaks_one_active_per_entry`, `trg_validate_time_entry_mutation`) AND a **dual-repository pattern** (`SupabaseRepo` + `MemoryRepo`):
  - "This guarantees race-condition safety in PostgreSQL while allowing deterministic `app.inject()` integration tests without mocking HTTP handlers."
