import type { ApiResponse } from './client.js';
import type { ErrorEnvelope, Paginated } from './types.js';

const ISO_UTC_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const FORMULA_DANGEROUS_PREFIXES = new Set(['=', '+', '-', '@', '\t', '\r']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function assertErrorEnvelope(
  res: ApiResponse<unknown>,
  expectedStatus?: number | number[],
): ErrorEnvelope {
  if (expectedStatus !== undefined) {
    const allowed = Array.isArray(expectedStatus) ? expectedStatus : [expectedStatus];
    if (!allowed.includes(res.status)) {
      throw new Error(
        `Expected HTTP status ${allowed.join(' or ')}, got ${res.status}. Body: ${res.rawText}`,
      );
    }
  } else if (res.status < 400 || res.status >= 600) {
    throw new Error(`Expected 4xx/5xx error status, got ${res.status}. Body: ${res.rawText}`);
  }

  if (!isPlainObject(res.data)) {
    throw new Error(
      `Expected JSON object error envelope for status ${res.status}, got: ${res.rawText}`,
    );
  }

  const { statusCode, error, message } = res.data;
  if (statusCode !== res.status) {
    throw new Error(
      `Error envelope statusCode (${String(statusCode)}) does not match HTTP status (${res.status}).`,
    );
  }
  if (typeof error !== 'string' || error.trim().length === 0) {
    throw new Error(`Error envelope "error" must be a non-empty string, got: ${String(error)}`);
  }
  if (typeof message !== 'string' || message.trim().length === 0) {
    throw new Error(`Error envelope "message" must be a non-empty string, got: ${String(message)}`);
  }

  return { statusCode, error, message };
}

export function assertPaginationEnvelope<T = unknown>(
  res: ApiResponse<unknown>,
  expectedPage?: number,
  expectedLimit?: number,
  itemValidator?: (item: unknown, index: number) => void,
): Paginated<T> {
  if (res.status !== 200) {
    throw new Error(`Expected HTTP 200 for paginated response, got ${res.status}: ${res.rawText}`);
  }
  if (!isPlainObject(res.data)) {
    throw new Error(`Expected JSON object for paginated response, got: ${res.rawText}`);
  }

  const data = res.data['data'];
  const pagination = res.data['pagination'];

  if (!Array.isArray(data)) {
    throw new Error(`Paginated response "data" must be an array.`);
  }
  if (!isPlainObject(pagination)) {
    throw new Error(`Paginated response missing "pagination" object.`);
  }

  const { page, limit, total, totalPages } = pagination;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1) {
    throw new Error(`Pagination "page" must be an integer >= 1, got: ${String(page)}`);
  }
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) {
    throw new Error(`Pagination "limit" must be an integer >= 1, got: ${String(limit)}`);
  }
  if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) {
    throw new Error(`Pagination "total" must be an integer >= 0, got: ${String(total)}`);
  }
  if (typeof totalPages !== 'number' || !Number.isInteger(totalPages) || totalPages < 0) {
    throw new Error(`Pagination "totalPages" must be an integer >= 0, got: ${String(totalPages)}`);
  }

  if (expectedPage !== undefined && page !== expectedPage) {
    throw new Error(`Expected pagination.page=${expectedPage}, got ${page}.`);
  }
  if (expectedLimit !== undefined && limit !== expectedLimit) {
    throw new Error(`Expected pagination.limit=${expectedLimit}, got ${limit}.`);
  }

  if (data.length > limit) {
    throw new Error(`Paginated response returned ${data.length} items, exceeding limit=${limit}.`);
  }

  if (total === 0) {
    if (totalPages !== 0 && totalPages !== 1) {
      throw new Error(`Expected totalPages to be 0 or 1 when total=0, got ${totalPages}.`);
    }
  } else {
    const computedTotalPages = Math.ceil(total / limit);
    if (totalPages !== computedTotalPages) {
      throw new Error(
        `Expected totalPages=${computedTotalPages} for total=${total}, limit=${limit}, got ${totalPages}.`,
      );
    }
  }

  if (itemValidator) {
    data.forEach((item, index) => itemValidator(item, index));
  }

  return res.data as unknown as Paginated<T>;
}

