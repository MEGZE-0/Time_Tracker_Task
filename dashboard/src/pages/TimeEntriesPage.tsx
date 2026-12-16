import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Edit3 } from 'lucide-react';
import { EntryStatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { PaginationMeta, Profile, TimeEntry, TimeEntryStatus } from '../types/api';

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TimeEntriesPage() {
  const { token } = useAuth();
  const { notify } = useToast();

  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, limit: 15, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [employeeId, setEmployeeId] = useState('');
  const [status, setStatus] = useState<'' | TimeEntryStatus>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [editing, setEditing] = useState<TimeEntry | null>(null);
  const [editClockIn, setEditClockIn] = useState('');
  const [editClockOut, setEditClockOut] = useState('');
  const [correctionNote, setCorrectionNote] = useState('');
  const [saving, setSaving] = useState(false);

  const loadEntries = useCallback(async () => {
    if (!token) return;
    try {
      const [entriesRes, empRes] = await Promise.all([
        api.listTimeEntries(token, {
          employee_id: employeeId || undefined,
          status: status || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
          page,
          limit: 15,
        }),
        employees.length === 0 ? api.listEmployees(token) : Promise.resolve({ data: employees }),
      ]);
      setEntries(entriesRes.data);
      setPagination(entriesRes.pagination);
      setError(null);
      if (employees.length === 0) setEmployees(empRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load time entries.');
    } finally {
      setLoading(false);
    }
  }, [token, employeeId, status, fromDate, toDate, page, employees]);

  useEffect(() => {
    let active = true;
    if (!token) return;
    Promise.all([
      api.listTimeEntries(token, {
        employee_id: employeeId || undefined,
        status: status || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: 15,
      }),
      employees.length === 0 ? api.listEmployees(token) : Promise.resolve({ data: employees }),
    ])
      .then(([entriesRes, empRes]) => {
        if (!active) return;
        setEntries(entriesRes.data);
        setPagination(entriesRes.pagination);
        setError(null);
        if (employees.length === 0) setEmployees(empRes.data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load time entries.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, employeeId, status, fromDate, toDate, page, employees]);

  const openCorrectionModal = (entry: TimeEntry) => {
    setEditing(entry);
    setEditClockIn(toLocalDateTimeInput(entry.clock_in));
    setEditClockOut(toLocalDateTimeInput(entry.clock_out));
    setCorrectionNote(entry.correction_note ?? '');
  };

  const handleCorrect = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !editing) return;
    if (!correctionNote.trim()) {
      notify('error', 'Correction note is mandatory.');
      return;
    }

    setSaving(true);
    try {
      await api.correctTimeEntry(token, editing.id, {
        clock_in: editClockIn ? new Date(editClockIn).toISOString() : undefined,
        clock_out: editClockOut ? new Date(editClockOut).toISOString() : undefined,
        correction_note: correctionNote.trim(),
      });
      notify('success', 'Time entry corrected.');
      setEditing(null);
      await loadEntries();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to correct time entry.');
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async (entry: TimeEntry) => {
    if (!token) return;
    try {
      await api.approveTimeEntry(token, entry.id);
      notify('success', 'Time entry approved.');
      await loadEntries();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to approve time entry.');
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label htmlFor="filter-emp" className="block text-xs font-medium text-slate-500 mb-1">
            Employee
          </label>
          <select
            id="filter-emp"
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          >
            <option value="">All Employees</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="filter-status" className="block text-xs font-medium text-slate-500 mb-1">
            Status
          </label>
          <select
            id="filter-status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as '' | TimeEntryStatus);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="corrected">Corrected</option>
          </select>
        </div>

        <div>
          <label htmlFor="filter-from" className="block text-xs font-medium text-slate-500 mb-1">
            From Date
          </label>
          <input
            id="filter-from"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label htmlFor="filter-to" className="block text-xs font-medium text-slate-500 mb-1">
            To Date
          </label>
          <input
            id="filter-to"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 p-4 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3" aria-busy="true">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No time entries match your filters.
          </p>
        ) : (
          <div role="region" aria-label="Time entries" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Clock In</th>
                  <th className="px-4 py-3">Clock Out</th>
                  <th className="px-4 py-3">Breaks</th>
                  <th className="px-4 py-3">Net Hours</th>
                  <th className="px-4 py-3">Overtime</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {entry.employee_name ?? entry.user_id}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {new Date(entry.clock_in).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {entry.clock_out ? new Date(entry.clock_out).toLocaleString() : 'Open'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {entry.metrics.break_minutes}m
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {(entry.metrics.net_minutes / 60).toFixed(2)}h
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {(entry.metrics.overtime_minutes / 60).toFixed(2)}h
                    </td>
                    <td className="px-4 py-3">
                      <EntryStatusBadge status={entry.status} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openCorrectionModal(entry)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" /> Correct
                      </button>
                      {entry.clock_out !== null && entry.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => void handleApprove(entry)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pagination.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
            <span>
              Page {pagination.page} of {pagination.totalPages} ({pagination.total} entries)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="correct-dialog-title"
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/60 p-3 sm:p-4"
        >
          <form
            onSubmit={handleCorrect}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-xl space-y-4"
          >
            <h2 id="correct-dialog-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              Correct Time Entry
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current Clock-In: {new Date(editing.clock_in).toLocaleString()}
              {editing.clock_out ? ` | Clock-Out: ${new Date(editing.clock_out).toLocaleString()}` : ''}
            </p>

            <div>
              <label htmlFor="edit-in" className="block text-xs font-medium mb-1">
                Clock In
              </label>
              <input
                id="edit-in"
                type="datetime-local"
                value={editClockIn}
                onChange={(e) => setEditClockIn(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="edit-out" className="block text-xs font-medium mb-1">
                Clock Out
              </label>
              <input
                id="edit-out"
                type="datetime-local"
                value={editClockOut}
                onChange={(e) => setEditClockOut(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="edit-note" className="block text-xs font-medium mb-1">
                Correction Note (required)
              </label>
              <textarea
                id="edit-note"
                required
                rows={3}
                value={correctionNote}
                onChange={(e) => setCorrectionNote(e.target.value)}
                placeholder="Reason for adjustment..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Correction'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
