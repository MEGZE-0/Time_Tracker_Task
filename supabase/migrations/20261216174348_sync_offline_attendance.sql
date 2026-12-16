-- Acknowledgement and attendance changes commit together, so retries are safe.
CREATE TABLE public.offline_attendance_actions (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_id uuid NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, action_id)
);
ALTER TABLE public.offline_attendance_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.offline_attendance_actions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.offline_attendance_actions TO service_role;

CREATE FUNCTION public.sync_offline_attendance(
  p_user uuid, p_action uuid, p_kind text, p_entry uuid, p_break uuid,
  p_at timestamptz, p_shift uuid
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_payload jsonb := jsonb_build_array(p_kind, p_entry, p_break, p_at);
  v_existing jsonb;
  v_entry public.time_entries%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Employee not found'; END IF;

  SELECT payload INTO v_existing FROM public.offline_attendance_actions
    WHERE user_id = p_user AND action_id = p_action;
  IF FOUND THEN
    IF v_existing <> v_payload THEN RAISE EXCEPTION 'Offline action ID is already in use'; END IF;
    RETURN;
  END IF;

  IF p_at > now() + interval '5 minutes' THEN RAISE EXCEPTION 'Recorded time is ahead of the server'; END IF;
  IF p_kind = 'clock-in' THEN
    IF EXISTS (SELECT 1 FROM public.time_entries WHERE user_id = p_user AND (clock_out IS NULL OR clock_out > p_at)) THEN
      RAISE EXCEPTION 'Recorded clock-in overlaps an existing entry';
    END IF;
    INSERT INTO public.time_entries (id, user_id, shift_id, clock_in)
      VALUES (p_entry, p_user, p_shift, p_at);
  ELSE
    SELECT * INTO v_entry FROM public.time_entries
      WHERE id = p_entry AND user_id = p_user AND clock_out IS NULL FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The recorded entry is no longer open'; END IF;
    IF p_at < v_entry.clock_in OR EXISTS (
      SELECT 1 FROM public.breaks WHERE time_entry_id = p_entry AND coalesce(end_at, start_at) > p_at
    ) THEN
      RAISE EXCEPTION 'Recorded action precedes the latest attendance event';
    END IF;

    CASE p_kind
      WHEN 'start-break' THEN
        INSERT INTO public.breaks (id, time_entry_id, start_at) VALUES (p_break, p_entry, p_at);
      WHEN 'end-break' THEN
        UPDATE public.breaks SET end_at = p_at
          WHERE id = p_break AND time_entry_id = p_entry AND end_at IS NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'The recorded break is no longer open'; END IF;
      WHEN 'clock-out' THEN
        IF EXISTS (SELECT 1 FROM public.breaks WHERE time_entry_id = p_entry AND end_at IS NULL) THEN
          RAISE EXCEPTION 'End your active break before clocking out';
        END IF;
        UPDATE public.time_entries SET clock_out = p_at, updated_at = now() WHERE id = p_entry;
      ELSE
        RAISE EXCEPTION 'Unknown attendance action';
    END CASE;
  END IF;

  INSERT INTO public.offline_attendance_actions (user_id, action_id, payload)
    VALUES (p_user, p_action, v_payload);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.sync_offline_attendance(uuid, uuid, text, uuid, uuid, timestamptz, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_offline_attendance(uuid, uuid, text, uuid, uuid, timestamptz, uuid)
  TO service_role;
