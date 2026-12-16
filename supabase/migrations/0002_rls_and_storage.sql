-- 0002_rls_and_storage.sql
-- Row Level Security policies and private Supabase Storage buckets

-- Helper to read verified application role from profiles using auth.uid()
-- Never relies on client-editable user_metadata
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_app_role() IN ('admin', 'manager'), false);
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS on all application tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.break_rules ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- profiles RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS profiles_select_own_or_admin ON public.profiles;
CREATE POLICY profiles_select_own_or_admin
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin_or_manager());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_admin_update ON public.profiles;
CREATE POLICY profiles_admin_update
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

-- ---------------------------------------------------------------------------
-- shifts RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS shifts_select_own_or_admin ON public.shifts;
CREATE POLICY shifts_select_own_or_admin
  ON public.shifts FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin_or_manager());

DROP POLICY IF EXISTS shifts_admin_insert ON public.shifts;
CREATE POLICY shifts_admin_insert
  ON public.shifts FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin_or_manager());

DROP POLICY IF EXISTS shifts_admin_update ON public.shifts;
CREATE POLICY shifts_admin_update
  ON public.shifts FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

-- ---------------------------------------------------------------------------
-- time_entries RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS time_entries_select_own_or_admin ON public.time_entries;
CREATE POLICY time_entries_select_own_or_admin
  ON public.time_entries FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin_or_manager());

DROP POLICY IF EXISTS time_entries_employee_insert ON public.time_entries;
CREATE POLICY time_entries_employee_insert
  ON public.time_entries FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND corrected_by IS NULL
    AND approved_by IS NULL
  );

DROP POLICY IF EXISTS time_entries_employee_clock_out ON public.time_entries;
CREATE POLICY time_entries_employee_clock_out
  ON public.time_entries FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND clock_out IS NULL)
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND corrected_by IS NULL
    AND approved_by IS NULL
  );

DROP POLICY IF EXISTS time_entries_admin_update ON public.time_entries;
CREATE POLICY time_entries_admin_update
  ON public.time_entries FOR UPDATE
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

-- ---------------------------------------------------------------------------
-- breaks RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS breaks_select_own_or_admin ON public.breaks;
CREATE POLICY breaks_select_own_or_admin
  ON public.breaks FOR SELECT
  TO authenticated
  USING (
    public.is_admin_or_manager()
    OR EXISTS (
      SELECT 1 FROM public.time_entries te
      WHERE te.id = breaks.time_entry_id AND te.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS breaks_employee_insert ON public.breaks;
CREATE POLICY breaks_employee_insert
  ON public.breaks FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.time_entries te
      WHERE te.id = breaks.time_entry_id
        AND te.user_id = auth.uid()
        AND te.clock_out IS NULL
    )
  );

DROP POLICY IF EXISTS breaks_employee_update ON public.breaks;
CREATE POLICY breaks_employee_update
  ON public.breaks FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.time_entries te
      WHERE te.id = breaks.time_entry_id
        AND te.user_id = auth.uid()
        AND te.clock_out IS NULL
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.time_entries te
      WHERE te.id = breaks.time_entry_id
        AND te.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------------------
-- break_rules RLS
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS break_rules_select_authenticated ON public.break_rules;
CREATE POLICY break_rules_select_authenticated
  ON public.break_rules FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS break_rules_admin_manage ON public.break_rules;
CREATE POLICY break_rules_admin_manage
  ON public.break_rules FOR ALL
  TO authenticated
  USING (public.is_admin_or_manager())
  WITH CHECK (public.is_admin_or_manager());

-- ---------------------------------------------------------------------------
-- Private Storage Buckets: avatars & exports
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  false,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'exports',
  'exports',
  false,
  10485760,
  ARRAY['text/csv', 'text/plain']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Storage RLS for avatars: users can manage files under <auth.uid()>/...
DROP POLICY IF EXISTS avatars_select_own_or_admin ON storage.objects;
CREATE POLICY avatars_select_own_or_admin
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.is_admin_or_manager()
    )
  );

DROP POLICY IF EXISTS avatars_insert_own ON storage.objects;
CREATE POLICY avatars_insert_own
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS avatars_update_own ON storage.objects;
CREATE POLICY avatars_update_own
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS avatars_delete_own ON storage.objects;
CREATE POLICY avatars_delete_own
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Storage RLS for exports: strictly admin/manager only
DROP POLICY IF EXISTS exports_admin_all ON storage.objects;
CREATE POLICY exports_admin_all
  ON storage.objects FOR ALL
  TO authenticated
  USING (bucket_id = 'exports' AND public.current_app_role() IN ('admin', 'manager'))
  WITH CHECK (bucket_id = 'exports' AND public.current_app_role() IN ('admin', 'manager'));
