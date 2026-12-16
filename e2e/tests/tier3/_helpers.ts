import { expect, vi } from 'vitest';
import type { ApiResponse, TimeTrackerClient } from '../../src/client.js';
import { toCairoDateKey } from '../../src/assertions.js';
import type { Credentials, TimeEntry } from '../../src/types.js';

export const BUSINESS_TZ = 'Africa/Cairo';

/**
 * Valid 1x1 transparent PNG (67 bytes) for opaque-box avatar upload tests.
 */
export const TINY_VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

export const TINY_VALID_PNG_BASE64 = Buffer.from(TINY_VALID_PNG_BYTES).toString('base64');

function parseWallClockParts(
  epochMs: number,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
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
  const parts = formatter.formatToParts(new Date(epochMs));
  const getPart = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((p) => p.type === type)?.value;
    if (!raw) {
      throw new Error(`Missing "${type}" part for timezone "${timeZone}".`);
    }
    return Number(raw);
  };
  return {
    year: getPart('year'),
    month: getPart('month'),
    day: getPart('day'),
    hour: getPart('hour') % 24,
    minute: getPart('minute'),
    second: getPart('second'),
  };
}

/**
 * DST-aware conversion of a local wall-clock date/time in `Africa/Cairo` (or given TZ)
 * into an ISO-8601 UTC timestamp string. Never hardcodes `+02:00`.
 */
export function cairoLocalToUtcIso(
  dateKey: string,
  hour: number,
  minute: number,
  timeZone = BUSINESS_TZ,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD dateKey: "${dateKey}".`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  let guessMs = targetAsUtc;
  for (let i = 0; i < 3; i += 1) {
    const shown = parseWallClockParts(guessMs, timeZone);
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
    guessMs += diff;
  }

  return new Date(guessMs).toISOString();
}

export function addCairoDays(dateKey: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD dateKey: "${dateKey}".`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0, 0));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${da}`;
}

export function getCairoWallClock(
  nowMs: number,
  timeZone = BUSINESS_TZ,
): { dateKey: string; hour: number; minute: number } {
  const parts = parseWallClockParts(nowMs, timeZone);
  const dateKey = `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  return { dateKey, hour: parts.hour, minute: parts.minute };
}

/**
 * Builds a shift anchored to `toCairoDateKey(nowMs)` so `planned_start` always falls on
 * today's `Africa/Cairo` calendar date and within `[planned_start - 4h, planned_end]`
 * around `nowMs`, even near Cairo midnight.
 */
export function buildSameCairoDayShift(
  nowMs: number,
  startOffsetMin: number,
  durationMin: number,
  timeZone = BUSINESS_TZ,
): { planned_start: string; planned_end: string; cairoDateKey: string } {
  if (durationMin <= 0) {
    throw new Error(`durationMin must be > 0, got ${durationMin}.`);
  }
  const cairoDateKey = toCairoDateKey(nowMs, timeZone);
  const dayStartMs = Date.parse(cairoLocalToUtcIso(cairoDateKey, 0, 0, timeZone));
  const dayEndMs = Date.parse(cairoLocalToUtcIso(cairoDateKey, 23, 59, timeZone));

  let startMs = nowMs + startOffsetMin * 60_000;
  if (startMs < dayStartMs) {
    startMs = dayStartMs;
  } else if (startMs > dayEndMs) {
    startMs = dayEndMs;
  }
  const endMs = startMs + durationMin * 60_000;

  return {
    planned_start: new Date(startMs).toISOString(),
    planned_end: new Date(endMs).toISOString(),
    cairoDateKey,
  };
}

export interface FakeDateController {
  nowMs: () => number;
  advanceMinutes: (minutes: number) => number;
  setTime: (targetMs: number) => number;
  restore: () => void;
}

/**
 * Fakes ONLY `Date` (preserving `setTimeout`/`AbortSignal.timeout`/Fastify I/O timers)
 * and enforces strictly forward progression for `memory`-mode break duration tests.
 */
