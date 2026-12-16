-- 0001_initial_schema.sql
-- Core schema, constraints, indexes, triggers, and atomic functions for Time Tracker

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. profiles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  role TEXT NOT NULL DEFAULT 'employee' CHECK (role IN ('employee', 'admin', 'manager')),
  weekly_target_hours NUMERIC(5, 2) NOT NULL DEFAULT 40.00 CHECK (weekly_target_hours > 0 AND weekly_target_hours <= 168),
  avatar_path TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);

-- Safe signup trigger: always creates an 'employee' profile regardless of client metadata
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name TEXT;
BEGIN
  v_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data ->> 'name'), ''),
    split_part(COALESCE(NEW.email, 'employee@local'), '@', 1)
  );

  INSERT INTO public.profiles (id, email, name, role, weekly_target_hours)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    v_name,
    'employee',
    40.00
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Anti-elevation trigger: non-service-role users cannot change role or weekly_target_hours
CREATE OR REPLACE FUNCTION public.prevent_profile_role_elevation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_caller_role TEXT;
BEGIN
  IF v_jwt_role = 'service_role' OR current_user IN ('postgres', 'supabase_admin') THEN
    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

  IF v_caller_role IS DISTINCT FROM 'admin' AND v_caller_role IS DISTINCT FROM 'manager' THEN
    IF OLD.role IS DISTINCT FROM NEW.role THEN
      RAISE EXCEPTION 'Employees cannot modify their own role';
    END IF;
    IF OLD.weekly_target_hours IS DISTINCT FROM NEW.weekly_target_hours THEN
      RAISE EXCEPTION 'Employees cannot modify their own weekly target hours';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_role_elevation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_role_elevation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_role_elevation();

-- ---------------------------------------------------------------------------
-- 2. shifts
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  planned_start TIMESTAMPTZ NOT NULL,
  planned_end TIMESTAMPTZ NOT NULL,
  location TEXT NOT NULL CHECK (length(btrim(location)) > 0),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_shifts_chronological CHECK (planned_end > planned_start)
);

CREATE INDEX IF NOT EXISTS idx_shifts_user_start ON public.shifts(user_id, planned_start);
CREATE INDEX IF NOT EXISTS idx_shifts_status_start ON public.shifts(status, planned_start);

-- ---------------------------------------------------------------------------
-- 3. time_entries
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.time_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  shift_id UUID NULL REFERENCES public.shifts(id) ON DELETE SET NULL,
  clock_in TIMESTAMPTZ NOT NULL,
  clock_out TIMESTAMPTZ NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'corrected')),
  corrected_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  correction_note TEXT NULL,
  corrected_at TIMESTAMPTZ NULL,
  approved_by UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_time_entries_chronological CHECK (clock_out IS NULL OR clock_out >= clock_in),
  CONSTRAINT chk_time_entries_correction_note CHECK (
    status <> 'corrected' OR (correction_note IS NOT NULL AND length(btrim(correction_note)) > 0)
  )
);

-- Enforce at most ONE open time entry per employee at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_time_entries_one_open_per_user
  ON public.time_entries(user_id)
  WHERE clock_out IS NULL;

CREATE INDEX IF NOT EXISTS idx_time_entries_user_clock_in ON public.time_entries(user_id, clock_in DESC);
CREATE INDEX IF NOT EXISTS idx_time_entries_status_clock_in ON public.time_entries(status, clock_in DESC);

-- ---------------------------------------------------------------------------
-- 4. breaks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.breaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  time_entry_id UUID NOT NULL REFERENCES public.time_entries(id) ON DELETE CASCADE,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_breaks_chronological CHECK (end_at IS NULL OR end_at >= start_at)
);

-- Enforce at most ONE active break per time entry at the database level
CREATE UNIQUE INDEX IF NOT EXISTS idx_breaks_one_active_per_entry
  ON public.breaks(time_entry_id)
  WHERE end_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_breaks_entry_start ON public.breaks(time_entry_id, start_at);

