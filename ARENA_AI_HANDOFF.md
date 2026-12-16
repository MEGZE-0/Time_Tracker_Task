# Arena AI Technical Handoff — OrderKing Time Tracker

1. **Original Project Objective**: Build a submission-ready Full-Stack Time Tracker for OrderKing Egypt consisting of an Expo/React Native employee mobile app, a Fastify/TypeScript/Zod REST API backend, and a React/Vite/Tailwind admin dashboard backed by Supabase PostgreSQL, Auth, and Storage.
2. **Repository Structure**:
   - `backend/` — Fastify 5 + TS + Zod REST API (`src/app.ts`, `src/routes/*`, `src/repositories/*`, `src/lib/*`, `tests/*`)
   - `dashboard/` — React 19 + Vite 8 + Tailwind 3 Admin Portal (`src/pages/*`, `src/context/*`, `src/lib/*`, `tests/*`)
   - `mobile/` — Expo SDK 52 + React Native 0.76.9 Employee App (`src/screens/*`, `src/context/*`, `src/lib/*`, `tests/*`)
   - `supabase/` — `config.toml`, `migrations/0001_initial_schema.sql`, `migrations/0002_rls_and_storage.sql`, `seed/seed.ts`
   - `docs/` — `API_REFERENCE.md`, `DATABASE_SCHEMA.md`, `BUSINESS_RULES.md`, `DEPLOYMENT.md`, `MANUAL_TESTING_CHECKLIST.md`, `WALKTHROUGH_VIDEO_SCRIPT.md`, `STRENGTH_SHOWCASE_SCRIPT.md`, `SUBMISSION_CHECKLIST.md`
   - `e2e/` — Independent opaque-box test suite (112 tests across Tiers 1–4 + self-tests)
3. **Technology Stack**: Node.js 22+, TypeScript 5.9, Fastify 5.12, Zod 3.25, Supabase JS 2.120, React 19.3, Vite 8.4.4, Tailwind CSS 3.4.19, Expo ~52.0.49, React Native 0.76.9, Vitest 4.1.12, Jest 29.7.
4. **Completed & Verified Features**:
   - All 50 automated/code requirements (`REQ-R1-01`..`REQ-R4-12`, `REQ-R5-01`..`REQ-R5-04`, `REQ-R5-06`, `REQ-R5-08`) are **VERIFIED**.
   - Bonus A (Supabase Realtime attendance on Dashboard Overview) & Bonus C (Dark/Light themes on Dashboard & Mobile) are **IMPLEMENTED**.
5. **Blocked / Manual Items**:
   - `REQ-R5-05` (`KI-001`): Live Supabase DB/RLS/Storage & 12-step live E2E blocked by missing Docker Desktop / remote Supabase credentials.
   - `REQ-R5-07` (`KI-002`): Interactive Android/iOS emulator run blocked by missing `adb`/Android SDK/Xcode on Windows host.
   - Manual submission videos (`WALKTHROUGH_VIDEO_SCRIPT.md`, `STRENGTH_SHOWCASE_SCRIPT.md`) pending applicant recording & upload.
6. **Exact Verification Results**:
   - `backend`: `typecheck`, `lint`, `build`, `vitest run` (4 files, 8/8 passed) — exit `0`.
   - `dashboard`: `typecheck`, `lint` (0 errors, 3 react-refresh warnings), `vite build`, `vitest run` (1 file, 2/2 passed) — exit `0`.
   - `mobile`: `typecheck`, `lint`, `jest` (1 file, 2/2 passed), `npx expo export --platform web` (480 modules) — exit `0`.
   - `e2e`: `vitest run` (11 files, 112/112 passed) — exit `0`.
7. **Missing Environment Variables (Names Only)**:
   - `backend/.env`: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET` (only required when `STORAGE_MODE=supabase`).
   - `dashboard/.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
   - `mobile/.env`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
8. **Setup & Run Commands**: See root `README.md`.
9. **Next Steps for Arena AI / Applicant**:
   - Supply Supabase `.env` credentials (or start Docker + `supabase start`), apply `0001` & `0002` migrations, run `npx tsx ../supabase/seed/seed.ts` from `backend/`, and execute `docs/MANUAL_TESTING_CHECKLIST.md`.
   - Record both MP4 videos using `docs/WALKTHROUGH_VIDEO_SCRIPT.md` and `docs/STRENGTH_SHOWCASE_SCRIPT.md` and update `README.md`.
