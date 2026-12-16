import { useCallback, useEffect, useState } from 'react';
import { Users, Clock, Timer, AlertTriangle, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { supabaseClient } from '../lib/supabase';
import type { DashboardSummary } from '../types/api';
import { EntryStatusBadge } from '../components/StatusBadge';

function formatHours(minutes: number): string {
  return `${(minutes / 60).toFixed(1)}h`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function OverviewPage() {
  const { token } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.getDashboardSummary(token);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    if (!token) return;
    api
      .getDashboardSummary(token)
      .then((res) => {
        if (!active) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  // Bonus A: Supabase Realtime attendance subscription with safe cleanup
  useEffect(() => {
    const client = supabaseClient;
    if (!client || !token) return;
    let active = true;
    const channel = client.channel('dashboard-live-attendance')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'time_entries' },
        () => {
          void loadSummary();
        },
      );

    void client.realtime.setAuth(token).then(() => {
      if (active) channel.subscribe();
    }).catch(() => {
      // The manual refresh control remains available if Realtime is unavailable.
    });

    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [loadSummary, token]);

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard overview">
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/60 p-6 space-y-3">
        <p className="text-sm font-medium text-rose-800 dark:text-rose-200">{error}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadSummary();
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }

  if (!data) return null;

  const kpis = [
    {
      label: 'Clocked In Now',
      value: String(data.kpis.clockedInNow),
      icon: Users,
      tone: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
    },
    {
      label: 'Working Hours This Week',
      value: `${data.kpis.weeklyHours}h`,
      icon: Clock,
      tone: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-400',
    },
    {
      label: 'Overtime This Week',
      value: `${data.kpis.overtimeHours}h`,
      icon: Timer,
      tone: 'text-amber-600 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-400',
    },
    {
      label: 'Late Arrivals Today',
      value: String(data.kpis.lateArrivalsToday),
      icon: AlertTriangle,
      tone: 'text-rose-600 bg-rose-50 dark:bg-rose-950/60 dark:text-rose-400',
    },
  ];

  const maxMinutes = Math.max(
    60,
    ...data.weeklyChart.map((d) => Math.max(d.netMinutes, d.plannedMinutes)),
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-2 sm:gap-4">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <div
            key={label}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 sm:p-5 shadow-sm flex items-start justify-between gap-1"
          >
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
            </div>
            <div className={`h-7 w-7 sm:h-11 sm:w-11 shrink-0 rounded-lg sm:rounded-xl flex items-center justify-center ${tone}`}>
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Weekly Planned vs Actual Hours
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aggregated across all employees (Africa/Cairo)
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSummary()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-3 items-end h-48 pt-4">
            {data.weeklyChart.map((day) => {
              const plannedPct = Math.round((day.plannedMinutes / maxMinutes) * 100);
              const actualPct = Math.round((day.netMinutes / maxMinutes) * 100);
              return (
                <div key={day.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <div className="w-full flex items-end justify-center gap-1 flex-1">
                    <div
                      title={`Planned: ${formatHours(day.plannedMinutes)}`}
                      style={{ height: `${Math.max(4, plannedPct)}%` }}
                      className="w-3 sm:w-4 rounded-t bg-slate-200 dark:bg-slate-700"
                    />
                    <div
                      title={`Actual: ${formatHours(day.netMinutes)}`}
                      style={{ height: `${Math.max(4, actualPct)}%` }}
                      className="w-3 sm:w-4 rounded-t bg-indigo-600 dark:bg-indigo-500"
                    />
                  </div>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {day.date.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-300 dark:bg-slate-700" /> Planned
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-indigo-600 dark:bg-indigo-500" /> Actual Net
            </span>
          </div>
        </section>

        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Active Employees ({data.activeClockedIn.length})
          </h2>
          {data.activeClockedIn.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No employees are currently clocked in.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.activeClockedIn.map((entry) => (
                <li key={entry.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {entry.employee_name ?? entry.user_id}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Since {formatTime(entry.clock_in)}
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    Active
                  </span>
                </li>
              ))}
            </ul>
          )}

          {data.complianceWarnings.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Break Compliance Warnings
              </h3>
              {data.complianceWarnings.slice(0, 4).map((w) => (
                <div
                  key={w.entryId}
                  className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-2.5 text-xs text-amber-900 dark:text-amber-200"
                >
                  <span className="font-semibold">{w.employeeName}:</span> {w.warning}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">Recent Attendance Activity</h2>
        {data.recentActivity.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No recent activity recorded this week.</p>
        ) : (
          <div role="region" aria-label="Recent attendance" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500">
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Clock In</th>
                  <th className="py-2 pr-4">Clock Out</th>
                  <th className="py-2 pr-4">Net Hours</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentActivity.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-white">
                      {entry.employee_name ?? entry.user_id}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">
                      {new Date(entry.clock_in).toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">
                      {entry.clock_out ? new Date(entry.clock_out).toLocaleString() : 'Active'}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">
                      {formatHours(entry.metrics.net_minutes)}
                    </td>
                    <td className="py-2.5">
                      <EntryStatusBadge status={entry.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