export function createFakeDateController(initialNowMs: number): FakeDateController {
  let currentMs = initialNowMs;
  vi.useFakeTimers({ toFake: ['Date'], now: initialNowMs });

  return {
    nowMs: () => currentMs,
    advanceMinutes: (minutes: number) => {
      if (minutes < 0) {
        throw new Error(`Fake Date must advance strictly forward; received ${minutes}m.`);
      }
      currentMs += Math.round(minutes * 60_000);
      vi.setSystemTime(currentMs);
      return currentMs;
    },
    setTime: (targetMs: number) => {
      if (targetMs < currentMs) {
        throw new Error(
          `Fake Date must move strictly forward (${targetMs} < ${currentMs}).`,
        );
      }
      currentMs = targetMs;
      vi.setSystemTime(currentMs);
      return currentMs;
    },
    restore: () => {
      vi.useRealTimers();
    },
  };
}

/**
 * Ensures a valid JWT when fake `Date` advances beyond 10 minutes.
 */
export async function loginFreshToken(
  client: TimeTrackerClient,
  credentials: Credentials,
): Promise<string> {
  const loginRes = await client.login(credentials);
  expect(loginRes.status, `Login failed for ${credentials.email}: ${loginRes.rawText}`).toBe(200);
  expect(loginRes.data.accessToken).toBeTruthy();
  return loginRes.data.accessToken;
}

/**
 * Runs a break-duration simulation in `memory` mode using `Date`-only fake timers
 * inside `try / finally`, automatically re-logging in when advancing > 10 minutes
 * and restoring real timers before Admin verification.
 */
export async function simulateBreakDurationsInMemory(params: {
  client: TimeTrackerClient;
  credentials: Credentials;
  breakDurationsMin: number[];
  totalShiftMinutes: number;
  gapBeforeFirstBreakMin?: number;
  gapBetweenBreaksMin?: number;
  startAtMs?: number;
}): Promise<{ entry: TimeEntry; startMs: number; endMs: number }> {
  const startAtMs = params.startAtMs ?? Date.now();
  const gapBefore = params.gapBeforeFirstBreakMin ?? 5;
  const gapBetween = params.gapBetweenBreaksMin ?? 5;
  const controller = createFakeDateController(startAtMs);

  let activeToken = await loginFreshToken(params.client, params.credentials);
  let minutesSinceLastLogin = 0;

  const advanceAndRefreshIfNeeded = async (minutes: number): Promise<void> => {
    controller.advanceMinutes(minutes);
    minutesSinceLastLogin += minutes;
    if (minutesSinceLastLogin >= 10) {
      activeToken = await loginFreshToken(params.client, params.credentials);
      minutesSinceLastLogin = 0;
    }
  };

  try {
    const clockInRes = await params.client.clockIn(activeToken);
    expect(clockInRes.status, `clockIn failed: ${clockInRes.rawText}`).toBe(201);
    const entryId = clockInRes.data.data.id;

    let elapsedMin = 0;
    for (let i = 0; i < params.breakDurationsMin.length; i += 1) {
      const waitMin = i === 0 ? gapBefore : gapBetween;
      await advanceAndRefreshIfNeeded(waitMin);
      elapsedMin += waitMin;

      const startBrkRes = await params.client.startBreak(entryId, activeToken);
      expect(startBrkRes.status, `startBreak #${i + 1} failed: ${startBrkRes.rawText}`).toBe(201);

      const breakMin = params.breakDurationsMin[i]!;
      await advanceAndRefreshIfNeeded(breakMin);
      elapsedMin += breakMin;

      const endBrkRes = await params.client.endBreak(startBrkRes.data.data.id, activeToken);
      expect(endBrkRes.status, `endBreak #${i + 1} failed: ${endBrkRes.rawText}`).toBe(200);
    }

    const remainingMin = Math.max(1, params.totalShiftMinutes - elapsedMin);
    await advanceAndRefreshIfNeeded(remainingMin);

    const clockOutRes = await params.client.clockOut(activeToken);
    expect(clockOutRes.status, `clockOut failed: ${clockOutRes.rawText}`).toBe(200);
    return {
      entry: clockOutRes.data.data,
      startMs: startAtMs,
      endMs: controller.nowMs(),
    };
  } finally {
    controller.restore();
  }
}

export function requireItem<T>(items: readonly T[], index: number, label: string): T {
  const item = items[index];
  if (item === undefined) {
    throw new Error(`Expected item at index ${index} for ${label}, but array length is ${items.length}.`);
  }
  return item;
}

export function expectApiStatus<T>(
  res: ApiResponse<T>,
  expectedStatus: number,
  label: string,
): ApiResponse<T> {
  expect(
    res.status,
    `${label} expected HTTP ${expectedStatus}, got ${res.status}: ${res.rawText}`,
  ).toBe(expectedStatus);
  return res;
}
