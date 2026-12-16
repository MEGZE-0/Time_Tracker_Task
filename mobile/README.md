# Time Tracker Mobile App (`mobile/`)

Expo SDK 52 + React Native + TypeScript employee mobile application for the OrderKing Egypt Full-Stack Time Tracker.

## Setup

1. Copy `.env.example` to `.env` and configure `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
2. Install dependencies:
   ```bash
   npm install
   ```

## Scripts

- `npm start` — Start Expo Metro bundler on port `8081`
- `npm run android` — Launch Android target via Expo on port `8081`
- `npm run ios` — Launch iOS target via Expo on port `8081`
- `npm run web` — Launch Expo Web on port `8081`
- `npm run export:web` — Export static web bundle (`npx expo export --platform web`)
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — Run ESLint (`eslint .`)
- `npm test` — Run Jest + React Native Testing Library tests (`jest`)

*Full Auth/SecureStore session flow and Clock, Shifts, History, and Profile tabs are scheduled for Milestone M5.*
