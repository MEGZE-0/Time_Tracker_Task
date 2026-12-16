/**
 * Timezone helpers. All persisted timestamps are UTC ISO-8601 strings, while
 * business day/week/month boundaries are evaluated in the configured business
 * timezone (Africa/Cairo by default) using the IANA database via Intl.
 */

export const DATE_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

interface WallClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

export function getWallClockParts(epochMs: number, timeZone: string): WallClockParts {
  const parts = getFormatter(timeZone).formatToParts(new Date(epochMs));
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((part) => part.type === type)?.value;
    if (raw === undefined) {
      throw new Error(`Unable to resolve "${type}" in timezone "${timeZone}".`);
    }
    return Number(raw);
  };
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') % 24,
    minute: read('minute'),
    second: read('second'),
  };
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function toDateKey(value: string | number | Date, timeZone: string): string {
  const ms = value instanceof Date ? value.getTime() : typeof value === 'number' ? value : Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid date value supplied to toDateKey.`);
  }
  const parts = getWallClockParts(ms, timeZone);
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)}`;
}

export function isDateKey(value: string): boolean {
  const match = DATE_KEY_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isDateInput(value: string): boolean {
  if (DATE_KEY_REGEX.test(value)) {
    return isDateKey(value);
  }
  return !Number.isNaN(Date.parse(value));
}

export function dateKeyToUtcMs(dateKey: string): number {
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key "${dateKey}".`);
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
}

/** DST-aware conversion of a local wall-clock date/time in `timeZone` to a UTC epoch ms. */
export function localWallClockToUtcMs(
  dateKey: string,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key "${dateKey}".`);
  }
  const targetAsUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    hour,
    minute,
    0,
    0,
  );
  let guess = targetAsUtc;
  for (let i = 0; i < 4; i += 1) {
    const shown = getWallClockParts(guess, timeZone);
    const shownAsUtc = Date.UTC(
      shown.year,
      shown.month - 1,
      shown.day,
      shown.hour,
      shown.minute,
      shown.second,
      0,
    );
    const diff = targetAsUtc - shownAsUtc;
    if (diff === 0) {
      break;
    }
    guess += diff;
  }
  return guess;
}

export function startOfDayUtc(dateKey: string, timeZone: string): string {
  return new Date(localWallClockToUtcMs(dateKey, 0, 0, timeZone)).toISOString();
}

export function endOfDayExclusiveUtc(dateKey: string, timeZone: string): string {
  return startOfDayUtc(addDaysToDateKey(dateKey, 1), timeZone);
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key "${dateKey}".`);
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days, 12));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** ISO week start (Monday = 1 ... Sunday = 7). */
export function weekStartDateKey(dateKey: string, weekStartsOn = 1): string {
  const match = DATE_KEY_REGEX.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid date key "${dateKey}".`);
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  const day = date.getUTCDay(); // 0 = Sunday
  const diff = (day - weekStartsOn + 7) % 7;
  return addDaysToDateKey(dateKey, -diff);
}

export function monthStartDateKey(dateKey: string): string {
  return `${dateKey.slice(0, 7)}-01`;
}

export function monthEndDateKey(dateKey: string): string {
  const year = Number(dateKey.slice(0, 4));
  const month = Number(dateKey.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0, 12));
  return `${pad(last.getUTCFullYear(), 4)}-${pad(last.getUTCMonth() + 1)}-${pad(last.getUTCDate())}`;
}

export function listDateKeys(fromKey: string, toKey: string): string[] {
  const keys: string[] = [];
  let current = fromKey;
  let guard = 0;
  while (current <= toKey && guard < 4000) {
    keys.push(current);
    current = addDaysToDateKey(current, 1);
    guard += 1;
  }
  return keys;
}

/** Converts a date-key or ISO timestamp filter into a Cairo calendar date key. */
export function dateInputToDateKey(value: string, timeZone: string): string {
  if (DATE_KEY_REGEX.test(value)) {
    return value;
  }
  return toDateKey(Date.parse(value), timeZone);
}

export interface UtcRange {
  fromIso: string | null;
  toExclusiveIso: string | null;
}

/**
 * Resolves optional list `from`/`to` filters into a half-open UTC interval.
 * Date-only values expand to Cairo day boundaries; ISO timestamps are exact.
 */
export function resolveInstantRange(
  from: string | undefined,
  to: string | undefined,
  timeZone: string,
): UtcRange {
  let fromIso: string | null = null;
  let toExclusiveIso: string | null = null;
  if (from !== undefined) {
    fromIso = DATE_KEY_REGEX.test(from)
      ? startOfDayUtc(from, timeZone)
      : new Date(Date.parse(from)).toISOString();
  }
  if (to !== undefined) {
    toExclusiveIso = DATE_KEY_REGEX.test(to)
      ? endOfDayExclusiveUtc(to, timeZone)
      : new Date(Date.parse(to) + 1).toISOString();
  }
  if (fromIso !== null && toExclusiveIso !== null && Date.parse(fromIso) >= Date.parse(toExclusiveIso)) {
    throw new Error('The "from" filter must be earlier than the "to" filter.');
  }
  return { fromIso, toExclusiveIso };
}

export function nowIso(): string {
  return new Date().toISOString();
}
