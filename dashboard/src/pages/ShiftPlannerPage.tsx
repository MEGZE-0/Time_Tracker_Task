import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronLeft, ChevronRight, Plus, Ban, Pencil } from 'lucide-react';
import { ShiftStatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Profile, Shift } from '../types/api';

function getMondayDateKey(base: Date): string {
  const d = new Date(base);
  const day = d.getDay();
  const diff = (day + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d.toISOString().slice(0, 10);
}

function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ShiftPlannerPage() {
  const { token } = useAuth();
  const { notify } = useToast();

  const [weekStart, setWeekStart] = useState(() => getMondayDateKey(new Date()));
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [formUserId, setFormUserId] = useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');
  const [formLocation, setFormLocation] = useState('Cairo HQ');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const [shiftsRes, empRes] = await Promise.all([
        api.listShifts(token, {
          week: weekStart,
          employee_id: employeeFilter || undefined,
          limit: 100,
        }),
        employees.length === 0 ? api.listEmployees(token) : Promise.resolve({ data: employees }),
      ]);
      setShifts(shiftsRes.data);
      setError(null);
      if (employees.length === 0) setEmployees(empRes.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shifts.');
    } finally {
      setLoading(false);
    }
  }, [token, weekStart, employeeFilter, employees]);

  useEffect(() => {
    let active = true;
    if (!token) return;
    Promise.all([
      api.listShifts(token, {
        week: weekStart,
        employee_id: employeeFilter || undefined,
        limit: 100,
      }),
      employees.length === 0 ? api.listEmployees(token) : Promise.resolve({ data: employees }),
    ])
      .then(([shiftsRes, empRes]) => {
        if (!active) return;
        setShifts(shiftsRes.data);
        setError(null);
        if (employees.length === 0) setEmployees(empRes.data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load shifts.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, weekStart, employeeFilter, employees]);

  const openCreateModal = () => {
    setEditingShift(null);
    const firstEmp = employees.find((e) => e.role === 'employee') ?? employees[0];
    setFormUserId(firstEmp?.id ?? '');
    setFormStart(`${weekStart}T09:00`);
    setFormEnd(`${weekStart}T17:00`);
    setFormLocation('Cairo HQ');
    setModalOpen(true);
  };

  const openEditModal = (shift: Shift) => {
    setEditingShift(shift);
    setFormUserId(shift.user_id);
    setFormStart(toLocalInput(shift.planned_start));
    setFormEnd(toLocalInput(shift.planned_end));
    setFormLocation(shift.location);
    setModalOpen(true);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaving(true);
    try {
      if (editingShift) {
        await api.updateShift(token, editingShift.id, {
          planned_start: new Date(formStart).toISOString(),
          planned_end: new Date(formEnd).toISOString(),
          location: formLocation.trim(),
        });
        notify('success', 'Shift updated.');
      } else {
        await api.createShift(token, {
          user_id: formUserId,
          planned_start: new Date(formStart).toISOString(),
          planned_end: new Date(formEnd).toISOString(),
          location: formLocation.trim(),
        });
        notify('success', 'Shift created.');
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save shift.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelShift = async (shift: Shift) => {
    if (!token) return;
    try {
      await api.updateShift(token, shift.id, { status: 'cancelled' });
      notify('success', 'Shift cancelled.');
      await loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to cancel shift.');
    }
  };

  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWeekStart((w) => addDays(w, -7))}
            aria-label="Previous week"
            className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-semibold px-2">
            Week of {weekStart} to {addDays(weekStart, 6)}
          </span>
          <button
            type="button"
            onClick={() => setWeekStart((w) => addDays(w, 7))}
            aria-label="Next week"
            className="rounded-xl border border-slate-200 dark:border-slate-700 p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter shifts by employee"
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          >
            <option value="">All Employees</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> New Shift
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 p-4 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-7 gap-3" aria-busy="true">
          {weekDays.map((d) => (
            <div key={d} className="h-48 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-7 gap-3">
          {weekDays.map((dayKey) => {
            const dayShifts = shifts.filter((s) => s.planned_start.slice(0, 10) === dayKey);
            return (
              <div
                key={dayKey}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 min-h-[180px]"
              >
                <div className="border-b border-slate-100 dark:border-slate-800 pb-2">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">{dayKey}</p>
                  <p className="text-[11px] text-slate-500">{dayShifts.length} shifts</p>
                </div>

                {dayShifts.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">No shifts</p>
                ) : (
                  dayShifts.map((shift) => (
                    <div
                      key={shift.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-slate-900 dark:text-white truncate">
                          {shift.employee_name ?? 'Employee'}
                        </span>
                        <ShiftStatusBadge status={shift.status} />
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">
                        {new Date(shift.planned_start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        {' - '}
                        {new Date(shift.planned_end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                      <p className="text-slate-500 truncate">{shift.location}</p>
                      {shift.status === 'scheduled' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(shift)}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCancelShift(shift)}
                            className="inline-flex items-center gap-1 text-rose-600 hover:underline"
                          >
                            <Ban className="h-3 w-3" /> Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shift-modal-title"
          className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-900/60 p-3 sm:p-4"
        >
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-xl space-y-4"
          >
            <h2 id="shift-modal-title" className="text-lg font-semibold">
              {editingShift ? 'Edit Shift' : 'Create Planned Shift'}
            </h2>

            {!editingShift && (
              <div>
                <label htmlFor="shift-emp" className="block text-xs font-medium mb-1">
                  Employee
                </label>
                <select
                  id="shift-emp"
                  required
                  value={formUserId}
                  onChange={(e) => setFormUserId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="shift-start" className="block text-xs font-medium mb-1">
                Planned Start
              </label>
              <input
                id="shift-start"
                type="datetime-local"
                required
                value={formStart}
                onChange={(e) => setFormStart(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="shift-end" className="block text-xs font-medium mb-1">
                Planned End
              </label>
              <input
                id="shift-end"
                type="datetime-local"
                required
                value={formEnd}
                onChange={(e) => setFormEnd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="shift-loc" className="block text-xs font-medium mb-1">
                Work Location
              </label>
              <input
                id="shift-loc"
                type="text"
                required
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Shift'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
