import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { AppState } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { BreakRecord, BreakRule, OfflineAttendanceAction, Shift } from '../types/api';
import { mobileApi, MobileApiError } from './api';

interface LocalEntry {
  id: string;
  clock_in: string;
  breaks: BreakRecord[];
}

interface AttendanceState {
  activeEntry: LocalEntry | null;
  todayShift: Shift | null;
  breakRules: BreakRule[];
  queue: OfflineAttendanceAction[];
}

const emptyState: AttendanceState = { activeEntry: null, todayShift: null, breakRules: [], queue: [] };

// Validation and conflict responses reject this payload, so resending it would block the queue.
// Network errors, timeouts and 5xx responses may be temporary, so keep the same action ID for retry.
function isRejectedAction(cause: unknown): cause is MobileApiError {
  return cause instanceof MobileApiError && [400, 409, 422].includes(cause.statusCode);
}

function recordAction(state: AttendanceState, kind: OfflineAttendanceAction['kind']): AttendanceState {
  const entry = state.activeEntry;
  const runningBreak = entry?.breaks.find((pause) => pause.end_at === null);
  if (kind === 'clock-in' && entry) throw new Error('You’re already clocked in.');
  if (kind !== 'clock-in' && !entry) throw new Error('Clock in first.');
  if ((kind === 'start-break' || kind === 'clock-out') && runningBreak) {
    throw new Error('End your active break first.');
  }
  if (kind === 'end-break' && !runningBreak) throw new Error('There is no active break.');
  const action: OfflineAttendanceAction = {
    id: randomUUID(),
    kind,
    occurredAt: new Date().toISOString(),
    entryId: entry?.id ?? randomUUID(),
  };
  let activeEntry = entry;
  if (kind === 'clock-in') {
    activeEntry = { id: action.entryId, clock_in: action.occurredAt, breaks: [] };
  } else if (kind === 'clock-out') {
    activeEntry = null;
  } else if (entry && kind === 'start-break') {
    action.breakId = randomUUID();
    activeEntry = { ...entry, breaks: [...entry.breaks, {
      id: action.breakId, time_entry_id: action.entryId, start_at: action.occurredAt,
      end_at: null, duration_minutes: null,
    }] };
  } else if (entry && runningBreak && kind === 'end-break') {
    action.breakId = runningBreak.id;
    const duration = Math.max(0, Math.floor((Date.parse(action.occurredAt) - Date.parse(runningBreak.start_at)) / 60000));
    activeEntry = { ...entry, breaks: entry.breaks.map((pause) =>
      pause.id === runningBreak.id
        ? { ...pause, end_at: action.occurredAt, duration_minutes: duration }
        : pause
    ) };
  }
  return { ...state, activeEntry, queue: [...state.queue, action] };
}

export function useOfflineAttendance(userId: string) {
  const { getSyncToken } = useAuth();
  const storageKey = `time-tracker:attendance:${userId}`;
  const current = useRef(emptyState);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(false);
  const syncing = useRef(false);
  const canRecord = useRef(false);
  const [state, setState] = useState(emptyState);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const update = useCallback((change: (latest: AttendanceState) => AttendanceState) => {
    const write = writes.current.then(async () => {
      const next = change(current.current);
      if (next === current.current) return;
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
      current.current = next;
      if (mounted.current) setState(next);
    });
    writes.current = write.catch(() => undefined);
    return write;
  }, [storageKey]);

  const refreshSnapshot = useCallback(async (token: string, afterRejection = false) => {
    const before = current.current;
    const snapshot = await mobileApi.getActiveEntry(token);
    await update((latest) => before === latest && (afterRejection || latest.queue.length === 0)
      ? { ...latest, activeEntry: snapshot.activeEntry, todayShift: snapshot.todayShift, breakRules: snapshot.breakRules }
      : latest);
  }, [update]);

  const sync = useCallback(async () => {
    if (!canRecord.current || syncing.current) return;
    syncing.current = true;
    if (mounted.current) setRefreshing(true);
    try {
      const token = await getSyncToken();
      if (!token || !mounted.current) return;
      let reportedRejection = false;
      while (mounted.current && current.current.queue.length) {
        const action = current.current.queue[0]!;
        let rejection: MobileApiError | undefined;
        try {
          const receipt = await mobileApi.syncAttendance(token, action);
          if (receipt.id !== action.id) throw new Error('The server did not acknowledge the saved action.');
        } catch (cause) {
          if (!isRejectedAction(cause)) throw cause;
          rejection = cause;
        }
        await update((latest) => ({ ...latest, queue: latest.queue.filter((item) => item.id !== action.id) }));
        if (rejection && mounted.current) {
          if (!reportedRejection) setError(rejection.message);
          reportedRejection = true;
          await refreshSnapshot(token, true);
        }
      }
      if (!mounted.current) return;
      await refreshSnapshot(token);
      if (mounted.current) setStatus(null);
    } catch (cause) {
      if (!mounted.current) return;
      setStatus(cause instanceof MobileApiError && cause.statusCode < 500
        ? `Sync pending. ${cause.message}`
        : current.current.queue.length
          ? 'Saved on this phone. Waiting to sync.'
          : 'Showing saved attendance. Live updates are unavailable.');
    } finally {
      syncing.current = false;
      if (mounted.current) setRefreshing(false);
    }
  }, [getSyncToken, refreshSnapshot, update]);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    void AsyncStorage.getItem(storageKey).then((value) => {
      if (!active) return;
      current.current = value ? JSON.parse(value) as AttendanceState : emptyState;
      setState(current.current);
      canRecord.current = true;
      setReady(true);
      void sync();
    }).catch(() => {
      if (active) setError('Could not open saved attendance. Reopen the app before recording another action.');
    });
    const interval = setInterval(() => void sync(), 15_000);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void sync();
    });
    return () => {
      active = false;
      mounted.current = false;
      canRecord.current = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [storageKey, sync]);

  const record = useCallback(async (kind: OfflineAttendanceAction['kind']) => {
    if (!canRecord.current) return;
    setSaving(true);
    setError(null);
    try {
      await update((latest) => recordAction(latest, kind));
      void sync();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your action on this phone.');
    } finally {
      setSaving(false);
    }
  }, [sync, update]);

  return { ...state, ready, saving, refreshing, status, error, sync, record };
}
