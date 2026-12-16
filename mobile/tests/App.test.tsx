import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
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
    render(<App />);
    await waitFor(() => expect(screen.getByText('OrderKing Time Tracker')).toBeTruthy());

    fireEvent.press(screen.getByText('Create account'));
    expect(screen.getByText('Employee Registration')).toBeTruthy();

    fireEvent.press(screen.getByText('Back to Sign In'));
    fireEvent.press(screen.getByText('Forgot password?'));
    expect(screen.getByText('Reset Password')).toBeTruthy();
  });

  it('auto-logs out expired SecureStore JWT and restores valid session to Clock tab', async () => {
    const expiredJwt = makeValidJwt(-600);
    (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(expiredJwt);

    render(<App />);
    await waitFor(() => expect(screen.getByText('OrderKing Time Tracker')).toBeTruthy());
    expect(SecureStore.deleteItemAsync).toHaveBeenCalled();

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

    render(<App />);
    await waitFor(() => expect(screen.getByText('Clock In')).toBeTruthy());
  });
});
