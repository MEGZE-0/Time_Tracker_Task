# Database Schema & Security — OrderKing Time Tracker

Migrations live in `supabase/migrations/`:
- `0001_initial_schema.sql` — Tables, foreign keys, indexes, constraints, triggers, and atomic helper functions.
- `0002_rls_and_storage.sql` — Verified-role RLS helper functions, table policies, and private Storage buckets (`avatars`, `exports`).

## Entity Relationship Summary

1. **`profiles`** (`id` PK -> `auth.users(id)` ON DELETE CASCADE)
   - `email` (UNIQUE), `name`, `role` (`employee` | `admin` | `manager`), `weekly_target_hours` (`> 0 AND <= 168`), `avatar_path`, `created_at`, `updated_at`.
   - `on_auth_user_created` trigger automatically creates a profile with `role = 'employee'` (never trusting client metadata).
   - `trg_prevent_profile_role_elevation` blocks non-admin/non-service-role updates to `role` or `weekly_target_hours`.

2. **`shifts`** (`id` PK, `user_id` FK -> `profiles(id)`)
   - `planned_start`, `planned_end` (`CHECK planned_end > planned_start`), `location`, `status` (`scheduled` | `cancelled`).

3. **`time_entries`** (`id` PK, `user_id` FK -> `profiles(id)`, `shift_id` nullable FK -> `shifts(id)`)
   - `clock_in`, `clock_out` (`CHECK clock_out IS NULL OR clock_out >= clock_in`), `status` (`pending` | `approved` | `corrected`), `corrected_by`, `correction_note`, `corrected_at`, `approved_by`, `approved_at`.
   - Partial unique index `idx_time_entries_one_open_per_user` on `(user_id) WHERE clock_out IS NULL` prevents duplicate open entries even under concurrent requests.
   - `trg_validate_time_entry_mutation` blocks clocking out while an active break exists and blocks approving open entries.

4. **`breaks`** (`id` PK, `time_entry_id` FK -> `time_entries(id)` ON DELETE CASCADE)
   - `start_at`, `end_at` (`CHECK end_at IS NULL OR end_at >= start_at`).
   - Partial unique index `idx_breaks_one_active_per_entry` on `(time_entry_id) WHERE end_at IS NULL` prevents simultaneous active breaks.
   - `trg_validate_break_interval` prevents breaks outside parent entry bounds or overlapping existing breaks.

5. **`break_rules`** (`id` PK)
   - `min_work_minutes`, `required_break_minutes`, `is_active`. Seeded with `360` minutes (6h) / `30` minutes.

## Private Storage Buckets

- **`avatars`**: Private bucket, `2MB` max, MIME types `image/png`, `image/jpeg`, `image/webp`. Users can only read/write/delete objects under `<auth.uid()>/...` (admins/managers can read).
- **`exports`**: Private bucket, `10MB` max, MIME types `text/csv`, `text/plain`. Strictly restricted to `admin` and `manager` roles.
