import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { ATTENDANCE_REFRESH_MS } from '../src/lib/useAttendanceRefresh';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ADMIN_USER = {
  id: 'admin-1',
  email: 'admin@orderking.local',
  name: 'Omar Administrator',
  role: 'admin',
  weekly_target_hours: 40,
  avatar_path: null,
  avatar_url: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const EMPLOYEE_USER = {
  ...ADMIN_USER,
  id: 'emp-1',
  email: 'employee1@orderking.local',
  name: 'Youssef Hassan',
  role: 'employee',
};

const SAMPLE_ENTRY = {
  id: 'entry-1',
  user_id: 'emp-1',
  employee_name: 'Youssef Hassan',
  shift_id: null,
  clock_in: '2026-12-16T07:00:00Z',
  clock_out: '2026-12-16T15:30:00Z',
  status: 'pending',
  corrected_by: null,
  correction_note: null,
  corrected_at: null,
  approved_by: null,
  approved_at: null,
  breaks: [],
  metrics: {
    gross_minutes: 510,
    break_minutes: 30,
    net_minutes: 480,
    overtime_minutes: 0,
    late_minutes: 0,
    required_break_minutes: 30,
    break_compliant: true,
    break_warning: null,
  },
  created_at: '2026-12-16T07:00:00Z',
  updated_at: '2026-12-16T15:30:00Z',
};

describe('Admin Web Dashboard', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows a mobile clock-out on the open Time Entries page without navigation', async () => {
    window.history.pushState({}, '', '/time-entries');
    localStorage.setItem('tt_admin_token', 'admin-tok');
    let closed = false;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return jsonResponse({ user: ADMIN_USER });
      if (url.endsWith('/employees')) return jsonResponse({ data: [EMPLOYEE_USER] });
      return jsonResponse({
        data: [{ ...SAMPLE_ENTRY, clock_out: closed ? SAMPLE_ENTRY.clock_out : null }],
        pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
      });
    }));
    vi.useFakeTimers();
    await act(async () => { render(<App />); });
    expect(screen.getByText('Open')).toBeInTheDocument();
    closed = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(ATTENDANCE_REFRESH_MS); });
    expect(screen.queryByText('Open')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
  });

  it('rejects employee login and allows admin login + overview KPIs', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) {
        const payload = JSON.parse(String(init?.body ?? '{}')) as { email: string };
        if (payload.email.startsWith('employee')) {
          return jsonResponse({ accessToken: 'tok', expiresAt: 9999999999, user: EMPLOYEE_USER });
        }
        return jsonResponse({ accessToken: 'admin-tok', expiresAt: 9999999999, user: ADMIN_USER });
      }
      if (url.endsWith('/dashboard/summary')) {
        return jsonResponse({
          kpis: {
            clockedInNow: 3,
            weeklyHours: 142.5,
            overtimeHours: 6.5,
            lateArrivalsToday: 1,
          },
          activeClockedIn: [],
          weeklyChart: [
            { date: '2026-12-16', netMinutes: 480, plannedMinutes: 480, overtimeMinutes: 0, lateMinutes: 0 },
          ],
          complianceWarnings: [],
          recentActivity: [SAMPLE_ENTRY],
        });
      }
      return jsonResponse({ data: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'employee1@orderking.local' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Employee1234!' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/administrator or manager role is required/i);
    });

    fireEvent.change(screen.getByLabelText(/work email/i), { target: { value: 'admin@orderking.local' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'Admin1234!' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(screen.getByText('142.5h')).toBeInTheDocument();
      expect(screen.getByText('6.5h')).toBeInTheDocument();
    });
  });

  it('supports time-entry correction, approval, shift planner, and reports CSV export', async () => {
    localStorage.setItem('tt_admin_token', 'admin-tok');
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) return jsonResponse({ user: ADMIN_USER });
      if (url.endsWith('/dashboard/summary')) {
        return jsonResponse({
          kpis: { clockedInNow: 1, weeklyHours: 40, overtimeHours: 2, lateArrivalsToday: 0 },
          activeClockedIn: [],
          weeklyChart: [],
          complianceWarnings: [],
          recentActivity: [],
        });
      }
      if (url.endsWith('/employees')) return jsonResponse({ data: [EMPLOYEE_USER] });
      if (url.includes('/time-entries?') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          data: [SAMPLE_ENTRY],
          pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
        });
      }
      if (url.includes('/time-entries/entry-1') && init?.method === 'PATCH') {
        return jsonResponse({ data: { ...SAMPLE_ENTRY, status: 'corrected', correction_note: 'Fixed' } });
      }
      if (url.includes('/shifts?')) {
        return jsonResponse({ data: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 0 } });
      }
      if (url.includes('/reports/summary')) {
        return jsonResponse({
          period: 'week',
          from: '2026-12-14',
          to: '2026-12-20',
          timezone: 'Africa/Cairo',
          totals: { entryCount: 1, totalNetMinutes: 480, totalBreakMinutes: 30, totalOvertimeMinutes: 0, totalLateMinutes: 0, missingBreakCount: 0 },
          byEmployee: [
            {
              userId: 'emp-1',
              employeeName: 'Youssef Hassan',
              employeeEmail: 'employee1@orderking.local',
              weeklyTargetHours: 40,
              entryCount: 1,
              netMinutes: 480,
              breakMinutes: 30,
              overtimeMinutes: 0,
              lateMinutes: 0,
              missingBreakCount: 0,
            },
          ],
          buckets: [],
        });
      }
      if (url.includes('/reports/export')) {
        return jsonResponse({
          fileName: 'report.csv',
          storagePath: 'exports/report.csv',
          downloadUrl: '/reports/export/download?path=exports%2Freport.csv',
          rowCount: 1,
          contentType: 'text/csv; charset=utf-8',
          csv: 'Employee Name\nYoussef Hassan\n',
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByText('Dashboard Overview')).toBeInTheDocument());

    // Navigate to Time Entries & open correction dialog
    fireEvent.click(screen.getByRole('link', { name: /time entries/i }));
    await waitFor(() => expect(screen.getAllByText('Youssef Hassan').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: /correct/i }));
    fireEvent.change(screen.getByLabelText(/correction note/i), { target: { value: 'Verified adjustment' } });
    fireEvent.click(screen.getByRole('button', { name: /save correction/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // Navigate to Shift Planner
    fireEvent.click(screen.getByRole('link', { name: /shift planner/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /new shift/i })).toBeInTheDocument());

    // Navigate to Reports & export CSV
    fireEvent.click(screen.getByRole('link', { name: /reports/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /export csv/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /export csv/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/reports/export'), expect.anything());
    });
  });
});
