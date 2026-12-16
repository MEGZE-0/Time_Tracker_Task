import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthGuards } from '../auth/middleware.js';
import { getAuthUser } from '../auth/middleware.js';
import type { ShiftRecord } from '../domain/types.js';
import { toBreakRecord } from '../domain/types.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import {
  addDaysToDateKey,
  endOfDayExclusiveUtc,
  nowIso,
  resolveInstantRange,
  startOfDayUtc,
  toDateKey,
} from '../lib/time.js';
import {
  dateFilterSchema,
  entryStatusSchema,
  idParamSchema,
  paginationMeta,
  paginationSchema,
  parseOrThrow,
  timestampSchema,
  uuidSchema,
} from '../lib/validation.js';
import type { Repository } from '../repositories/types.js';
import { hydrateTimeEntries } from '../services/entry-hydrator.js';

const myEntriesQuerySchema = paginationSchema.extend({
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
  status: entryStatusSchema.optional(),
});

const adminEntriesQuerySchema = paginationSchema.extend({
  employee_id: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
  status: entryStatusSchema.optional(),
});

const correctEntryBodySchema = z.object({
  clock_in: timestampSchema.optional(),
  clock_out: timestampSchema.optional(),
  correction_note: z
    .string({ required_error: 'A non-empty correction_note is required.' })
    .trim()
    .min(1, 'A non-empty correction_note is required.')
    .max(500, 'correction_note is too long.'),
});

const offlineActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('clock-in'), id: uuidSchema, entryId: uuidSchema, occurredAt: timestampSchema }),
  z.object({ kind: z.literal('clock-out'), id: uuidSchema, entryId: uuidSchema, occurredAt: timestampSchema }),
  z.object({ kind: z.literal('start-break'), id: uuidSchema, entryId: uuidSchema, breakId: uuidSchema, occurredAt: timestampSchema }),
  z.object({ kind: z.literal('end-break'), id: uuidSchema, entryId: uuidSchema, breakId: uuidSchema, occurredAt: timestampSchema }),
]);

/**
 * Selects the best applicable non-cancelled shift for an employee clocking in at `clockInIso`.
 * Considers shifts starting on the previous, current, or next Cairo calendar day to support overnight shifts.
 */
function pickApplicableShift(
  shifts: readonly ShiftRecord[],
  clockInIso: string,
  timezone: string,
): ShiftRecord | null {
  const clockInMs = Date.parse(clockInIso);
  const cairoToday = toDateKey(clockInMs, timezone);

  const candidates = shifts.filter((shift) => {
    if (shift.status !== 'scheduled') return false;
    const startMs = Date.parse(shift.planned_start);
    const endMs = Date.parse(shift.planned_end);
    const shiftDateKey = toDateKey(startMs, timezone);

    // Active window: within 4 hours before planned_start up to planned_end + 2 hours, or matching Cairo calendar day
    const inWindow = clockInMs >= startMs - 4 * 3600_000 && clockInMs <= endMs + 2 * 3600_000;
    return inWindow || shiftDateKey === cairoToday;
  });

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort(
    (a, b) =>
      Math.abs(Date.parse(a.planned_start) - clockInMs) -
      Math.abs(Date.parse(b.planned_start) - clockInMs),
  );
  return candidates[0] ?? null;
}

