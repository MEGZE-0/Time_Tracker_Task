# Time Tracker Mobile App (`mobile/`)

Expo SDK 58, React Native, and TypeScript employee app for OrderKing Egypt Time Tracker.

## Setup

1. Copy `.env.example` to `.env` and configure `EXPO_PUBLIC_API_URL` to point to the Fastify backend.
2. Install dependencies with Node.js 22 LTS (22.13 or newer):
   ```bash
   npm ci
   ```

## Test on an iPhone with Expo Go

Install the current Expo Go from the App Store and sign in with the same Expo account used on the PC. To use the production API, run these commands from `mobile/` in PowerShell:

```powershell
$env:EXPO_PUBLIC_API_URL = 'https://time-tracker-production-api.vercel.app'
npx expo start --go --tunnel
```

Scan the terminal QR code with the iPhone camera, then open the link in Expo Go. Keep Metro running while testing. Sign in with the pre-confirmed employee test account.

## Offline attendance

Sign in while online once. The clock saves each clock-in, clock-out, and break action to this phone before sending it. You can close and reopen the app while offline. Pending actions retry when the app returns to the foreground and periodically while it is open. Use **Sync now** to retry immediately. Synced entries retain their recorded device times and appear as pending for admin review.

Shifts and history can show previously loaded pages offline. First sign-in and new history or shift pages need a connection. If attendance was changed on another device and an action conflicts, the clock keeps the saved action and shows the sync error.

## Scripts

- `npm start` — Start Expo Metro bundler on port `8081`
- `npm run android` — Launch Android target via Expo on port `8081`
- `npm run ios` — Launch iOS target via Expo on port `8081`
- `npm run web` — Launch Expo Web on port `8081`
- `npm run export:web` — Export static web bundle (`npx expo export --platform web`)
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — Run ESLint (`eslint .`)
- `npm test` — Run Jest + React Native Testing Library tests (`jest`)
