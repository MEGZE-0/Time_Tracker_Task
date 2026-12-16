# Implementation Plan — Full-Stack Time Tracker

## Milestone Roadmap

| Milestone | Name | Scope & Deliverables | Dependencies | Exit Gate | Mapped Req IDs |
|---|---|---|---|---|---|
| **M1** | Repo Scaffolding, Tooling & Initial Handoff System | `.gitattributes` (LF), `.gitignore`, `docs/.gitkeep`, `supabase/migrations/.gitkeep`, independent `backend/`, `dashboard/`, `mobile/` scaffolds with `package-lock.json`, strict TS, ESLint, `.env.example`, `README.md`, 9 root handoff files | None | `npm install`, `typecheck`, `lint`, `build`/`export:web`, `test` pass in all 3 subprojects; git hygiene & LF checks pass | `REQ-R1-01`, `REQ-R1-02`, `REQ-R1-03`, `REQ-R1-04`, `REQ-R1-05`, `REQ-R1-06`, `REQ-R5-01` |
| **M2** | Supabase Schema, RLS, Storage & Seed Script | `supabase/config.toml`, `supabase/migrations/*.sql` (5 tables, constraints, triggers, atomic PG functions, RLS, `avatars` & `exports` private buckets), `supabase/seed/seed.ts` (removes `supabase/migrations/.gitkeep` when adding `0001_initial_schema.sql`) | M1 | SQL syntax/constraint/RLS audit passes; idempotent seed script typechecks/lints; live execution documented if Docker/credentials available or `BLOCKED` | `REQ-R2-01`..`REQ-R2-09`, `REQ-R5-05` |
| **M3** | Backend REST API & Business Logic | Complete Fastify + TS + Zod API (`auth`, `shifts`, `time-entries`, `breaks`, `reports`, `employees`, `break-rules`, `dashboard`, `profile`), `Africa/Cairo` engine, `SupabaseRepo` + `MemoryRepo`, Swagger `/docs`, rate limiting, CSV export + Storage | M1 | `typecheck`, `lint`, `build`, and comprehensive `app.inject()` Vitest suite pass | `REQ-R3-01`..`REQ-R3-16`, `REQ-R5-04` |
| **M4** | Admin Web Dashboard | Admin/manager-only Login, responsive sidebar, Overview KPIs, Time Entries (filter, paginate, correct, approve), Shift Planner weekly grid CRUD/cancel, Reports & CSV export | M1 | `typecheck`, `lint`, `build`, and Vitest + RTL tests pass | `REQ-R4-08`..`REQ-R4-12`, `REQ-R5-06` |
| **M5** | Employee Mobile App | SecureStore JWT persistence & expiry logout, Login/Register/Forgot Password, 4 bottom tabs (`Clock`, `Shifts`, `History`, `Profile`), break timer & rules, avatar upload | M1 | `typecheck`, `lint`, Jest + RNTL tests, and `npx expo export --platform web` pass | `REQ-R4-01`..`REQ-R4-07`, `REQ-R5-06`, `REQ-R5-07` |
| **M6** | Documentation, Deliverables & Optional Bonus | Complete root/subproject `README.md`, `docs/*` (`API_REFERENCE`, `DATABASE_SCHEMA`, `BUSINESS_RULES`, `DEPLOYMENT`, `MANUAL_TESTING_CHECKLIST`, video scripts, `SUBMISSION_CHECKLIST`), optional bonus features only after mandatory gates pass | M2, M3, M4, M5 | All docs complete without fabricated links; bonus features verified if attempted | `REQ-R4-13`, `REQ-R5-01`..`REQ-R5-03` |
| **E2E** | Parallel Opaque-Box E2E Track | Independent `e2e/` suite covering Tiers 1–4 across all features + `TEST_INFRA.md` + `TEST_READY.md` | M1 (contracts) | All Tier 1–4 opaque-box tests runnable against backend/apps | `REQ-R5-08` |
| **M7** | Final E2E Pass & Tier-5 Hardening | Pass 100% of E2E `TEST_READY.md` (Tiers 1–4), execute Tier-5 adversarial hardening, final authoritative sync of all 9 root handoff `.md` files | M6, E2E | All automated checks green; all 9 root handoff files truthfully synced | `REQ-R1-03`..`REQ-R1-05`, `REQ-R5-08` |

---

## Windows & Expo Architectural Rules

1. **Independent `npm` Subprojects**: Each of `backend/`, `dashboard/`, and `mobile/` maintains its own `package.json` and committed `package-lock.json`. Do NOT use pnpm workspaces or hoisted symlinked `node_modules`, because Windows `core.symlinks=false` and `LongPathsEnabled=0` break Metro module resolution.
2. **Pure-JS / Zero-Native-Addon Policy**: Use Node built-in `crypto`, `jose`, pure-TS packages, and Tailwind CSS v3 (`tailwindcss@^3.4.19`) to avoid `node-gyp` C++ compilation or Rust native binary issues.
3. **Reserved Local Ports**: Backend `3001`, Dashboard `5173`, Mobile Expo Metro `8081`.
4. **Line Endings & PowerShell 5.1**: `.gitattributes` enforces LF (`\n`) for `*.sql` and `*.sh`. In PowerShell 5.1, chain commands with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }` rather than `&&`.
5. **Migration Placeholder Handoff**: M1 creates `supabase/migrations/.gitkeep` so Git tracks the empty directory. **M2 MUST remove `supabase/migrations/.gitkeep` when adding `0001_initial_schema.sql`** so Supabase CLI migration numbering stays clean.

---

## Interface Contract Summary

- **JSON Error Envelope**: `{ "statusCode": number, "error": string, "message": string }`
- **Pagination Envelope**: `{ "data": T[], "pagination": { "page": number, "limit": number, "total": number, "totalPages": number } }`
- **Timestamps & Timezone**: UTC ISO-8601 over the wire and in PostgreSQL; business day/week/month boundaries evaluated in `Africa/Cairo`.
- **Roles**: `'employee' | 'admin' | 'manager'` (public registration always creates `'employee'`).
- **Storage Buckets**: Private `avatars` (`<user_id>/avatar.<ext>`, PNG/JPEG/WebP <= 2MB) and private `exports` (`exports/<timestamp>_<period>.csv`).
