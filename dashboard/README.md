# Time Tracker Admin Dashboard (`dashboard/`)

React + Vite + TypeScript + Tailwind CSS administrative dashboard for the OrderKing Egypt Full-Stack Time Tracker.

## Setup

1. Copy `.env.example` to `.env` and configure `VITE_API_BASE_URL`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY`.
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

*Full admin-only login, Overview KPIs, Time Entries management, Shift Planner, and Reports are scheduled for Milestone M4.*
