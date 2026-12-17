import { useEffect, useEffectEvent, useId } from 'react';
import { supabaseClient } from './supabase';

export const ATTENDANCE_REFRESH_MS = 5_000;

export function useAttendanceRefresh(token: string | null, refresh: () => Promise<void>) {
  const refreshLatest = useEffectEvent(refresh);
  const subscriptionId = useId();

  useEffect(() => {
    if (!token) return;
    let active = true;
    let refreshing = false;
    let pending = false;
    const refreshVisible = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      if (refreshing) {
        pending = true;
        return;
      }
      refreshing = true;
      try {
        await refreshLatest();
      } finally {
        refreshing = false;
        if (pending) {
          pending = false;
          void refreshVisible();
        }
      }
    };

    const interval = window.setInterval(() => {
      if (!refreshing) void refreshVisible();
    }, ATTENDANCE_REFRESH_MS);
    document.addEventListener('visibilitychange', refreshVisible);

    const client = supabaseClient;
    const channel = client?.channel(`dashboard-live-attendance-${subscriptionId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'time_entries' }, refreshVisible);
    if (client && channel) {
      void client.realtime.setAuth(token).then(() => {
        if (active) channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') void refreshVisible();
        });
      }).catch(() => {
        // The periodic refresh also works when Realtime is unavailable.
      });
    }

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisible);
      if (client && channel) void client.removeChannel(channel);
    };
  }, [subscriptionId, token]);
}
