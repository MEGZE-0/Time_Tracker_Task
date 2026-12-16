# Test Results Log

## Latest Automated Verification — 2026-12-16

| Subproject | Command | Exit Code | Result Summary |
|---|---|---|---|
| `backend/` | `npx tsc --noEmit` | `0` | Zero TypeScript errors |
| `backend/` | `npm run lint` | `0` | Zero ESLint errors or warnings |
| `backend/` | `npm run build` | `0` | Compiled to `backend/dist/` |
| `backend/` | `npm test` | `0` | **5 test files, 10 / 10 tests passed**. See the test names below. |
| `dashboard/` | `npm run typecheck` | `0` | Zero TypeScript errors |
| `dashboard/` | `npm run lint` | `1` | Existing `react-hooks/set-state-in-effect` error in `PasswordResetPage.tsx` and 3 Fast Refresh warnings |
| `dashboard/` | `npm run build` | `0` | Vite build succeeded |
| `dashboard/` | `npm test` | `0` | 1 test file, **2 / 2 tests passed** (`App.test.tsx`). jsdom logged a navigation diagnostic. |
| `mobile/` | `npx tsc --noEmit` | `0` | Zero TypeScript errors |
| `mobile/` | `npm run lint` | `0` | Zero ESLint errors or warnings |
| `mobile/` | `npm test -- --runInBand` | `0` | 1 test suite, **4 / 4 tests passed** (`App.test.tsx`), including offline rejection and retry coverage |
| `mobile/` | `npx expo export --platform web` | — | Not run in this verification |
| `e2e/` | `npm test` | `1` | **111 / 112 tests passed**. The Windows checkout used CRLF in `.gitattributes`, and the repository hygiene test expects LF. |

### Backend test names

- `attendance.test.ts` — enforces single open entry, concurrent clock-in guard, breaks lifecycle, and isolation.
- `auth.test.ts` — validates registration input and forces role=employee even if client sends role=admin. Handles login success/failure, forgot-password, expired JWT, and admin role guards.
- `calculations_and_admin.test.ts` — computes net working minutes, 6h/30m break compliance, late arrival, overtime, and overnight shifts. Neutralizes CSV spreadsheet formula injection. Supports admin shift CRUD, entry correction (note required), approval, and CSV export.
- `health.test.ts` — allows browser PATCH requests from the mobile web origin. GET /health returns 200 with ok status, ISO timestamp, timezone, and mode. Returns centralized 404 JSON error envelope for unknown routes.
- `offline-attendance.test.ts` — syncs device times in order and safely acknowledges retries.

## Not Yet Executed / Blocked in Local Environment
- **Live Supabase DB / RLS / Storage / 12-step live E2E**: Not rerun on this branch. The backend and E2E runs used memory mode. See `KI-001` for migration history.
- **Interactive Android/iOS Emulator Run**: Blocked (`KI-002`: Android SDK / `adb` and macOS iOS Simulator are not available on this Windows host).
- **Video Recordings**: Manual user deliverable (`docs/WALKTHROUGH_VIDEO_SCRIPT.md`, `docs/STRENGTH_SHOWCASE_SCRIPT.md`).
