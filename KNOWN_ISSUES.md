# Known Issues & Environment Blockers

| ID | Category | Severity | Description | Resolution / Status |
|---|---|---|---|---|
| `KI-001` | Environment | Live verification pending for this branch | The local backend and E2E suites use `MemoryRepo`. Live PostgreSQL, RLS, and Storage checks require a Supabase environment. | The repo has five migrations: initial schema, RLS and Storage, attendance privilege restrictions, attendance Realtime publication, and offline attendance sync. All five were applied in the earlier production rollout. This branch did not rerun the newer migrations against a real PostgreSQL instance or repeat the full live checklist (`docs/MANUAL_TESTING_CHECKLIST.md`). |
| `KI-002` | Environment | Blocker (Native Emulator) | `adb` / Android Studio / `ANDROID_HOME` and iOS Simulator are unavailable on this Windows host. | Mobile app verified via `tsc --noEmit`, ESLint, Jest + RNTL, and `npx expo export --platform web`. |
| `KI-003` | Optional Feature | Low | Bonus B (Expo local shift/break notifications) was not implemented; Bonus A (Realtime) and Bonus C (Dark/Light themes) were implemented. | Documented honestly in `README.md`. |
| `KI-004` | Lint Warning | Low | `dashboard/` ESLint reports 3 `react-refresh/only-export-components` warnings in `Toast.tsx`, `AuthContext.tsx`, and `ThemeContext.tsx` (0 errors). | Non-blocking; can be silenced by splitting hook exports into separate files if desired. |
