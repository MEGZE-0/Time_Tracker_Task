# Time Tracker Opaque-Box E2E Test Suite (`e2e/`)

Independent `npm` + TypeScript + Vitest opaque-box E2E test suite for the Full-Stack Time Tracker system (`PROJECT.md § Interface Contracts`). Zero runtime dependencies and zero static imports from `backend/`, `dashboard/`, `mobile/`, or `supabase/`.

## Dual Execution Modes

1. **Auto-Boot Memory Mode (default when `E2E_BASE_URL` is unset/blank)**:
   - Resolves `../backend/src/app.ts` relative to `e2e/` and dynamically imports it via `pathToFileURL`.
   - Boots `buildApp({ mode: 'memory' })` (with `STORAGE_MODE=memory`) on `127.0.0.1:0` per test suite and verifies `GET /health` returns `200`.
   - If `E2E_BASE_URL` is unset and `../backend/src/app.ts` does not exist, throws a descriptive diagnostic error (no fake server fallback).

2. **External Server Mode (`E2E_BASE_URL` set)**:
   - Connects directly via HTTP `fetch` to the configured server (e.g. `http://127.0.0.1:3001` backed by Supabase or memory repository) after probing `GET /health`.

## Environment Variables

Copy `.env.example` to `.env` if overriding defaults (or set in shell environment; `process.env` takes precedence over `e2e/.env`):

- `E2E_BASE_URL`: Target server base URL (blank = auto-boot memory mode)
- `BUSINESS_TIMEZONE`: Business timezone (default: `Africa/Cairo`)
- `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`: Local dev/seed admin credentials (non-production)
- `E2E_MANAGER_EMAIL` / `E2E_MANAGER_PASSWORD`: Local dev/seed manager credentials (non-production)
- `E2E_EMPLOYEE_EMAIL` / `E2E_EMPLOYEE_PASSWORD`: Local dev/seed employee credentials (non-production)
- `E2E_EXPIRED_JWT`: Optional pre-expired JWT string for auth expiry tests
- `E2E_REQUEST_TIMEOUT_MS`: Per-request HTTP timeout in ms (default: `15000`)

## Scripts

- `npm run verify:suite`: Typecheck (`tsc --noEmit`), lint (`eslint .`), and run harness self-tests (`tests/self`)
- `npm run typecheck`: Run strict TypeScript check
- `npm run lint`: Run ESLint
- `npm run test:self`: Run `tests/self`
- `npm test`: Run all E2E tests (`vitest run`)
- `npm run test:tier1` .. `npm run test:tier4`: Run individual test tiers

## PowerShell Usage

In Windows PowerShell 5.1, `&&` is not supported at the command prompt; use `;` with `$LASTEXITCODE` checks when chaining CLI commands:

```powershell
Set-Location e:\Time_Tracker_Task\e2e
npm install; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run verify:suite; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```
