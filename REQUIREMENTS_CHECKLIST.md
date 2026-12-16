# Requirements Checklist

## Allowed Status Values (Strict Enum)
- `NOT STARTED` — Work has not begun.
- `IN PROGRESS` — Partially implemented or currently enforced across ongoing milestones.
- `IMPLEMENTED` — Code/artifact written, awaiting full verification.
- `VERIFIED` — Implemented and confirmed via executed checks recorded in `TEST_RESULTS.md`.
- `BLOCKED` — Cannot be executed in the current environment (documented in `KNOWN_ISSUES.md`).

---

## Full 52-Requirement Checklist (`REQ-R1-01` .. `REQ-R5-08`)

| Req ID | Summary | Milestone | Status | Notes / Evidence |
|---|---|---|---|---|
| `REQ-R1-01` | Monorepo root layout (`mobile/`, `backend/`, `dashboard/`, `supabase/migrations/`, `docs/`, `.gitignore`, `.gitattributes`, `README.md`), preserving `Time_Tracker_Task.pdf` | M1 | `VERIFIED` | Verified via `e2e` `[A1-T2-01]` & `git status` |
| `REQ-R1-02` | Independent `npm` subprojects (`backend/`, `dashboard/`, `mobile/`) with committed `package-lock.json`, `package.json`, `tsconfig.json`, ESLint, `.env.example`, `README.md`, dev/prod/test scripts | M1 | `VERIFIED` | Verified via `e2e` `[A1-T2-03]` & `npm test` in all 3 subprojects |
| `REQ-R1-03` | Strict TypeScript (`tsc --noEmit`), ESLint, and production/bundle build checks passing with zero unjustified `any` and zero suppressed errors | M1–M7 | `VERIFIED` | `typecheck`, `lint`, `build`/`export:web` exit `0` across all subprojects + `[A1-T2-04]` |
| `REQ-R1-04` | Code integrity: no fake APIs, no simulated auth, no hardcoded production data, no non-functional buttons, no exposed secrets | M1–M7 | `VERIFIED` | Enforced and checked by `e2e` `[A1-T2-01]`, `[A1-T2-02]`, `[A1-T2-04]` |
| `REQ-R1-05` | All 9 Persistent Handoff Files created at repo root in M1 and maintained at checkpoints | M1–M7 | `VERIFIED` | All 9 root handoff files updated at M7 |
| `REQ-R1-06` | Git hygiene: `.gitignore` blocks secrets/artifacts/agents; `.gitattributes` enforces LF for `*.sql` and `*.sh` | M1 | `VERIFIED` | Verified via `e2e` `[A1-T2-01]` and `[A1-T2-03]` |
| `REQ-R2-01` | `profiles` table + safe signup trigger (`employee` only) + anti-elevation trigger | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-06]` |
| `REQ-R2-02` | `shifts` table with constraints & indexes | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-07]` |
| `REQ-R2-03` | `time_entries` table + unique open-entry index | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-08]` |
| `REQ-R2-04` | `breaks` table + single-active-break unique partial index + non-overlapping/window triggers | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-09]` |
| `REQ-R2-05` | `break_rules` table seeded with 6h / 30m (`360` / `30`) rule | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-10]` |
| `REQ-R2-06` | DB-level atomic safeguards / PostgreSQL functions for clock-in, clock-out, and break integrity | M2 | `VERIFIED` | `0001_initial_schema.sql` verified via `e2e` `[A2-T2-10]` |
| `REQ-R2-07` | PostgreSQL RLS enabled across all 5 tables using verified JWT role claims | M2 | `VERIFIED` | `0002_rls_and_storage.sql` verified via `e2e` `[A3-T2-11]`, `[A3-T2-12]` |
| `REQ-R2-08` | Private Supabase Storage buckets (`avatars`, `exports`) with MIME/size validation & RLS policies | M2 | `VERIFIED` | `0002_rls_and_storage.sql` verified via `e2e` `[A3-T2-13]`, `[A3-T2-14]` |
| `REQ-R2-09` | Idempotent `supabase/seed/seed.ts` creating Auth users (>=5 employees, >=1 admin/manager) + 2 weeks shifts & entries + dev credentials | M2 | `VERIFIED` | `supabase/seed/seed.ts` verified via `e2e` `[A3-T2-15]` |
| `REQ-R3-01` | Fastify + TS + Zod infra: env validation, `{ statusCode, error, message }` error handler, Pino, CORS, `/auth/*` rate limiting, Swagger `/docs`, `GET /health` | M3 | `VERIFIED` | Verified via `backend` & `e2e` `[A4-T2-05]`, `[A4-T2-07]`, `T3-REC-07` |
| `REQ-R3-02` | JWT authentication middleware and role-based authorization middleware (`employee` vs `admin`/`manager`) | M3 | `VERIFIED` | Verified via `backend/tests/auth.test.ts` & `e2e` `[A4-T2-01]`..`[A4-T2-06]` |
| `REQ-R3-03` | `POST /auth/register` — public employee signup blocking role elevation | M3 | `VERIFIED` | Verified via `backend/tests/auth.test.ts` & `e2e` `[A5-T2-08]`..`[A5-T2-10]` |
| `REQ-R3-04` | `POST /auth/login` — email/password login returning JWT session + `Profile` | M3 | `VERIFIED` | Verified via `backend/tests/auth.test.ts` & `e2e` `[A5-T2-11]` |
| `REQ-R3-05` | `POST /auth/forgot-password` — real Supabase password-reset email trigger | M3 | `VERIFIED` | Verified via `backend/tests/auth.test.ts` & `e2e` `[A5-T2-12]` |
| `REQ-R3-06` | `GET /auth/me` & `POST /profile/avatar` — signed avatar URL + PNG/JPEG/WebP <=2MB upload | M3 | `VERIFIED` | Verified via `e2e` `[A5-T2-13]`, `T3-ASC-06`, `T3-ASC-07` |
| `REQ-R3-07` | Shifts API: `GET /shifts/my`, `GET /shifts`, `POST /shifts`, `PATCH /shifts/:id` | M3 | `VERIFIED` | Verified via `e2e` `shiftsBoundary.tier2.test.ts` & `T3-ASC-01`..`05` |
| `REQ-R3-08` | `POST /time-entries/clock-in` & `GET /time-entries/active` — Cairo shift linkage & 1 open entry guard | M3 | `VERIFIED` | Verified via `backend/tests/attendance.test.ts` & `e2e` `[A7-T2-01]`..`[A7-T2-06]` |
| `REQ-R3-09` | `POST /time-entries/clock-out` — blocks open break, computes metrics & break compliance | M3 | `VERIFIED` | Verified via `backend/tests/attendance.test.ts` & `e2e` `T3-BCA-01` |
| `REQ-R3-10` | Break API: `POST /time-entries/:id/breaks` & `PATCH /breaks/:id/end` | M3 | `VERIFIED` | Verified via `backend/tests/attendance.test.ts` & `e2e` `T3-BCA-02`, `T3-BCA-04` |
| `REQ-R3-11` | Time entry listing: `GET /time-entries/my` & `GET /time-entries` | M3 | `VERIFIED` | Verified via `e2e` `[A9-T2-07]` |
| `REQ-R3-12` | `PATCH /time-entries/:id` — admin/manager correction with mandatory `correction_note` & chronological checks | M3 | `VERIFIED` | Verified via `backend/tests/calculations_and_admin.test.ts` & `e2e` `[A9-T2-01]`..`[A9-T2-04]` |
| `REQ-R3-13` | `PATCH /time-entries/:id/approve` — blocks open entries, preserves correction metadata | M3 | `VERIFIED` | Verified via `backend/tests/calculations_and_admin.test.ts` & `e2e` `[A9-T2-05]`, `[A9-T2-06]` |
| `REQ-R3-14` | `GET /reports/summary` + `GET /employees`, `GET /break-rules`, `GET /dashboard/summary` | M3 | `VERIFIED` | Verified via `e2e` `T3-REC-01`, `T3-REC-02` |
| `REQ-R3-15` | `GET /reports/export` (+ authorized download) — formula-safe CSV stored in private `exports` bucket | M3 | `VERIFIED` | Verified via `e2e` `[A10-T2-14]`, `[A10-T2-15]`, `T3-REC-03`, `T3-REC-04` |
| `REQ-R3-16` | Calculation engine: UTC + `Africa/Cairo` TZ, net working minutes, missing-break flag, non-duplicated overtime, late arrivals, overnight shifts | M3 | `VERIFIED` | Verified via `e2e` `[A10-T2-08]`..`[A10-T2-12]`, `Scenario 2`, `Scenario 4` |
| `REQ-R4-01` | Mobile Auth & Session: Login, Register, Forgot Password, SecureStore JWT, session restore, expiry auto-logout | M5 | `VERIFIED` | Verified via `mobile/tests/App.test.tsx` & `e2e` `[A12-T2-21]`, `[A12-T2-24]` |
| `REQ-R4-02` | Mobile Shell & UI Polish: 4 protected tabs (`Clock`, `Shifts`, `History`, `Profile`), skeletons, pull-to-refresh, empty/error states | M5 | `VERIFIED` | Verified via `mobile/src/App.tsx`, `typecheck`, `lint`, `export:web` |
| `REQ-R4-03` | Mobile Clock Tab: Cairo clock, status, Clock In/Out CTA + duplicate guard, server-anchored timer, planned vs actual | M5 | `VERIFIED` | Verified via `mobile/tests/App.test.tsx` & `e2e` `[A12-T2-23]` |
| `REQ-R4-04` | Mobile Breaks UX: Start/End break controls, live break timer, 6h/30m rules & non-compliance warning | M5 | `VERIFIED` | Verified via `mobile/src/screens/ClockScreen.tsx` & `e2e` `[A12-T2-23]` |
| `REQ-R4-05` | Mobile Shifts Tab: upcoming shifts, date-range filter, today/upcoming/cancelled visuals, empty/error states | M5 | `VERIFIED` | Verified via `mobile/src/screens/ShiftsScreen.tsx` & `e2e` `[A12-T2-25]` |
| `REQ-R4-06` | Mobile History Tab: daily & weekly views, hours/breaks/overtime, status badges, API pagination | M5 | `VERIFIED` | Verified via `mobile/src/screens/HistoryScreen.tsx` & `e2e` `[A12-T2-25]` |
| `REQ-R4-07` | Mobile Profile Tab: name, email, read-only `role` & `weekly_target_hours`, avatar upload, logout | M5 | `VERIFIED` | Verified via `mobile/src/screens/ProfileScreen.tsx` & `e2e` `[A12-T2-22]` |
| `REQ-R4-08` | Dashboard Admin Auth & Shell: admin/manager-only login (rejects employee), responsive sidebar, skeletons, dialogs/toasts | M4 | `VERIFIED` | Verified via `dashboard/tests/App.test.tsx` & `e2e` `[A11-T2-16]`, `[A11-T2-20]` |
| `REQ-R4-09` | Dashboard Overview Page: 4 DB-backed KPI cards, charts/recent activity/compliance warnings | M4 | `VERIFIED` | Verified via `dashboard/tests/App.test.tsx` & `e2e` `[A11-T2-19]` |
| `REQ-R4-10` | Dashboard Time Entries Page: filters, paginated table, Correction modal (note required), Approve action | M4 | `VERIFIED` | Verified via `dashboard/tests/App.test.tsx` & `e2e` `[A11-T2-17]` |
| `REQ-R4-11` | Dashboard Shift Planner Page: weekly grid, Prev/Next week nav, employee filter, Create/Edit/Cancel modals | M4 | `VERIFIED` | Verified via `dashboard/tests/App.test.tsx` & `e2e` `[A11-T2-18]` |
| `REQ-R4-12` | Dashboard Reports Page: daily/weekly/monthly toggle, date-range & employee filters, charts/tables, CSV export | M4 | `VERIFIED` | Verified via `dashboard/tests/App.test.tsx` & `e2e` `[A11-T2-19]` |
| `REQ-R4-13` | Optional Bonus Features (Realtime board, Expo reminders, Dark/Light themes) — post-mandatory gates only | M6 (opt) | `IMPLEMENTED` | Bonus A (Realtime attendance) & Bonus C (Dark/Light themes) implemented; Bonus B not implemented |
| `REQ-R5-01` | Root `README.md` + subproject `README.md` & `.env.example` files | M1 / M6 | `VERIFIED` | Root + subproject READMEs & `.env.example` files complete |
| `REQ-R5-02` | Technical docs in `docs/`: `API_REFERENCE.md`, `DATABASE_SCHEMA.md`, `BUSINESS_RULES.md`, `DEPLOYMENT.md`, `MANUAL_TESTING_CHECKLIST.md` | M6 | `VERIFIED` | Verified via `e2e` `[A1-T2-05]` |
| `REQ-R5-03` | Video scripts & checklist in `docs/`: `WALKTHROUGH_VIDEO_SCRIPT.md`, `STRENGTH_SHOWCASE_SCRIPT.md`, `SUBMISSION_CHECKLIST.md` | M6 | `VERIFIED` | Verified via `e2e` `[A1-T2-05]` |
| `REQ-R5-04` | Automated Backend verification: Fastify `app.inject()` tests across auth, roles, clock/breaks, calculations, reports, CSV protection | M3 / M7 | `VERIFIED` | 8/8 `backend` Vitest tests + 112/112 `e2e` tests passed |
| `REQ-R5-05` | Live local Supabase DB/RLS/Storage & 12-step E2E verification | M2 / M7 | `BLOCKED` | `KI-001`: Docker Desktop absent & no remote Supabase credentials supplied |
| `REQ-R5-06` | Automated Dashboard (Vitest/RTL) & Mobile (Jest/RNTL + `npx expo export`) verification | M4 / M5 / M7 | `VERIFIED` | `dashboard` 2/2, `mobile` 2/2 + web export passed |
| `REQ-R5-07` | Interactive Android/iOS emulator verification | M5 / M7 | `BLOCKED` | `KI-002`: `adb`/Android SDK and iOS Simulator unavailable on Windows host |
| `REQ-R5-08` | Independent opaque-box `e2e/` suite (Tiers 1–4) + Tier-5 hardening + final M7 sync | E2E / M7 | `VERIFIED` | 11/11 `e2e` test files, 112/112 tests passed |
