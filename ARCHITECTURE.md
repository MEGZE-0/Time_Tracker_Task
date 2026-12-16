# System Architecture — Full-Stack Time Tracker

## High-Level System Topology

```text
+-----------------------------------+        +-----------------------------------+
|      Mobile App (mobile/)         |        |   Admin Dashboard (dashboard/)    |
|  Expo SDK 52 / React Native / TS  |        |   React 19 / Vite 8 / Tailwind 3  |
|  Port: 8081 (Metro)               |        |   Port: 5173 (Vite Dev)           |
|  SecureStore JWT + 4 Tabs         |        |   Admin/Manager-Only Auth + Pages |
+-----------------+-----------------+        +-----------------+-----------------+
                  |                                            |
                  | REST / JSON (Bearer JWT)                   | REST / JSON + Supabase Auth
                  +---------------------+----------------------+
                                        |
                                        v
                     +-------------------------------------+
                     |     REST API Backend (backend/)     |
                     |  Fastify 5 / TypeScript / Zod       |
                     |  Port: 3001 (Swagger at /docs)      |
                     |  JWT + Role Guards | Rate Limiting  |
                     |  Africa/Cairo Time & CSV Engine     |
                     +------------------+------------------+
                                        |
                       +----------------+----------------+
                       |                                 |
                       v                                 v
      +--------------------------------+   +----------------------------+
      |   SupabaseRepo (Production)    |   |   MemoryRepo (Automated)   |
      |  PostgreSQL + RLS + Functions  |   |  Deterministic In-Memory   |
      |  Auth + Storage (avatars/exp.) |   |  Tests & Offline Dev Mode  |
      +--------------------------------+   +----------------------------+
```

---

## Database Schema & Storage Overview (Planned M2)

1. **`profiles`**: `id` (UUID PK -> `auth.users`), `name`, `role` (`employee` | `admin` | `manager`), `weekly_target_hours`, `avatar_path`, `created_at`, `updated_at`. Protected by safe signup trigger (always `'employee'`) and anti-elevation trigger.
2. **`shifts`**: `id`, `user_id` (FK `profiles`), `planned_start`, `planned_end`, `location`, `status` (`scheduled` | `cancelled`), `created_at`, `updated_at`.
3. **`time_entries`**: `id`, `user_id` (FK `profiles`), `shift_id` (nullable FK `shifts`), `clock_in`, `clock_out`, `status` (`pending` | `approved` | `corrected`), `corrected_by`, `correction_note`, `corrected_at`, `approved_by`, `approved_at`, with unique partial index enforcing at most one open entry (`clock_out IS NULL`) per employee.
4. **`breaks`**: `id`, `time_entry_id` (FK `time_entries`), `start_at`, `end_at`, with unique partial index enforcing at most one active break (`end_at IS NULL`) per entry plus triggers enforcing chronological/non-overlapping intervals inside the parent entry.
5. **`break_rules`**: `id`, `min_work_minutes`, `required_break_minutes`, `is_active`, seeded with `360` minutes (6h) / `30` minutes.
6. **Private Storage Buckets**:
   - `avatars`: PNG/JPEG/WebP, max 2MB, scoped by user path with signed URLs.
   - `exports`: Backend-generated CSV reports (`text/csv`), accessible only to `admin`/`manager` via authorized/signed download.

---

## Dual-Repository Pattern

The backend isolates data persistence behind a strict repository interface (`SupabaseRepo` vs `MemoryRepo`):
- **`SupabaseRepo`**: Executes against live Supabase PostgreSQL, Auth, and private Storage buckets (`STORAGE_MODE=supabase`).
- **`MemoryRepo`**: Implements identical domain constraints, atomic guards, and Storage simulation in-memory (`STORAGE_MODE=memory`), enabling deterministic Fastify `app.inject()` tests and offline development without requiring a local Docker daemon.

---

## Auth, Security & `Africa/Cairo` Calculation Pipeline

- **JWT & Role Enforcement**: Backend validates JWT signatures/sessions and queries `profiles.role` (never trusting client-supplied role fields during registration or profile updates).
- **Dashboard Isolation**: Admin login verifies `role IN ('admin', 'manager')` and immediately signs out and rejects `employee` accounts.
- **Timezone Engine**: All dates are persisted in UTC. A pure-TS `Africa/Cairo` calculation module resolves local calendar dates for today's shift linkage (including overnight shifts spanning Cairo midnight), computes `gross_minutes`, `break_minutes`, `net_minutes` (never deducting untaken breaks), `break_compliant` (6h/30m rule), `late_minutes`, and non-duplicated shift vs weekly overtime.
- **Windows Subproject Isolation**: `backend/`, `dashboard/`, and `mobile/` are independent `npm` projects with separate `package-lock.json` files to prevent Windows symlink and path-length failures in Expo Metro.
