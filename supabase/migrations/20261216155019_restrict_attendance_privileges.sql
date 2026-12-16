-- Keep privileged attendance functions callable only by the backend role.
REVOKE EXECUTE ON FUNCTION public.clock_in_atomic(uuid, uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.clock_out_atomic(uuid, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clock_in_atomic(uuid, uuid, timestamptz),
  public.clock_out_atomic(uuid, timestamptz) TO service_role;

-- Run profile checks as the caller so current_user identifies the caller role.
CREATE OR REPLACE FUNCTION public.prevent_profile_role_elevation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_caller_role TEXT;
BEGIN
  IF current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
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

-- New projects may not grant access to newly created tables automatically.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.profiles, public.shifts,
  public.time_entries, public.breaks, public.break_rules TO service_role;
GRANT SELECT ON TABLE public.profiles, public.shifts, public.time_entries,
  public.breaks, public.break_rules TO authenticated;
