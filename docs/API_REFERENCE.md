# API Reference — OrderKing Time Tracker

Base URL (local development): `http://localhost:3001`
Interactive OpenAPI / Swagger UI: `http://localhost:3001/docs`

All error responses use the standard envelope:
```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Clear explanation of the problem."
}
```

## Authentication & Profile

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Health check (`status`, `timestamp`, `timezone`, `mode`) |
| `POST` | `/auth/register` | Public (Rate-limited) | Register employee account (`name`, `email`, `password`). Always assigns `role: "employee"`. |
| `POST` | `/auth/login` | Public (Rate-limited) | Authenticate with email/password; returns `{ accessToken, refreshToken, expiresAt, user }`. |
| `POST` | `/auth/forgot-password` | Public (Rate-limited) | Trigger Supabase password-reset email (anti-enumeration 200 response). |
| `GET` | `/auth/me` | Bearer JWT | Return authenticated user's profile and role. |
| `POST` | `/profile/avatar` | Bearer JWT | Upload avatar (`multipart/form-data`, PNG/JPEG/WebP <= 2MB) to private `avatars` bucket. |
| `GET` | `/employees` | Admin / Manager | List all employee/staff profiles. |
| `GET` | `/break-rules` | Bearer JWT | List active break compliance rules (including 6h / 30m rule). |

## Shifts

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/shifts/my` | Bearer JWT | Employee's planned shifts (`?from=YYYY-MM-DD&to=YYYY-MM-DD`). |
| `GET` | `/shifts` | Admin / Manager | Paginated shifts (`?employee_id=&week=YYYY-MM-DD&from=&to=&status=&page=&limit=`). |
| `POST` | `/shifts` | Admin / Manager | Create planned shift (`user_id`, `planned_start`, `planned_end`, `location`). |
| `PATCH` | `/shifts/:id` | Admin / Manager | Modify shift times/location or set `status: "cancelled"`. |

## Time Entries & Breaks

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/time-entries/active` | Bearer JWT | Return currently open time entry (with active/completed breaks), or `null`. |
| `POST` | `/time-entries/clock-in` | Bearer JWT | Clock in with server timestamp; links applicable `scheduled` shift in `Africa/Cairo`. |
| `POST` | `/time-entries/clock-out` | Bearer JWT | Clock out; blocked (`409`) if an active break is running; computes metrics & compliance. |
| `POST` | `/time-entries/:id/breaks` | Bearer JWT | Start a break on own open time entry (`409` if break already active). |
| `PATCH` | `/breaks/:id/end` | Bearer JWT | End own running break. |
| `GET` | `/time-entries/my` | Bearer JWT | Paginated time entries for current employee (`?from=&to=&status=&page=&limit=`). |
| `GET` | `/time-entries` | Admin / Manager | Paginated time entries across employees (`?employee_id=&from=&to=&status=&page=&limit=`). |
| `PATCH` | `/time-entries/:id` | Admin / Manager | Correct `clock_in`/`clock_out` with mandatory non-empty `correction_note`; sets `status: "corrected"`. |
| `PATCH` | `/time-entries/:id/approve` | Admin / Manager | Approve a completed entry (`409` if open); preserves `correction_note` and `corrected_by`. |

## Dashboard & Reports

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/dashboard/summary` | Admin / Manager | 4 KPIs (`clocked_in_now`, `working_hours_this_week`, `overtime_hours_this_week`, `late_arrivals_today`), weekly chart, active employees, compliance warnings, recent activity. |
| `GET` | `/reports/summary` | Admin / Manager | Summarized hours, overtime, late arrivals (`?period=day|week|month&date=&from=&to=&employee_id=`). |
| `GET` | `/reports/export` | Admin / Manager | Generate formula-safe CSV, store in private `exports` bucket, return JSON metadata or raw CSV (`?format=csv`). |
| `GET` | `/reports/export/download` | Admin / Manager | Authorized download of a stored CSV export (`?path=exports/...`). |
