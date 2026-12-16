# Project Requirements — Full-Stack Time Tracker

Authoritative specification mapped from `Time_Tracker_Task.pdf` and `ORIGINAL_REQUEST.md` into 52 uniquely identified requirements (`REQ-R1-01`..`REQ-R5-08`), aligned with Features `F01`–`F46` and Milestones `M1`–`M7`.

---

## R1 — Repository Structure, TypeScript Discipline & Persistent Handoff System

| Req ID | Requirement Description | Feature | Milestone |
|---|---|---|---|
| `REQ-R1-01` | Monorepo root layout (`mobile/`, `backend/`, `dashboard/`, `supabase/migrations/`, `docs/`, `.gitignore`, `.gitattributes`, `README.md`), preserving `Time_Tracker_Task.pdf` | F01 | M1 |
| `REQ-R1-02` | Independent `npm` subprojects (`backend/`, `dashboard/`, `mobile/`) with committed `package-lock.json`, `package.json`, `tsconfig.json`, ESLint, `.env.example`, `README.md`, dev/prod/test scripts | F01 | M1 |
| `REQ-R1-03` | Strict TypeScript (`tsc --noEmit`), ESLint, and production/bundle build checks passing with zero unjustified `any` and zero suppressed errors | F02 | M1–M7 |
| `REQ-R1-04` | Code integrity: no fake APIs, no simulated auth, no hardcoded production data, no non-functional buttons, no exposed secrets | F02 | M1–M7 |
| `REQ-R1-05` | All 9 Persistent Handoff Files created at repo root in M1 and maintained at checkpoints | F03 | M1–M7 |
| `REQ-R1-06` | Git hygiene: `.gitignore` blocks secrets/artifacts/agents; `.gitattributes` enforces LF for `*.sql` and `*.sh` | F01, F02 | M1 |

---

## R2 — Supabase Schema, Security, RLS, Storage & Seed Data

| Req ID | Requirement Description | Feature | Milestone |
|---|---|---|---|
| `REQ-R2-01` | `profiles` table (`id` FK `auth.users`, `name`, `role` in `employee`/`admin`/`manager`, `weekly_target_hours`, `avatar_path`, timestamps) + safe signup trigger (`employee` only) + anti-elevation trigger | F04 | M2 |
| `REQ-R2-02` | `shifts` table (`id`, `user_id`, `planned_start`, `planned_end`, `location`, `status` in `scheduled`/`cancelled`, timestamps) with constraints & indexes | F05 | M2 |
| `REQ-R2-03` | `time_entries` table (`id`, `user_id`, `shift_id` nullable, `clock_in`, `clock_out`, `status` in `pending`/`approved`/`corrected`, `corrected_by`, `correction_note`, `corrected_at`, `approved_by`, `approved_at`) + unique open-entry index | F06 | M2 |
| `REQ-R2-04` | `breaks` table (`id`, `time_entry_id`, `start_at`, `end_at`) + single-active-break unique partial index + non-overlapping/window constraints/triggers | F07 | M2 |
| `REQ-R2-05` | `break_rules` table (`id`, `min_work_minutes`, `required_break_minutes`, `is_active`) seeded with 6h / 30m (`360` / `30`) rule | F08 | M2 |
| `REQ-R2-06` | DB-level atomic safeguards / PostgreSQL functions for clock-in, clock-out (blocking open break), and break integrity | F06, F07 | M2 |
| `REQ-R2-07` | PostgreSQL RLS enabled across all 5 tables using verified JWT role claims (employee isolation vs admin/manager full management) | F09 | M2 |
| `REQ-R2-08` | Private Supabase Storage buckets (`avatars`, `exports`) with MIME/size validation and authorized/signed download RLS policies | F10 | M2 |
| `REQ-R2-09` | Idempotent TypeScript seed script (`supabase/seed/seed.ts`) creating legitimate Supabase Auth users (>=5 employees, >=1 admin/manager), 2 weeks shifts & entries (normal, breaks, missing break, overtime, late, pending/approved/corrected) + documented dev credentials | F11 | M2 |

---

## R3 — Backend REST API & Business Logic

