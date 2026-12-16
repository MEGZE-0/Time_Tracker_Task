import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthGuards } from '../auth/middleware.js';
import { getAuthUser } from '../auth/middleware.js';
import type { Profile, Shift } from '../domain/types.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  addDaysToDateKey,
  endOfDayExclusiveUtc,
  resolveInstantRange,
  startOfDayUtc,
  weekStartDateKey,
} from '../lib/time.js';
import {
  dateFilterSchema,
  dateKeySchema,
  idParamSchema,
  paginationMeta,
  paginationSchema,
  parseOrThrow,
  shiftStatusSchema,
  timestampSchema,
  uuidSchema,
} from '../lib/validation.js';
import type { Repository } from '../repositories/types.js';

const myShiftsQuerySchema = z.object({
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
});

const adminShiftsQuerySchema = paginationSchema.extend({
  employee_id: uuidSchema.optional(),
  userId: uuidSchema.optional(),
  week: dateKeySchema.optional(),
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
  status: shiftStatusSchema.optional(),
});

const createShiftBodySchema = z.object({
  user_id: uuidSchema,
  planned_start: timestampSchema,
  planned_end: timestampSchema,
  location: z.string({ required_error: 'Location is required.' }).trim().min(1, 'Location is required.').max(160),
});

const patchShiftBodySchema = z
  .object({
    planned_start: timestampSchema.optional(),
    planned_end: timestampSchema.optional(),
    location: z.string().trim().min(1, 'Location cannot be empty.').max(160).optional(),
    status: shiftStatusSchema.optional(),
  })
  .refine(
    (data) =>
      data.planned_start !== undefined ||
      data.planned_end !== undefined ||
      data.location !== undefined ||
      data.status !== undefined,
    { message: 'At least one field must be provided to update a shift.' },
  );

export function registerShiftRoutes(
  app: FastifyInstance,
  repo: Repository,
  guards: AuthGuards,
  timezone: string,
): void {
  app.get(
    '/shifts/my',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Shifts'],
        security: [{ bearerAuth: [] }],
        description: 'Get the authenticated employee planned shifts with optional date-range filtering.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      const query = parseOrThrow(myShiftsQuerySchema, request.query);

      let range: { fromIso: string | null; toExclusiveIso: string | null };
      try {
        range = resolveInstantRange(query.from, query.to, timezone);
      } catch (err) {
        throw badRequest(err instanceof Error ? err.message : 'Invalid date range.');
      }

      const shifts = await repo.listShiftsForUserRange(user.id, range.fromIso, range.toExclusiveIso);
      return { data: shifts };
    },
  );

  app.get(
    '/shifts',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Shifts'],
        security: [{ bearerAuth: [] }],
        description: 'List shifts across employees with employee and week/date filters (admin/manager only).',
      },
    },
    async (request) => {
      const query = parseOrThrow(adminShiftsQuerySchema, request.query);

      let fromIso: string | null = null;
      let toExclusiveIso: string | null = null;

      if (query.week !== undefined) {
        const startKey = weekStartDateKey(query.week, 1);
        const endKey = addDaysToDateKey(startKey, 6);
        fromIso = startOfDayUtc(startKey, timezone);
        toExclusiveIso = endOfDayExclusiveUtc(endKey, timezone);
      } else {
        try {
          const range = resolveInstantRange(query.from, query.to, timezone);
          fromIso = range.fromIso;
          toExclusiveIso = range.toExclusiveIso;
        } catch (err) {
          throw badRequest(err instanceof Error ? err.message : 'Invalid date range.');
        }
      }

      const [pageRes, employees] = await Promise.all([
        repo.listShifts({
          userId: query.employee_id ?? query.userId,
          fromIso,
          toExclusiveIso,
          status: query.status,
          page: query.page,
          limit: query.limit,
        }),
        repo.listEmployees(),
      ]);

      const empMap = new Map<string, Profile>();
      for (const emp of employees) {
        empMap.set(emp.id, emp);
      }

      const data: Shift[] = pageRes.items.map((item) => {
        const emp = empMap.get(item.user_id);
        return emp ? { ...item, employee_name: emp.name } : item;
      });

      return {
        data,
        pagination: paginationMeta(pageRes.total, query.page, query.limit),
      };
    },
  );

  app.post(
    '/shifts',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Shifts'],
        security: [{ bearerAuth: [] }],
        description: 'Create a planned shift (admin/manager only).',
      },
    },
    async (request, reply) => {
      const body = parseOrThrow(createShiftBodySchema, request.body);

      const startMs = Date.parse(body.planned_start);
      const endMs = Date.parse(body.planned_end);
      if (endMs <= startMs) {
        throw badRequest('planned_end must be later than planned_start.');
      }

      const targetProfile = await repo.findProfileById(body.user_id);
      if (!targetProfile) {
        throw notFound('Target employee profile not found.');
      }

      const shift = await repo.createShift({
        user_id: body.user_id,
        planned_start: new Date(startMs).toISOString(),
        planned_end: new Date(endMs).toISOString(),
        location: body.location,
      });

      return reply.status(201).send({
        data: { ...shift, employee_name: targetProfile.name },
      });
    },
  );

  app.patch(
    '/shifts/:id',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Shifts'],
        security: [{ bearerAuth: [] }],
        description: 'Modify or cancel an existing planned shift (admin/manager only).',
      },
    },
    async (request) => {
      const params = parseOrThrow(idParamSchema, request.params);
      const body = parseOrThrow(patchShiftBodySchema, request.body);

      const existing = await repo.getShift(params.id);
      if (!existing) {
        throw notFound('Shift not found.');
      }

      const nextStart = body.planned_start
        ? new Date(Date.parse(body.planned_start)).toISOString()
        : existing.planned_start;
      const nextEnd = body.planned_end
        ? new Date(Date.parse(body.planned_end)).toISOString()
        : existing.planned_end;

      if (Date.parse(nextEnd) <= Date.parse(nextStart)) {
        throw badRequest('planned_end must be later than planned_start.');
      }

      const updated = await repo.updateShift(params.id, {
        planned_start: body.planned_start ? nextStart : undefined,
        planned_end: body.planned_end ? nextEnd : undefined,
        location: body.location,
        status: body.status,
      });
      if (!updated) {
        throw notFound('Shift not found.');
      }

      const profile = await repo.findProfileById(updated.user_id);
      return {
        data: profile ? { ...updated, employee_name: profile.name } : updated,
      };
    },
  );
}
