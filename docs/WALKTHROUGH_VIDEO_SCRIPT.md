# Video 1 — Complete Application Walkthrough Script (4–5 Minutes)

- **Format**: MP4 screen recording with English voice-over (no slides).
- **Duration**: 4:00 – 5:00 minutes.
- **Upload Link**: `[PENDING]`

## Timeline & Talking Points

### 0:00 – 0:20 | Introduction & Architecture
- Show the repository root (`mobile/`, `backend/`, `dashboard/`, `supabase/`).
- Explain: "Hi, I'm [Name], and this is my submission for the OrderKing Egypt Full-Stack Time Tracker challenge. The system connects an Expo React Native employee app, a Fastify TypeScript REST API, and a React + Vite + Tailwind admin dashboard backed by Supabase PostgreSQL, Auth, and private Storage."

### 0:20 – 1:50 | Employee Mobile App Flow
- Open the mobile app and sign in as an employee.
- Point out the 4 protected tabs (`Clock`, `Shifts`, `History`, `Profile`).
- On **Clock**: tap **Clock In**, show the server-anchored timer, reload the app to prove timer restoration, tap **Start Break**, show the break timer and clock-out guard, tap **End Break**, and tap **Clock Out**.
- Briefly show **Shifts** (today/upcoming/cancelled badges), **History** (daily/weekly + pagination + status badges), and **Profile** (read-only role/target hours + avatar upload).

### 1:50 – 3:30 | Admin Web Dashboard Flow
- Open `http://localhost:5173` and sign in as an administrator.
- Show **Overview** KPI cards (`Clocked In Now`, `Working Hours This Week`, `Overtime`, `Late Arrivals Today`) and the Planned vs Actual chart.
- Open **Time Entries**, filter by employee/status, locate the newly created entry, open **Correct** (showing mandatory correction note validation), save, and click **Approve**.
- Open **Shift Planner** (weekly grid, prev/next week, create/cancel shift).
- Open **Reports** (Weekly view), click **Export CSV**, and open the downloaded CSV.

### 3:30 – 4:30 | Code Structure & Key Technical Decision
- Open `backend/src/lib/metrics.ts` and `supabase/migrations/0001_initial_schema.sql`.
- Explain the technical decision: "All timestamps are persisted in UTC, while day/week/month boundaries and shift matching are evaluated in `Africa/Cairo`. To guarantee data integrity under concurrent requests, PostgreSQL partial unique indexes enforce at most one open time entry per user and one active break per entry, paired with atomic repository operations."

### 4:30 – 4:50 | Wrap-Up
- Summarize that all three apps, TypeScript/ESLint checks, and automated tests are passing and documented.
