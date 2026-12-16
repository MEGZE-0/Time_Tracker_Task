import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import App from '../src/App';

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: [] })),
}));

function makeValidJwt(expOffsetSec = 3600): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: 'emp-1', exp: Math.floor(Date.now() / 1000) + expOffsetSec }));
  return `${header}.${payload}.sig`;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_PROFILE = {
  id: 'emp-1',
  email: 'employee1@orderking.local',
  name: 'Youssef Hassan',
  role: 'employee',
  weekly_target_hours: 40,
  avatar_path: null,
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

describe('Mobile Employee App', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders login screen and navigates to register and forgot-password', async () => {
    await render(<App />);
    await waitFor(() => expect(screen.getByText('OrderKing Time Tracker')).toBeTruthy());

    await fireEvent.press(screen.getByText('Create account'));
    expect(screen.getByText('Employee Registration')).toBeTruthy();

    await fireEvent.press(screen.getByText('Back to Sign In'));
    await fireEvent.press(screen.getByText('Forgot password?'));
    expect(screen.getByText('Reset Password')).toBeTruthy();
  });

  it('auto-logs out expired SecureStore JWT and restores valid session to Clock tab', async () => {
    const expiredJwt = makeValidJwt(-600);
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(expiredJwt);

    const expiredSession = await render(<App />);
    await waitFor(() => expect(screen.getByText('OrderKing Time Tracker')).toBeTruthy());
    expect(SecureStore.deleteItemAsync).toHaveBeenCalled();
    await expiredSession.unmount();

    // Now test valid session restoration
    const validJwt = makeValidJwt(3600);
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(validJwt);

    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return jsonResponse({ user: SAMPLE_PROFILE });
      if (url.endsWith('/time-entries/active')) {
        return jsonResponse({
          activeEntry: null,
          todayShift: null,
          breakRules: [{ id: 'rule-1', min_work_minutes: 360, required_break_minutes: 30, is_active: true }],
          serverTime: new Date().toISOString(),
        });
      }
      if (url.includes('/shifts/my')) return jsonResponse({ data: [] });
      if (url.endsWith('/break-rules')) {
        return jsonResponse({
          data: [{ id: 'rule-1', min_work_minutes: 360, required_break_minutes: 30, is_active: true }],
        });
      }
      return jsonResponse({ data: [] });
    }) as typeof fetch;

    await render(<App />);
    await waitFor(() => expect(screen.getByText('Clock In')).toBeTruthy());
  });

  it('persists offline attendance across an app restart and sends saved events on reconnection', async () => {
    await AsyncStorage.clear();
    const jwt = makeValidJwt();
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (key: string) =>
      key === 'tt_mobile_access_token' ? jwt : null
    );
    let online = true;
    const synced: Array<{ id: string; kind: string; occurredAt: string }> = [];
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (!online) throw new TypeError('Network request failed');
      const url = String(input);
      if (url.endsWith('/auth/me')) return jsonResponse({ user: SAMPLE_PROFILE });
      if (url.endsWith('/time-entries/offline-sync')) {
        const action = JSON.parse(String(init?.body));
        synced.push(action);
        return jsonResponse({ id: action.id });
      }
      return jsonResponse({ activeEntry: null, todayShift: null, breakRules: [] });
    });

    const app = await render(<App />);
    await screen.findByRole('button', { name: 'Clock In' });
    online = false;
    for (const name of ['Clock In', 'Start Break', 'End Break', 'Clock Out']) {
      await fireEvent.press(await screen.findByRole('button', { name }));
    }
    await screen.findByText(/4 pending/);
    await app.unmount();

    await render(<App />);
    await screen.findByText(/4 pending/);
    online = true;
    await fireEvent.press(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(screen.queryByText(/4 pending/)).toBeNull());
    expect(synced.map((action) => action.kind)).toEqual(['clock-in', 'start-break', 'end-break', 'clock-out']);
    expect(new Set(synced.map((action) => action.id)).size).toBe(4);
    expect(synced.every((action) => Number.isFinite(Date.parse(action.occurredAt)))).toBe(true);
    fetchMock.mockRestore();
  });

  it('keeps retryable actions and removes a rejected action without blocking the next one', async () => {
    await AsyncStorage.clear();
    const jwt = makeValidJwt();
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(async (key: string) =>
      key === 'tt_mobile_access_token' ? jwt : null
    );
    const key = `time-tracker:attendance:${SAMPLE_PROFILE.id}`;
    const clockIn = new Date().toISOString();
    const queue = [
      { id: 'rejected', kind: 'clock-in', entryId: 'optimistic', occurredAt: clockIn },
      { id: 'next', kind: 'start-break', entryId: 'server-entry', breakId: 'server-break', occurredAt: clockIn },
    ];
    await AsyncStorage.setItem(key, JSON.stringify({
      activeEntry: null, todayShift: null, breakRules: [], queue,
    }));

    const attempts: string[] = [];
    const reason = 'Recorded clock-in overlaps an existing entry';
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return jsonResponse({ user: SAMPLE_PROFILE });
      if (url.endsWith('/time-entries/offline-sync')) {
        const { id } = JSON.parse(String(init?.body)) as { id: string };
        attempts.push(id);
        if (attempts.length === 1) return jsonResponse({ message: 'Unavailable' }, 503);
        if (id === 'rejected') return jsonResponse({ message: reason }, 409);
        return jsonResponse({ id });
      }
      return jsonResponse({
        activeEntry: {
          id: 'server-entry', clock_in: clockIn,
          breaks: attempts.includes('next') ? [
            { id: 'server-break', time_entry_id: 'server-entry', start_at: clockIn, end_at: null, duration_minutes: null },
          ] : [],
        },
        todayShift: null,
        breakRules: [],
      });
    });

    try {
      await render(<App />);
      await screen.findByText(/Waiting to sync/);
      expect(JSON.parse((await AsyncStorage.getItem(key))!).queue).toEqual(queue);

      await fireEvent.press(screen.getByRole('button', { name: 'Sync now' }));
      await screen.findByText(reason);
      await screen.findByRole('button', { name: 'End Break' });

      expect(attempts).toEqual(['rejected', 'rejected', 'next']);
      expect(JSON.parse((await AsyncStorage.getItem(key))!)).toMatchObject({
        queue: [], activeEntry: { id: 'server-entry' },
      });
      expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    } finally {
      fetchMock.mockRestore();
      await AsyncStorage.clear();
    }
  });
});