| Req ID | Requirement Description | Feature | Milestone |
|---|---|---|---|
| `REQ-R3-01` | Fastify + TS + Zod infra: env validation, centralized `{ statusCode, error, message }` error handler, Pino logging, CORS, `/auth/*` rate limiting, pagination/filtering, Swagger/OpenAPI (`/docs`), `GET /health` | F12 | M3 |
| `REQ-R3-02` | JWT authentication middleware and role-based authorization middleware (`employee` vs `admin`/`manager`) checking JWT + DB profile role | F13 | M3 |
| `REQ-R3-03` | `POST /auth/register` — Zod-validated public employee signup creating Auth user + `employee` profile (rejects/ignores role elevation) | F14 | M3 |
| `REQ-R3-04` | `POST /auth/login` — email/password login returning JWT session + `Profile` | F15 | M3 |
| `REQ-R3-05` | `POST /auth/forgot-password` — real Supabase password-reset email trigger | F16 | M3 |
| `REQ-R3-06` | `GET /auth/me` & `POST /profile/avatar` — profile with signed avatar URL; validates PNG/JPEG/WebP <=2MB and stores in `avatars` bucket | F17, F32 | M3 |
| `REQ-R3-07` | Shifts API: `GET /shifts/my` (date filter), `GET /shifts` (admin/manager filtered & paginated), `POST /shifts` (admin/manager), `PATCH /shifts/:id` (admin/manager update/cancel) | F18–F21 | M3 |
| `REQ-R3-08` | `POST /time-entries/clock-in` & `GET /time-entries/active` — server UTC timestamp, today's `Africa/Cairo` shift linkage (nullable `shift_id`), 1 open entry guard (`409`) | F22, F32 | M3 |
| `REQ-R3-09` | `POST /time-entries/clock-out` — server UTC timestamp, blocks if active break open (`409`), computes entry metrics & break compliance | F23 | M3 |
| `REQ-R3-10` | Break API: `POST /time-entries/:id/breaks` (caller's open entry, blocks concurrent/closed/other-user) and `PATCH /breaks/:id/end` | F24, F25 | M3 |
| `REQ-R3-11` | Time entry listing: `GET /time-entries/my` (paginated, day/week view) and `GET /time-entries` (admin/manager filtered by employee/date/status, paginated) | F26, F27 | M3 |
| `REQ-R3-12` | `PATCH /time-entries/:id` — admin/manager time correction requiring non-empty `correction_note` & chronological validation | F28 | M3 |
| `REQ-R3-13` | `PATCH /time-entries/:id/approve` — admin/manager approval blocking open entries and preserving `corrected_by`, `correction_note`, `corrected_at` | F29 | M3 |
| `REQ-R3-14` | `GET /reports/summary` (daily/weekly/monthly, admin/manager) and supporting endpoints (`GET /employees`, `GET /break-rules`, `GET /dashboard/summary`) | F30, F32 | M3 |
| `REQ-R3-15` | `GET /reports/export` (+ authorized download endpoint) — backend CSV generation with formula-injection protection stored in private `exports` Storage bucket | F31 | M3 |
| `REQ-R3-16` | Calculation engine: UTC storage + `Africa/Cairo` TZ, net working minutes (never deducting untaken breaks), missing-break flag, non-duplicated shift/weekly overtime, late arrivals, overnight shifts | F33 | M3 |

---

## R4 — Employee Mobile App & Administrative Web Dashboard

| Req ID | Requirement Description | Feature | Milestone |
|---|---|---|---|
| `REQ-R4-01` | Mobile Auth & Session: Login, Register, Forgot Password, Expo SecureStore JWT persistence, session restore, auto-logout on JWT expiry / 401 | F34 | M5 |
| `REQ-R4-02` | Mobile Shell & UI Polish: 4 protected bottom tabs (`Clock`, `Shifts`, `History`, `Profile`), cohesive design, skeletons, pull-to-refresh, empty/error states, duplicate-submit guards | F35 | M5 |
| `REQ-R4-03` | Mobile Clock Tab: current date/time, attendance status, large Clock In/Out button, server-anchored elapsed timer restored on reopen, today's planned shift vs actual side-by-side | F36 | M5 |
| `REQ-R4-04` | Mobile Breaks UX: Start/End break controls, live break timer, in-app break rules (30m after 6h) & non-compliance warning | F36 | M5 |
| `REQ-R4-05` | Mobile Shifts Tab: upcoming planned shifts from API with date-range filter, today/upcoming/cancelled visuals, empty/error states | F37 | M5 |
| `REQ-R4-06` | Mobile History Tab: daily & weekly views, hours/breaks/overtime, accessible Pending/Approved/Corrected badges, real API pagination | F38 | M5 |
| `REQ-R4-07` | Mobile Profile Tab: name, email, read-only `role` & `weekly_target_hours`, Supabase Storage avatar display/upload, logout | F39 | M5 |
| `REQ-R4-08` | Dashboard Admin Auth & Shell: Supabase Auth login strictly restricted to `admin`/`manager` (rejects `employee`), responsive desktop/tablet sidebar, skeletons, accessible dialogs/toasts | F40 | M4 |
| `REQ-R4-09` | Dashboard Overview Page: 4 real DB-backed KPI cards (clocked in now, weekly hours, overtime, late arrivals today), charts/recent activity/compliance warnings | F41 | M4 |
| `REQ-R4-10` | Dashboard Time Entries Page: employee/date/status filters, paginated table, entry details, Correction modal (mandatory note), Approve action | F42 | M4 |
| `REQ-R4-11` | Dashboard Shift Planner Page: weekly grid, Prev/Next week navigation, employee filter, Create/Edit/Cancel shift modals | F43 | M4 |
| `REQ-R4-12` | Dashboard Reports Page: daily/weekly/monthly toggle, date-range & employee filters, charts/tables, backend CSV export via Storage | F44 | M4 |
| `REQ-R4-13` | Optional Bonus Features (only after all mandatory gates pass): Supabase Realtime live board, Expo shift/break reminders, Dark/Light themes | F45 | M6 (opt) |

---

## R5 — Documentation, Deliverables & Verification Execution

| Req ID | Requirement Description | Feature | Milestone |
|---|---|---|---|
| `REQ-R5-01` | Root `README.md` + subproject `README.md` & `.env.example` files with pending placeholders for video/deployment links and non-production dev credentials | F46 | M1 / M6 |
| `REQ-R5-02` | Technical docs in `docs/`: `API_REFERENCE.md`, `DATABASE_SCHEMA.md`, `BUSINESS_RULES.md`, `DEPLOYMENT.md`, `MANUAL_TESTING_CHECKLIST.md` | F46 | M6 |
| `REQ-R5-03` | Video scripts & checklist in `docs/`: `WALKTHROUGH_VIDEO_SCRIPT.md` (4–5 min English MP4), `STRENGTH_SHOWCASE_SCRIPT.md` (2–3 min English MP4, no slides), `SUBMISSION_CHECKLIST.md` | F46 | M6 |
| `REQ-R5-04` | Automated Backend verification: Fastify `app.inject()` tests covering auth, roles, clock/breaks, `Africa/Cairo` calculations, corrections/approvals, shifts, reports, CSV formula protection | F12–F33 | M3 / M7 |
| `REQ-R5-05` | Live local Supabase DB/RLS/Storage & 12-step E2E verification (requires Docker/Supabase CLI or remote Supabase credentials) | F04–F11 | M2 / M7 |
| `REQ-R5-06` | Automated Dashboard (Vitest/RTL) & Mobile (Jest/RNTL + `npx expo export`) verification | F34–F44 | M4 / M5 / M7 |
| `REQ-R5-07` | Interactive Android/iOS emulator verification (requires Android SDK/JDK or macOS iOS Simulator) | F34–F39 | M5 / M7 |
| `REQ-R5-08` | Independent opaque-box `e2e/` suite (Tiers 1–4) + Tier-5 adversarial hardening + final M7 sync of all 9 root handoff files | F01–F46 | E2E / M7 |

---

## Business Rules Summary

1. **Timestamps & Business Timezone**: All timestamps are stored and serialized in ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). Calendar boundaries ("today", daily/weekly/monthly report buckets, shift-day linkage) are evaluated in `BUSINESS_TIMEZONE` (default `Africa/Cairo`).
2. **Gross, Break & Net Working Minutes**:
   - `gross_minutes = floor((end - clock_in) / 60000)` (using `now` while clocked in)
   - `break_minutes = sum(floor((end_at - start_at) / 60000))` across completed breaks (`end_at !== null`)
   - `net_minutes = max(0, gross_minutes - break_minutes)`
   - **Untaken breaks are NEVER deducted** from `net_minutes`.
