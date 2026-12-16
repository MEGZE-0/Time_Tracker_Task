# Deployment & Local Connectivity Guide

## 1. Supabase Setup
1. Create a Supabase project (or start local Supabase with `supabase start` if Docker Desktop is available).
2. Apply migrations in order:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_storage.sql`
3. Run the idempotent seed script from `backend/`:
   ```bash
   npx tsx ../supabase/seed/seed.ts
   ```

## 2. Environment Variables
Copy `.env.example` to `.env` in each subproject (`backend/`, `dashboard/`, `mobile/`):
- **Backend (`backend/.env`)**: Set `STORAGE_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `CORS_ALLOWED_ORIGINS`, `BUSINESS_TIMEZONE=Africa/Cairo`.
- **Dashboard (`dashboard/.env`)**: Set `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- **Mobile (`mobile/.env`)**: Set `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.

## 3. Local Connectivity Notes
- **Web Dashboard**: `http://localhost:5173` -> Backend `http://localhost:3001`.
- **Android Emulator**: Set `EXPO_PUBLIC_API_URL=http://10.0.2.2:3001`.
- **iOS Simulator**: Set `EXPO_PUBLIC_API_URL=http://localhost:3001`.
- **Physical Mobile Device**: Set `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:3001` and include `http://<YOUR_LAN_IP>:8081` in `CORS_ALLOWED_ORIGINS` if using Expo web.
