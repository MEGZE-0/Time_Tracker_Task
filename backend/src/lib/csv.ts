const FORMULA_DANGEROUS_PREFIXES = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Neutralizes spreadsheet formula injection by prefixing user-controlled values
 * that start with a formula-trigger character with a single quote.
 */
export function sanitizeCsvCell(value: string): string {
  if (value.length === 0) {
    return value;
  }
  const first = value[0];
  if (first !== undefined && FORMULA_DANGEROUS_PREFIXES.has(first)) {
    return `'${value}`;
  }
  return value;
}

/** RFC-4180 escaping. */
export function escapeCsvCell(value: string): string {
  const safe = sanitizeCsvCell(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\r\n') + '\r\n';
}

export function isValidExportStoragePath(storagePath: string): boolean {
  return /^exports\/[A-Za-z0-9._-]+\.csv$/.test(storagePath);
}
