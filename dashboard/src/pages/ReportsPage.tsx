import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Profile, ReportPeriod, ReportSummary } from '../types/api';

export function ReportsPage() {
  const { token } = useAuth();
  const { notify } = useToast();

  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!token) return;
    Promise.all([
      api.getReportSummary(token, {
        period,
        from: fromDate || undefined,
        to: toDate || undefined,
        employee_id: employeeId || undefined,
      }),
      employees.length === 0 ? api.listEmployees(token) : Promise.resolve({ data: employees }),
    ])
      .then(([repRes, empRes]) => {
        if (!active) return;
        setReport(repRes);
        setError(null);
        if (employees.length === 0) setEmployees(empRes.data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load report.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, period, fromDate, toDate, employeeId, employees]);

  const handleExport = async () => {
    if (!token) return;
    setExporting(true);
    try {
      const res = await api.exportReport(token, {
        period,
        from: fromDate || undefined,
        to: toDate || undefined,
        employee_id: employeeId || undefined,
      });

      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = res.fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      notify('success', `Exported ${res.fileName} and stored in private storage.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'CSV export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <span className="block text-xs font-medium text-slate-500 mb-1">Period</span>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800">
              {(['day', 'week', 'month'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${
                    period === p
                      ? 'bg-white dark:bg-slate-900 text-indigo-600 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="rep-from" className="block text-xs font-medium text-slate-500 mb-1">
              From
            </label>
            <input
              id="rep-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="rep-to" className="block text-xs font-medium text-slate-500 mb-1">
              To
            </label>
            <input
              id="rep-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="rep-emp" className="block text-xs font-medium text-slate-500 mb-1">
              Employee
            </label>
            <select
              id="rep-emp"
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm"
            >
              <option value="">All Employees</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleExport()}
          disabled={exporting || loading}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting...' : 'Export CSV'}
        </button>
      </section>

      {error && (
        <div role="alert" className="rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 p-4 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800 animate-pulse" aria-busy="true" />
      ) : report ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <p className="text-xs text-slate-500">Range</p>
              <p className="mt-1 text-sm font-semibold">
                {report.from} → {report.to}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <p className="text-xs text-slate-500">Total Hours Worked</p>
              <p className="mt-1 text-xl font-bold">{(report.totals.totalNetMinutes / 60).toFixed(2)}h</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <p className="text-xs text-slate-500">Total Overtime</p>
              <p className="mt-1 text-xl font-bold">{(report.totals.totalOvertimeMinutes / 60).toFixed(2)}h</p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
              <p className="text-xs text-slate-500">Total Late Minutes</p>
              <p className="mt-1 text-xl font-bold">{report.totals.totalLateMinutes}m</p>
            </div>
          </div>

          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
            {report.byEmployee.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                No attendance data found for this period.
              </p>
            ) : (
              <div role="region" aria-label="Employee report" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-500">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Entries</th>
                      <th className="px-4 py-3">Net Hours</th>
                      <th className="px-4 py-3">Break Minutes</th>
                      <th className="px-4 py-3">Overtime</th>
                      <th className="px-4 py-3">Late Minutes</th>
                      <th className="px-4 py-3">Break Warnings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.byEmployee.map((emp) => (
                      <tr key={emp.userId}>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                          {emp.employeeName}
                        </td>
                        <td className="px-4 py-3">{emp.entryCount}</td>
                        <td className="px-4 py-3">{(emp.netMinutes / 60).toFixed(2)}h</td>
                        <td className="px-4 py-3">{emp.breakMinutes}m</td>
                        <td className="px-4 py-3">{(emp.overtimeMinutes / 60).toFixed(2)}h</td>
                        <td className="px-4 py-3">{emp.lateMinutes}m</td>
                        <td className="px-4 py-3">{emp.missingBreakCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
