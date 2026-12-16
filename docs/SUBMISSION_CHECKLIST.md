# Submission Checklist — OrderKing Egypt Time Tracker

## Code & Automated Checks
- [x] Single Git repository with `mobile/`, `backend/`, `dashboard/`, `supabase/migrations/`, `docs/`
- [x] Strict TypeScript (`tsc --noEmit`), ESLint, and build/export checks passing across all 3 subprojects
- [x] All mandatory REST API endpoints implemented with Zod validation, JWT auth, RBAC, rate limiting, and Swagger `/docs`
- [x] All 4 Mobile tabs (`Clock`, `Shifts`, `History`, `Profile`) + Auth screens (`Login`, `Register`, `Forgot Password`)
- [x] All 5 Dashboard areas (`Login`, `Overview`, `Time Entries`, `Shift Planner`, `Reports`)
- [x] All 9 persistent AI handoff files maintained at repository root
- [x] Both video scripts (`WALKTHROUGH_VIDEO_SCRIPT.md`, `STRENGTH_SHOWCASE_SCRIPT.md`) prepared

## Manual User Actions Required Before Final Submission
1. [ ] Supply real Supabase project credentials in `.env` (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, and `VITE_*` / `EXPO_PUBLIC_*` counterparts) or start local Supabase with Docker Desktop.
2. [ ] Run `0001_initial_schema.sql` and `0002_rls_and_storage.sql` against the live Supabase project and execute `npx tsx ../supabase/seed/seed.ts` from `backend/`.
3. [ ] Execute the 12-step manual E2E checklist (`docs/MANUAL_TESTING_CHECKLIST.md`) against the live Supabase database and capture screenshots if desired.
4. [ ] Record **Video 1 (Walkthrough, 4–5 min MP4)** using `docs/WALKTHROUGH_VIDEO_SCRIPT.md` and upload to Google Drive / Loom / WeTransfer.
5. [ ] Record **Video 2 (Strength Showcase, 2–3 min MP4, no slides)** using `docs/STRENGTH_SHOWCASE_SCRIPT.md` and upload.
6. [ ] Update the pending video/deployment links in root `README.md`.
