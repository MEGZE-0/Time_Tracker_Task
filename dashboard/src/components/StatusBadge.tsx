import type { ShiftStatus, TimeEntryStatus } from '../types/api';

const ENTRY_STYLES: Record<TimeEntryStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300',
  approved: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300',
  corrected: 'bg-sky-50 text-sky-800 ring-sky-600/20 dark:bg-sky-950/60 dark:text-sky-300',
};

const SHIFT_STYLES: Record<ShiftStatus, string> = {
  scheduled: 'bg-indigo-50 text-indigo-800 ring-indigo-600/20 dark:bg-indigo-950/60 dark:text-indigo-300',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 line-through',
};

export function EntryStatusBadge({ status }: { status: TimeEntryStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${ENTRY_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

export function ShiftStatusBadge({ status }: { status: ShiftStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${SHIFT_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