export function assertIsoUtcTimestamp(value: unknown, label = 'timestamp'): string {
  if (typeof value !== 'string' || !ISO_UTC_REGEX.test(value)) {
    throw new Error(
      `Expected ${label} to be an ISO-8601 UTC timestamp ending in "Z", got: ${String(value)}`,
    );
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new Error(`Expected ${label} to be a valid date, got: ${value}`);
  }
  // Verify calendar validity (e.g., reject 2026-02-30T00:00:00.000Z)
  const roundTrip = new Date(ms).toISOString();
  if (roundTrip.slice(0, 19) !== value.slice(0, 19)) {
    throw new Error(`Expected ${label} to be a real calendar date/time, got: ${value}`);
  }
  return value;
}

export function toCairoDateKey(
  isoUtcOrDate: Date | string | number,
  timeZone = 'Africa/Cairo',
): string {
  const date = isoUtcOrDate instanceof Date ? isoUtcOrDate : new Date(isoUtcOrDate);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`Invalid date passed to toCairoDateKey: ${String(isoUtcOrDate)}`);
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error(`Failed to format date parts for timezone "${timeZone}".`);
  }
  return `${year}-${month}-${day}`;
}

export function parseCsv(csvText: string): string[][] {
  const input = csvText.startsWith('\uFEFF') ? csvText.slice(1) : csvText;
  if (input.length === 0) {
    return [];
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false;

  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;

    if (inQuotes) {
      if (ch === '"') {
        const next = input[i + 1];
        if (next === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        // After closing quote, only comma, newline, or EOF is valid in RFC-4180
        const afterClose = input[i];
        if (
          afterClose !== undefined &&
          afterClose !== ',' &&
          afterClose !== '\r' &&
          afterClose !== '\n'
        ) {
          throw new Error(`Unexpected character "${afterClose}" after closing quote in CSV.`);
        }
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      if (fieldStarted) {
        throw new Error('Unexpected quote inside unquoted CSV field.');
      }
      inQuotes = true;
      fieldStarted = true;
      i += 1;
      continue;
    }

    if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 2;
      } else {
        i += 1;
      }
      // Ignore single trailing newline at EOF
      if (i === input.length) {
        return rows;
      }
      continue;
    }

    field += ch;
    fieldStarted = true;
    i += 1;
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted field in CSV.');
  }

  row.push(field);
  rows.push(row);
  return rows;
}

export function isFormulaSafeCell(cell: string): boolean {
  if (cell.length === 0) {
    return true;
  }
  const firstChar = cell[0]!;
  // Neutralized with a leading single quote is safe
  if (firstChar === "'") {
    return true;
  }
  return !FORMULA_DANGEROUS_PREFIXES.has(firstChar);
}

export function assertCsvFormulaSafe(csvText: string): string[][] {
  const rows = parseCsv(csvText);
  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx]!;
    for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
      const cell = row[colIdx]!;
      if (!isFormulaSafeCell(cell)) {
        throw new Error(
          `CSV formula-injection vulnerability at row ${rowIdx + 1}, col ${colIdx + 1}: unescaped cell "${cell}"`,
        );
      }
    }
  }
  return rows;
}

export function decodeJwtPayload<T extends Record<string, unknown> = Record<string, unknown>>(
  token: string,
): T {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error(`Invalid JWT format: expected 3 segments, got ${parts.length}.`);
  }
  const payloadSegment = parts[1]!;
  if (payloadSegment.length === 0) {
    throw new Error('Invalid JWT format: empty payload segment.');
  }
  const jsonText = Buffer.from(payloadSegment, 'base64url').toString('utf8');
  const parsed: unknown = JSON.parse(jsonText);
  if (!isPlainObject(parsed)) {
    throw new Error('Decoded JWT payload is not a JSON object.');
  }
  return parsed as T;
}
