# Time Tracker Admin Dashboard (`dashboard/`)

React + Vite + TypeScript + Tailwind CSS administrative dashboard for the OrderKing Egypt Full-Stack Time Tracker.

## Setup

1. Copy `.env.example` to `.env` and configure `VITE_API_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
2. Install dependencies:
   ```bash
   npm install
   ```

## Scripts

- `npm run dev` — Start Vite dev server on port `5173`
- `npm run build` — Build production bundle to `dist/`
- `npm run preview` — Preview production build on port `4173`
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — Run ESLint (`eslint .`)
- `npm test` — Run Vitest + React Testing Library suite (`vitest run`)

## Available features

- Admin and manager sign-in uses the Fastify API. The public password recovery page completes recovery sessions issued by Supabase.
- **Overview** shows attendance KPIs and refreshes when attendance changes arrive through Supabase Realtime, if configured.
- **Time Entries** supports employee, date, and status filters, corrections with a note, and approval.
- **Shift Planner** supports viewing, creating, editing, and cancelling shifts.
- **Reports** shows attendance summaries and downloads CSV exports.

Set `VITE_API_URL` to the Fastify API. The Supabase URL and publishable key are used for Realtime. Run `npm test` for the dashboard tests and `npx tsc --noEmit` to check types.
