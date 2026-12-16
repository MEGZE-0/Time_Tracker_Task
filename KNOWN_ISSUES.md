# Known Issues & Environment Blockers

| ID | Category | Severity | Description | Resolution / Status |
|---|---|---|---|---|
| `KI-001` | Environment | Blocker (Live DB) | Docker Desktop is not installed on this Windows machine and no remote Supabase project credentials were supplied, so `supabase start` and live PostgreSQL/RLS/Storage execution cannot run here. | SQL migrations (`0001`, `0002`) and `seed.ts` are complete and statically verified; backend & E2E suites run against `MemoryRepo`. Supply `.env` credentials or Docker to run live E2E (`docs/MANUAL_TESTING_CHECKLIST.md`). |
| `KI-002` | Environment | Blocker (Native Emulator) | `adb` / Android Studio / `ANDROID_HOME` and iOS Simulator are unavailable on this Windows host. | Mobile app verified via `tsc --noEmit`, ESLint, Jest + RNTL, and `npx expo export --platform web`. |
| `KI-003` | Optional Feature | Low | Bonus B (Expo local shift/break notifications) was not implemented; Bonus A (Realtime) and Bonus C (Dark/Light themes) were implemented. | Documented honestly in `README.md`. |
| `KI-004` | Lint Warning | Low | `dashboard/` ESLint reports 3 `react-refresh/only-export-components` warnings in `Toast.tsx`, `AuthContext.tsx`, and `ThemeContext.tsx` (0 errors). | Non-blocking; can be silenced by splitting hook exports into separate files if desired. |