-- ---------------------------------------------------------------------------
-- 5. break_rules
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.break_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  min_work_minutes INTEGER NOT NULL CHECK (min_work_minutes > 0),
  required_break_minutes INTEGER NOT NULL CHECK (required_break_minutes >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed the mandatory 6-hour / 30-minute break rule idempotently
INSERT INTO public.break_rules (id, min_work_minutes, required_break_minutes, is_active)
VALUES ('00000000-0000-0000-0000-000000000001', 360, 30, true)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Integrity Triggers
-- ---------------------------------------------------------------------------

-- Prevent clocking out while an active break exists; prevent approving open entries
CREATE OR REPLACE FUNCTION public.validate_time_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_active_break_count INTEGER;
BEGIN
  IF OLD.clock_out IS NULL AND NEW.clock_out IS NOT NULL THEN
    SELECT COUNT(*) INTO v_active_break_count
    FROM public.breaks
    WHERE time_entry_id = NEW.id AND end_at IS NULL;

    IF v_active_break_count > 0 THEN
      RAISE EXCEPTION 'Cannot clock out while an active break is in progress';
    END IF;
  END IF;

  IF NEW.status = 'approved' AND NEW.clock_out IS NULL THEN
    RAISE EXCEPTION 'Cannot approve an open time entry';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_time_entry_mutation ON public.time_entries;
CREATE TRIGGER trg_validate_time_entry_mutation
  BEFORE UPDATE ON public.time_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_time_entry_mutation();

-- Prevent invalid, closed-entry, or overlapping breaks
CREATE OR REPLACE FUNCTION public.validate_break_interval()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_clock_in TIMESTAMPTZ;
  v_clock_out TIMESTAMPTZ;
  v_overlap_count INTEGER;
BEGIN
  SELECT clock_in, clock_out INTO v_clock_in, v_clock_out
  FROM public.time_entries
  WHERE id = NEW.time_entry_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent time entry not found';
  END IF;

  IF TG_OP = 'INSERT' AND v_clock_out IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot start a break on a closed time entry';
  END IF;

  IF NEW.start_at < v_clock_in THEN
    RAISE EXCEPTION 'Break start cannot precede clock_in';
  END IF;

  IF v_clock_out IS NOT NULL AND NEW.end_at IS NOT NULL AND NEW.end_at > v_clock_out THEN
    RAISE EXCEPTION 'Break end cannot exceed clock_out';
  END IF;

  SELECT COUNT(*) INTO v_overlap_count
  FROM public.breaks b
  WHERE b.time_entry_id = NEW.time_entry_id
    AND b.id <> NEW.id
    AND (
      (b.end_at IS NULL AND (NEW.end_at IS NULL OR NEW.end_at > b.start_at))
      OR (NEW.end_at IS NULL AND b.end_at IS NOT NULL AND NEW.start_at < b.end_at)
      OR (b.end_at IS NOT NULL AND NEW.end_at IS NOT NULL AND NEW.start_at < b.end_at AND NEW.end_at > b.start_at)
    );

  IF v_overlap_count > 0 THEN
    RAISE EXCEPTION 'Break interval overlaps with an existing break';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_break_interval ON public.breaks;
CREATE TRIGGER trg_validate_break_interval
  BEFORE INSERT OR UPDATE ON public.breaks
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_break_interval();

-- ---------------------------------------------------------------------------
-- Atomic PostgreSQL Helper Functions
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.clock_in_atomic(
  p_user_id UUID,
  p_shift_id UUID DEFAULT NULL,
  p_clock_in TIMESTAMPTZ DEFAULT now()
)
RETURNS public.time_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.time_entries;
BEGIN
  INSERT INTO public.time_entries (user_id, shift_id, clock_in, status)
  VALUES (p_user_id, p_shift_id, p_clock_in, 'pending')
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.clock_out_atomic(
  p_user_id UUID,
  p_clock_out TIMESTAMPTZ DEFAULT now()
)
RETURNS public.time_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.time_entries;
BEGIN
  UPDATE public.time_entries
  SET clock_out = p_clock_out,
      updated_at = now()
  WHERE user_id = p_user_id
    AND clock_out IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No open time entry found for user';
  END IF;

  RETURN v_row;
END;
$$;
