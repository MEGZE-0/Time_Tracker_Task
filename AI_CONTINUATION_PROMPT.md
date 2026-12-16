# AI Continuation Prompt (Ready to Copy)

You are resuming work on the **OrderKing Egypt Full-Stack Time Tracker** repository at `e:\Time_Tracker_Task`.

## Current State Summary
All mandatory implementation milestones (M1–M7) are complete and all automated checks pass:
- `backend/`: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` (8/8 passed) — exit `0`.
- `dashboard/`: `npm run typecheck`, `npm run lint`, `npm run build`, `npm test` (2/2 passed) — exit `0`.
- `mobile/`: `npm run typecheck`, `npm run lint`, `npm test` (2/2 passed), `npx expo export --platform web` — exit `0`.
- `e2e/`: `npm test` (11 files, 112/112 passed) — exit `0`.

## Remaining Blocked / Manual Tasks
1. **Live Supabase Integration (`REQ-R5-05` / `KI-001`)**: Once the user provides Supabase credentials (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`) or starts local Supabase (`supabase start`), apply `supabase/migrations/0001_initial_schema.sql` and `0002_rls_and_storage.sql`, run `cd backend && npx tsx ../supabase/seed/seed.ts`, start all 3 apps (`backend` on `:3001`, `dashboard` on `:5173`, `mobile` on `:8081`), and verify the 12-step live E2E workflow in `docs/MANUAL_TESTING_CHECKLIST.md`.
2. **Native Emulator Verification (`REQ-R5-07` / `KI-002`)**: If an Android/iOS emulator is available, run `cd mobile && npm run android` (or `ios`) and verify Clock, Breaks, Shifts, History, and Profile flows interactively.
3. **Optional Bonus B**: Implement Expo local shift/break notifications if requested after live verification.
4. **Submission Videos**: Assist the user with any final refinements after they record `docs/WALKTHROUGH_VIDEO_SCRIPT.md` and `docs/STRENGTH_SHOWCASE_SCRIPT.md` and update links in `README.md`.

## Preservation Rules
- Inspect `REQUIREMENTS_CHECKLIST.md`, `TEST_RESULTS.md`, and `KNOWN_ISSUES.md` before modifying files.
- Never break the `e2e/` opaque-box contract (`cd e2e && npm test` must remain 112/112 green).
- Never commit `.env` secrets or fabricate live test/video URLs.