export function registerTimeEntryRoutes(
  app: FastifyInstance,
  repo: Repository,
  guards: AuthGuards,
  timezone: string,
): void {
  app.post('/time-entries/offline-sync', { preHandler: guards.requireAuth }, async (request) => {
    const user = getAuthUser(request);
    const action = parseOrThrow(offlineActionSchema, request.body);
    const time = Date.parse(action.occurredAt);
    if (time > Date.now() + 5 * 60_000) {
      throw badRequest('The recorded time is ahead of the server. Check the device clock.');
    }
    let shiftId: string | null = null;
    if (action.kind === 'clock-in') {
      const day = toDateKey(time, timezone);
      const shifts = await repo.listShiftsForUserRange(
        user.id,
        startOfDayUtc(addDaysToDateKey(day, -1), timezone),
        endOfDayExclusiveUtc(addDaysToDateKey(day, 1), timezone),
      );
      shiftId = pickApplicableShift(shifts, action.occurredAt, timezone)?.id ?? null;
    }
    await repo.syncAttendanceAction(user.id, action, shiftId);
    return { id: action.id };
  });

  app.get(
    '/time-entries/active',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Get the authenticated employee active (open) time entry, today shift, and break rules.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      const serverTime = nowIso();
      const todayKey = toDateKey(serverTime, timezone);
      const fromIso = startOfDayUtc(todayKey, timezone);
      const toExclusiveIso = endOfDayExclusiveUtc(todayKey, timezone);

      const [active, todayShifts, breakRules] = await Promise.all([
        repo.getActiveEntry(user.id),
        repo.listShiftsForUserRange(user.id, fromIso, toExclusiveIso),
        repo.listBreakRules(true),
      ]);

      const todayShift = todayShifts.find((s) => s.status === 'scheduled') ?? null;
      if (!active) {
        return {
          activeEntry: null,
          todayShift,
          breakRules,
          serverTime,
        };
      }
      const [hydrated] = await hydrateTimeEntries(repo, [active], { now: serverTime });
      return {
        activeEntry: hydrated ?? null,
        todayShift,
        breakRules,
        serverTime,
      };
    },
  );

  app.post(
    '/time-entries/clock-in',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Clock in using a server-generated timestamp and link to today applicable shift if scheduled.',
      },
    },
    async (request, reply) => {
      const user = getAuthUser(request);
      const serverNow = nowIso();

      const todayKey = toDateKey(serverNow, timezone);
      const fromIso = startOfDayUtc(addDaysToDateKey(todayKey, -1), timezone);
      const toExclusiveIso = endOfDayExclusiveUtc(addDaysToDateKey(todayKey, 1), timezone);

      const candidateShifts = await repo.listShiftsForUserRange(user.id, fromIso, toExclusiveIso);
      const shift = pickApplicableShift(candidateShifts, serverNow, timezone);

      const created = await repo.clockInAtomic(user.id, shift?.id ?? null, serverNow);
      const [hydrated] = await hydrateTimeEntries(repo, [created], { now: serverNow });
      return reply.status(201).send({ data: hydrated });
    },
  );

  app.post(
    '/time-entries/clock-out',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Clock out of the active time entry (requires ending any active break first).',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      const serverNow = nowIso();

      const closed = await repo.clockOutAtomic(user.id, serverNow);
      const [hydrated] = await hydrateTimeEntries(repo, [closed], { now: serverNow });
      return { data: hydrated };
    },
  );

  app.post(
    '/time-entries/:id/breaks',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Breaks'],
        security: [{ bearerAuth: [] }],
        description: 'Start a break on an authorized open time entry.',
      },
    },
    async (request, reply) => {
      const user = getAuthUser(request);
      const params = parseOrThrow(idParamSchema, request.params);
      const serverNow = nowIso();

      const created = await repo.startBreakAtomic(params.id, user.id, serverNow);
      return reply.status(201).send({ data: toBreakRecord(created) });
    },
  );

  app.patch(
    '/breaks/:id/end',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Breaks'],
        security: [{ bearerAuth: [] }],
        description: 'End an authorized running break.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      const params = parseOrThrow(idParamSchema, request.params);
      const serverNow = nowIso();

      const ended = await repo.endBreakAtomic(params.id, user.id, serverNow);
      return { data: toBreakRecord(ended) };
    },
  );

  app.get(
    '/time-entries/my',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Get paginated time entries for the authenticated employee.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      const query = parseOrThrow(myEntriesQuerySchema, request.query);

      let range: { fromIso: string | null; toExclusiveIso: string | null };
      try {
        range = resolveInstantRange(query.from, query.to, timezone);
      } catch (err) {
        throw badRequest(err instanceof Error ? err.message : 'Invalid date range.');
      }

      const pageRes = await repo.listEntries({
        userId: user.id,
        fromIso: range.fromIso,
        toExclusiveIso: range.toExclusiveIso,
        status: query.status,
        page: query.page,
        limit: query.limit,
      });

      const data = await hydrateTimeEntries(repo, pageRes.items);
      return {
        data,
        pagination: paginationMeta(pageRes.total, query.page, query.limit),
      };
    },
  );

  app.get(
    '/time-entries',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'List time entries across employees with filters and pagination (admin/manager only).',
      },
    },
    async (request) => {
      const query = parseOrThrow(adminEntriesQuerySchema, request.query);

      let range: { fromIso: string | null; toExclusiveIso: string | null };
      try {
        range = resolveInstantRange(query.from, query.to, timezone);
      } catch (err) {
        throw badRequest(err instanceof Error ? err.message : 'Invalid date range.');
      }

      const pageRes = await repo.listEntries({
        userId: query.employee_id ?? query.userId,
        fromIso: range.fromIso,
        toExclusiveIso: range.toExclusiveIso,
        status: query.status,
        page: query.page,
        limit: query.limit,
      });

      const data = await hydrateTimeEntries(repo, pageRes.items, { includeEmployeeInfo: true });
      return {
        data,
        pagination: paginationMeta(pageRes.total, query.page, query.limit),
      };
    },
  );

  app.patch(
    '/time-entries/:id',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Correct a time entry with a mandatory non-empty correction note (admin/manager only).',
      },
    },
    async (request) => {
      const admin = getAuthUser(request);
      const params = parseOrThrow(idParamSchema, request.params);
      const body = parseOrThrow(correctEntryBodySchema, request.body);

      const existing = await repo.getEntry(params.id);
      if (!existing) {
        throw notFound('Time entry not found.');
      }

      const nextClockIn = body.clock_in
        ? new Date(Date.parse(body.clock_in)).toISOString()
        : existing.clock_in;
      const nextClockOut = body.clock_out
        ? new Date(Date.parse(body.clock_out)).toISOString()
        : existing.clock_out;

      const inMs = Date.parse(nextClockIn);
      if (nextClockOut !== null && Date.parse(nextClockOut) <= inMs) {
        throw badRequest('Corrected clock_out must be later than clock_in.');
      }

      // Validate that corrected times do not leave an active break open past clock_out
      const breaks = await repo.listBreaksForEntries([existing.id]);
      for (const b of breaks) {
        if (nextClockOut !== null && b.end_at === null) {
          throw conflict('Cannot set clock_out while a break on this entry is still active.');
        }
      }

      const updated = await repo.updateEntry(existing.id, {
        clock_in: body.clock_in ? nextClockIn : undefined,
        clock_out: body.clock_out ? nextClockOut : undefined,
        status: 'corrected',
        corrected_by: admin.id,
        correction_note: body.correction_note,
        corrected_at: nowIso(),
      });
      if (!updated) {
        throw notFound('Time entry not found.');
      }

      const [hydrated] = await hydrateTimeEntries(repo, [updated], { includeEmployeeInfo: true });
      return { data: hydrated };
    },
  );

  app.patch(
    '/time-entries/:id/approve',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Time Entries'],
        security: [{ bearerAuth: [] }],
        description: 'Approve a completed time entry, preserving correction metadata (admin/manager only).',
      },
    },
    async (request) => {
      const admin = getAuthUser(request);
      const params = parseOrThrow(idParamSchema, request.params);

      const existing = await repo.getEntry(params.id);
      if (!existing) {
        throw notFound('Time entry not found.');
      }
      if (existing.clock_out === null) {
        throw conflict('Cannot approve an open time entry. Employee must clock out first.');
      }

      const approved = await repo.approveEntry(existing.id, admin.id, nowIso());
      if (!approved) {
        throw notFound('Time entry not found.');
      }

      const [hydrated] = await hydrateTimeEntries(repo, [approved], { includeEmployeeInfo: true });
      return { data: hydrated };
    },
  );
}