3. **Break Compliance (6h / 30m Rule)**: Against active `break_rules` (`min_work_minutes = 360`, `required_break_minutes = 30`), if `gross_minutes >= 360` and `break_minutes < 30`, `break_compliant = false` and `break_warning = "Missing required 30-minute break for 6+ hour shift"`.
4. **Overtime (No Double-Counting)**:
   - Per-entry shift overtime: `max(0, net_minutes - planned_minutes)` when linked to a `scheduled` shift, or `max(0, net_minutes - 480)` for unscheduled attendance.
   - Weekly overtime: `max(0, weekly_total_net_minutes - weekly_target_hours * 60)` computed at employee-week aggregation level — never added on top of per-entry overtime.
5. **Late Arrival**: If linked to a `scheduled` shift, `late_minutes = max(0, floor((clock_in - shift.planned_start) / 60000))`; otherwise `0`.
6. **Attendance & Corrections**: Max 1 open entry per employee; active break must end before clock-out; corrections require a non-empty `correction_note` and chronological validity; open entries cannot be approved; approval preserves `corrected_by`, `correction_note`, and `corrected_at`.
7. **CSV Formula-Injection Protection**: Any CSV cell starting with `=`, `+`, `-`, `@`, `\t`, or `\r` is prefixed with a single quote `'` before RFC-4180 quoting.

---

## Challenge Evaluation Criteria (`Time_Tracker_Task.pdf` p. 5)

| Category | Weight | Focus |
|---|---|---|
| Functionality | 35% | Auth, clock/breaks, shifts, history, KPIs, corrections/approvals, reports & CSV export |
| Code Quality | 30% | Strict TypeScript, modular architecture, ESLint, Zod validation, test coverage |
| UI/UX Design | 20% | Cohesive layout, skeletons, empty/error states, accessibility, responsive dashboard |
| Security | 10% | RLS, JWT role claims, private Storage buckets, rate limiting, CSV injection protection |
| Bonus | +5% | Realtime live board, Expo local reminders, Dark/Light theme (post-mandatory gates) |
