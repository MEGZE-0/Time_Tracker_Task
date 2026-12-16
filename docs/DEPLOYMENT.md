# Deployment & Local Connectivity Guide

## 1. Supabase Setup
1. Create a Supabase project (or start local Supabase with `supabase start` if Docker Desktop is available).
2. Apply all migrations in filename order from `supabase/migrations/`.
3. Run the idempotent seed script from `backend/`:
   ```bash
   npx tsx ../supabase/seed/seed.ts
   ```

## 2. Environment Variables
Copy `.env.example` to `.env` in each subproject (`backend/`, `dashboard/`, `mobile/`):
- **Backend (`backend/.env`)**: Set `STORAGE_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` (publishable key), `SUPABASE_SERVICE_ROLE_KEY` (server-only secret key), `CORS_ORIGINS`, and `BUSINESS_TIMEZONE=Africa/Cairo`. For a project with asymmetric signing keys, the API verifies JWTs through the project's JWKS. Set `SUPABASE_JWT_SECRET` only if the project still issues legacy HS256 tokens.
- **Dashboard (`dashboard/.env`)**: Set `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- **Mobile (`mobile/.env`)**: Set `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`.

## 3. Local Connectivity Notes
- **Web Dashboard**: `http://localhost:5173` -> Backend `http://localhost:3001`.
- **Android Emulator**: Set `EXPO_PUBLIC_API_URL=http://10.0.2.2:3001`.
- **iOS Simulator**: Set `EXPO_PUBLIC_API_URL=http://localhost:3001`.
- **Physical Mobile Device on the local network**: Set `EXPO_PUBLIC_API_URL=http://<YOUR_LAN_IP>:3001` and include `http://<YOUR_LAN_IP>:8081` in `CORS_ORIGINS` if using Expo web.

## 4. Installable Preview Builds

Set `EXPO_PUBLIC_API_URL` in the Expo project's `preview` environment to the deployed Fastify API's HTTPS URL. The employee app sends attendance and authentication requests to Fastify, which connects to Supabase. Keep the Supabase server secret in the Fastify environment.

From `mobile/`, sign in to Expo and run `npx eas-cli build --profile preview --platform android` to get an APK installation link. For iPhone, register the test device with `npx eas-cli device:create` and run `npx eas-cli build --profile preview --platform ios` using the Apple Developer team that will sign the build.

## 5. Production Auth Email

Set the Supabase Auth Site URL to the deployed dashboard origin and add that origin's `/reset-password` URL to the redirect allow list. Set `PASSWORD_RESET_REDIRECT_URL` to the same recovery URL on the API. Configure custom SMTP in Supabase before testing sign-up confirmation and password recovery with external email addresses.
