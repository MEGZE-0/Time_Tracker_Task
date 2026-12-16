import { z } from 'zod';
import { badRequest } from './errors.js';
import { isDateInput, isDateKey } from './time.js';

export function parseOrThrow<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const path = issue && issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
    throw badRequest(`${path}${issue?.message ?? 'Invalid request data.'}`);
  }
  return result.data as z.infer<T>;
}

export const uuidSchema = z.string().uuid('Must be a valid UUID.');

export const emailSchema = z
  .string({ required_error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .email('Must be a valid email address.')
  .max(254, 'Email is too long.');

export const passwordSchema = z
  .string({ required_error: 'Password is required.' })
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be at most 72 characters.')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter.')
  .regex(/\d/, 'Password must contain at least one number.');

export const nameSchema = z
  .string({ required_error: 'Name is required.' })
  .trim()
  .min(2, 'Name must be at least 2 characters.')
  .max(120, 'Name must be at most 120 characters.');

export const timestampSchema = z
  .string()
  .trim()
  .refine((value) => isDateInput(value), 'Must be a valid ISO-8601 timestamp.');

export const dateFilterSchema = z
  .string()
  .trim()
  .refine((value) => isDateInput(value), 'Must be a valid date (YYYY-MM-DD) or ISO-8601 timestamp.');

export const dateKeySchema = z
  .string()
  .trim()
  .refine((value) => isDateKey(value), 'Must be a valid calendar date (YYYY-MM-DD).');

export const paginationSchema = z.object({
  page: z.coerce.number().int('page must be an integer.').min(1, 'page must be >= 1.').default(1),
  limit: z.coerce
    .number()
    .int('limit must be an integer.')
    .min(1, 'limit must be >= 1.')
    .max(100, 'limit must be <= 100.')
    .default(20),
});

export const idParamSchema = z.object({ id: uuidSchema });

export const roleSchema = z.enum(['employee', 'admin', 'manager']);
export const shiftStatusSchema = z.enum(['scheduled', 'cancelled']);
export const entryStatusSchema = z.enum(['pending', 'approved', 'corrected']);
export const reportPeriodSchema = z.enum(['day', 'week', 'month']);

export interface Pagination {
  page: number;
  limit: number;
}

export function paginationMeta(total: number, page: number, limit: number) {
  return {
    page,
    limit,
    total,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
  };
}

export function isPostgresUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as Record<string, unknown>;
  return record['code'] === '23505';
}
