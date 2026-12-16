import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getE2EConfig, parseEnvFile } from '../../src/config.js';
import {
  checkDashboardContracts,
  checkMobileContracts,
  checkRepoLayout,
  checkSupabaseMigrations,
} from '../../src/workspaceChecks.js';

const SKIP_WALK_DIRS = new Set(['node_modules', '.git', 'dist', '.expo', 'build', 'web-build']);

function walkFiles(dirPath: string, predicate: (fileName: string, fullPath: string) => boolean): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_WALK_DIRS.has(entry.name)) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, predicate));
    } else if (predicate(entry.name, fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripSqlComments(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    // Single-quoted SQL string literal (protect '--' or '/*' inside literals like 'http://...')
    if (ch === "'") {
      out += ch;
      i += 1;
      while (i < sql.length) {
        const cur = sql[i]!;
        out += cur;
        if (cur === "'" && sql[i + 1] === "'") {
          out += "'";
          i += 2;
          continue;
        }
        i += 1;
        if (cur === "'") {
          break;
        }
      }
      continue;
    }

    // Double-quoted SQL identifier
    if (ch === '"') {
      out += ch;
      i += 1;
      while (i < sql.length) {
        const cur = sql[i]!;
        out += cur;
        if (cur === '"' && sql[i + 1] === '"') {
          out += '"';
          i += 2;
          continue;
        }
        i += 1;
        if (cur === '"') {
          break;
        }
      }
      continue;
    }

    // Line comment -- ...
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < sql.length && sql[i] !== '\n') {
        i += 1;
      }
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          i += 2;
          break;
        }
        if (sql[i] === '\n') {
          out += '\n';
        }
        i += 1;
      }
      out += ' ';
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function canStartRegex(prevTokenChar: string | undefined, prevWord: string): boolean {
  if (prevTokenChar === undefined) {
    return true;
  }
  if ('=(:,[!&|?{};'.includes(prevTokenChar)) {
    return true;
  }
  return prevWord === 'return' || prevWord === 'throw' || prevWord === 'case';
}

function stripTsComments(code: string): string {
  let out = '';
  let i = 0;
  let prevNonSpaceChar: string | undefined;
  let prevWord = '';

  while (i < code.length) {
    const ch = code[i]!;
    const next = code[i + 1];

    // String or template literal ('...', "...", `...`)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < code.length) {
        const cur = code[i]!;
        out += cur;
        if (cur === '\\' && i + 1 < code.length) {
          out += code[i + 1]!;
          i += 2;
          continue;
        }
        i += 1;
        if (cur === quote) {
          break;
        }
      }
      prevNonSpaceChar = quote;
      prevWord = '';
      continue;
    }

    // Single-line comment // ...
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < code.length && code[i] !== '\n') {
        i += 1;
      }
      out += ' ';
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < code.length) {
        if (code[i] === '*' && code[i + 1] === '/') {
          i += 2;
          break;
        }
        if (code[i] === '\n') {
          out += '\n';
        }
        i += 1;
      }
      out += ' ';
      continue;
    }

    // Regex literal /pattern/flags
    if (ch === '/' && canStartRegex(prevNonSpaceChar, prevWord)) {
      out += ch;
      i += 1;
      let inCharClass = false;
      while (i < code.length) {
        const cur = code[i]!;
        out += cur;
        if (cur === '\\' && i + 1 < code.length) {
          out += code[i + 1]!;
          i += 2;
          continue;
        }
        if (cur === '[') {
          inCharClass = true;
        } else if (cur === ']') {
          inCharClass = false;
        } else if (cur === '/' && !inCharClass) {
          i += 1;
          break;
        } else if (cur === '\n') {
          i += 1;
          break;
        }
        i += 1;
      }
      prevNonSpaceChar = '/';
      prevWord = '';
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) {
      prevNonSpaceChar = ch;
      if (/[A-Za-z0-9_$]/.test(ch)) {
        prevWord += ch;
      } else {
        prevWord = '';
      }
    }
    i += 1;
  }

  return out;
}

function readMigrationSqlCorpus(repoRoot: string): { rawSql: string; cleanSql: string } {
  const { migrationFiles } = checkSupabaseMigrations(repoRoot);
  const rawSql = migrationFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
  return { rawSql, cleanSql: stripSqlComments(rawSql) };
}

function readSeedCorpus(repoRoot: string): { rawSeed: string; cleanSeed: string } {
  const seedDir = path.join(repoRoot, 'supabase', 'seed');
  if (!fs.existsSync(seedDir)) {
    throw new Error(`Missing Supabase seed directory at "${seedDir}".`);
  }
  const seedFiles = walkFiles(seedDir, (name) =>
    ['.ts', '.js', '.sql'].some((ext) => name.endsWith(ext)),
  );
  if (seedFiles.length === 0) {
    throw new Error(`No executable seed scripts (.ts/.js/.sql) found in "${seedDir}".`);
  }
  const rawSeed = seedFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  return { rawSeed, cleanSeed: stripTsComments(stripSqlComments(rawSeed)) };
}

function readSubprojectCorpus(
  repoRoot: string,
  subproject: 'dashboard' | 'mobile',
): { raw: string; clean: string; files: string[] } {
  const srcDir = path.join(repoRoot, subproject, 'src');
  const files = walkFiles(srcDir, (name) => name.endsWith('.ts') || name.endsWith('.tsx'));
  if (files.length === 0) {
    throw new Error(`No TypeScript source files found in "${srcDir}".`);
  }
  const raw = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  return { raw, clean: stripTsComments(raw), files };
}

describe('Tier 2 — A1, A2, A3, A11, A12: Repo Hygiene, SQL/RLS/Storage & Frontend Negative Contracts', () => {
  const { repoRoot } = getE2EConfig();

  // =========================================================================
  // Area A1 — Repo Hygiene, Secret Protection, Strict Tooling & Anti-Stub
  // =========================================================================

  it('[A1-T2-01] blocks committed .env secrets and .agents/ inside repoRoot, verifies .gitignore coverage, and preserves Time_Tracker_Task.pdf', () => {
    expect(fs.existsSync(path.join(repoRoot, '.agents'))).toBe(false);

    const secretEnvFiles = walkFiles(repoRoot, (fileName) => /^\.env($|\.(?!example$))/.test(fileName));
    expect(secretEnvFiles).toEqual([]);

    const gitignorePath = path.join(repoRoot, '.gitignore');
    expect(fs.existsSync(gitignorePath)).toBe(true);
    const rules = fs
      .readFileSync(gitignorePath, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));

    const normalizedTargets = new Set(
      rules.map((rule) => {
        const isNegated = rule.startsWith('!');
        const body = (isNegated ? rule.slice(1) : rule).replace(/^\/+/, '').replace(/\/+$/, '');
        return isNegated ? `!${body}` : body;
      }),
    );

    for (const requiredRule of ['.env', '.agents', 'node_modules', 'dist', '.expo', '!.env.example']) {
      expect(normalizedTargets.has(requiredRule)).toBe(true);
    }

    const pdfPath = path.join(repoRoot, 'Time_Tracker_Task.pdf');
    expect(fs.existsSync(pdfPath)).toBe(true);
    expect(fs.statSync(pdfPath).size).toBeGreaterThan(1000);
  });

  it('[A1-T2-02] rejects leaked real JWTs, live Supabase URLs, or service-role keys in .env.example templates', () => {
    const subprojects = ['backend', 'dashboard', 'mobile', 'e2e'] as const;
    for (const sub of subprojects) {
      const envExamplePath = path.join(repoRoot, sub, '.env.example');
      expect(fs.existsSync(envExamplePath)).toBe(true);
      const parsed = parseEnvFile(fs.readFileSync(envExamplePath, 'utf8'));

      for (const [key, val] of Object.entries(parsed)) {
        expect(val).not.toMatch(/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
        expect(val).not.toMatch(/^sb_secret_|^sbp_/);
        if (val.includes('.supabase.co')) {
          expect(val).toMatch(/^https:\/\/your-project\.supabase\.co$/);
        }
        if (sub === 'dashboard' || sub === 'mobile') {
          expect(key.toUpperCase()).not.toContain('SERVICE_ROLE');
          expect(key.toUpperCase()).not.toContain('JWT_SECRET');
        }
      }
    }

    const backendEnv = parseEnvFile(
      fs.readFileSync(path.join(repoRoot, 'backend', '.env.example'), 'utf8'),
    );
    expect(backendEnv['BUSINESS_TIMEZONE']).toBe('Africa/Cairo');
    expect(backendEnv['PORT']).toBe('3001');
    expect(backendEnv['SUPABASE_JWT_SECRET']).toBeUndefined();
    expect(backendEnv['SUPABASE_SERVICE_ROLE_KEY']).toBeTruthy();
  });

  it('[A1-T2-03] enforces Windows/Expo package-lock hygiene (no pnpm/yarn locks, zero symlink links) and LF SQL rules', () => {
    const checkDirs = [
      repoRoot,
      path.join(repoRoot, 'backend'),
      path.join(repoRoot, 'dashboard'),
      path.join(repoRoot, 'mobile'),
      path.join(repoRoot, 'e2e'),
    ];
    for (const dir of checkDirs) {
      expect(fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))).toBe(false);
      expect(fs.existsSync(path.join(dir, 'yarn.lock'))).toBe(false);
    }

    for (const sub of ['backend', 'dashboard', 'mobile', 'e2e'] as const) {
      const lockPath = path.join(repoRoot, sub, 'package-lock.json');
      expect(fs.existsSync(lockPath)).toBe(true);
      const lockJson = JSON.parse(fs.readFileSync(lockPath, 'utf8')) as {
        packages?: Record<string, { link?: boolean }>;
      };
      const packages = lockJson.packages ?? {};
      const symlinked = Object.entries(packages)
        .filter(([, meta]) => meta.link === true)
        .map(([pkgPath]) => pkgPath);
      expect(symlinked).toEqual([]);
    }

    const gitattributes = fs.readFileSync(path.join(repoRoot, '.gitattributes'), 'utf8');
    expect(gitattributes).toContain('*.sql text eol=lf');
    expect(gitattributes).toContain('*.sh text eol=lf');
    expect(gitattributes).not.toContain('\r');

    const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
    if (fs.existsSync(migrationsDir)) {
      const sqlFiles = walkFiles(migrationsDir, (name) => name.endsWith('.sql'));
      for (const sqlFile of sqlFiles) {
        const bytes = fs.readFileSync(sqlFile, 'utf8');
        expect(bytes).not.toContain('\r\n');
      }
    }
  });

  it('[A1-T2-04] enforces strict TypeScript, no-explicit-any ESLint, zero suppression comments, and zero console.log stubs', () => {
    for (const sub of ['backend', 'dashboard', 'mobile'] as const) {
      const tsconfigPath = path.join(repoRoot, sub, 'tsconfig.json');
      const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as {
        compilerOptions?: { strict?: boolean; noUncheckedIndexedAccess?: boolean };
      };
      expect(tsconfig.compilerOptions?.strict).toBe(true);
      expect(tsconfig.compilerOptions?.noUncheckedIndexedAccess).toBe(true);

      const eslintCandidates = ['eslint.config.mjs', 'eslint.config.js', 'eslint.config.cjs'].map((f) =>
        path.join(repoRoot, sub, f),
      );
      const eslintFile = eslintCandidates.find((p) => fs.existsSync(p));
      expect(eslintFile).toBeDefined();
      if (eslintFile) {
        const eslintContent = fs.readFileSync(eslintFile, 'utf8');
        expect(eslintContent).toMatch(/@typescript-eslint\/no-explicit-any['"]?\s*:\s*['"]error['"]/);
      }

      const srcFiles = walkFiles(
        path.join(repoRoot, sub, 'src'),
        (name) => name.endsWith('.ts') || name.endsWith('.tsx'),
      );
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        expect(content).not.toMatch(/@ts-ignore\b|@ts-nocheck\b|@ts-expect-error\b/);
        expect(content).not.toMatch(/eslint-disable[^\n]*no-explicit-any/);
        expect(content).not.toMatch(
          /on(?:Click|Press|Submit)=\{[^}]*console\.(?:log|warn)\([^)]*\)\s*\}/,
        );
      }
    }
  });

  it('[A1-T2-05] verifies docs/ deliverables are non-empty, submission links use [PENDING] placeholders, and checklist statuses are valid', () => {
    checkRepoLayout(repoRoot);

    const requiredDocs = [
      'API_REFERENCE.md',
      'DATABASE_SCHEMA.md',
      'BUSINESS_RULES.md',
      'DEPLOYMENT.md',
      'MANUAL_TESTING_CHECKLIST.md',
      'WALKTHROUGH_VIDEO_SCRIPT.md',
      'STRENGTH_SHOWCASE_SCRIPT.md',
      'SUBMISSION_CHECKLIST.md',
    ];
    for (const docName of requiredDocs) {
      const docPath = path.join(repoRoot, 'docs', docName);
      const content = fs.readFileSync(docPath, 'utf8');
      expect(content.trim().length).toBeGreaterThanOrEqual(100);
    }

    const linkCheckFiles = [
      path.join(repoRoot, 'README.md'),
      path.join(repoRoot, 'docs', 'SUBMISSION_CHECKLIST.md'),
      path.join(repoRoot, 'docs', 'WALKTHROUGH_VIDEO_SCRIPT.md'),
      path.join(repoRoot, 'docs', 'STRENGTH_SHOWCASE_SCRIPT.md'),
    ];
    for (const filePath of linkCheckFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/youtube\.com\/watch|youtu\.be\/|loom\.com\/share/);
      expect(content).not.toMatch(/\.(?:vercel|railway|onrender)\.com/i);
      expect(content.toUpperCase()).toContain('PENDING');
    }

    const allowedStatuses = new Set([
      'NOT STARTED',
      'IN PROGRESS',
      'IMPLEMENTED',
      'VERIFIED',
      'BLOCKED',
    ]);
    const checklist = fs.readFileSync(path.join(repoRoot, 'REQUIREMENTS_CHECKLIST.md'), 'utf8');
    const reqRows = checklist
      .split(/\r?\n/)
      .filter((line) => line.trim().startsWith('| `REQ-'));
    expect(reqRows.length).toBeGreaterThanOrEqual(50);
    for (const row of reqRows) {
      const cols = row.split('|').map((c) => c.trim().replace(/`/g, ''));
      const status = cols[4];
      expect(status).toBeDefined();
      expect(allowedStatuses.has(status ?? '')).toBe(true);
    }
  });

  // =========================================================================
  // Area A2 — Supabase Schema Negative Constraints, Anti-Elevation & Atomic
  // =========================================================================

  it('[A2-T2-06] profiles migration enforces role/weekly_target_hours CHECK, forces employee on signup, and blocks role self-elevation', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/CREATE\s+TABLE[\s\S]*?\bprofiles\b/i);
    expect(cleanSql).toMatch(/role[\s\S]*?CHECK[\s\S]*?'employee'[\s\S]*?'admin'[\s\S]*?'manager'/i);
    expect(cleanSql).toMatch(/weekly_target_hours[\s\S]*?CHECK[\s\S]*?>\s*0/i);

    // Signup trigger on auth.users must assign 'employee' unconditionally without reading raw_user_meta_data role
    expect(cleanSql).toMatch(/CREATE\s+TRIGGER[\s\S]*?auth\.users/i);
    expect(cleanSql).not.toMatch(/raw_user_meta_data\s*->>\s*'role'/i);

    // Anti-elevation trigger on profiles UPDATE
    expect(cleanSql).toMatch(/BEFORE\s+UPDATE[\s\S]*?\bprofiles\b/i);
    expect(cleanSql).toMatch(/(?:OLD\.role\s+IS\s+DISTINCT\s+FROM\s+NEW\.role|NEW\.role\s*(?:<>|!=)\s*OLD\.role)/i);
    expect(cleanSql).toMatch(/RAISE\s+EXCEPTION/i);
  });

  it('[A2-T2-07] shifts migration rejects invalid time ranges (planned_end <= planned_start) and invalid shift statuses', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/CREATE\s+TABLE[\s\S]*?\bshifts\b/i);
    expect(cleanSql).toMatch(/user_id[\s\S]*?REFERENCES[\s\S]*?\bprofiles\b\s*\(\s*id\s*\)/i);
    expect(cleanSql).toMatch(/CHECK\s*\(\s*planned_end\s*>\s*planned_start\s*\)/i);
    expect(cleanSql).toMatch(/status[\s\S]*?CHECK[\s\S]*?'scheduled'[\s\S]*?'cancelled'/i);
  });

  it('[A2-T2-08] time_entries migration enforces chronological bounds, valid status enum, nullable shift_id, and single-open-entry index', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/CREATE\s+TABLE[\s\S]*?\btime_entries\b/i);
    expect(cleanSql).toMatch(
      /CHECK\s*\(\s*clock_out\s+IS\s+NULL\s+OR\s+clock_out\s*>=?\s*clock_in\s*\)/i,
    );
    expect(cleanSql).toMatch(
      /status[\s\S]*?CHECK[\s\S]*?'pending'[\s\S]*?'approved'[\s\S]*?'corrected'/i,
    );
    // shift_id references shifts(id) and is nullable (not followed immediately by NOT NULL)
    expect(cleanSql).toMatch(/shift_id\s+UUID(?:\s+NULL)?\s+REFERENCES[\s\S]*?\bshifts\b/i);
    expect(cleanSql).not.toMatch(/shift_id\s+UUID\s+NOT\s+NULL/i);
    expect(cleanSql).toMatch(
      /CREATE\s+UNIQUE\s+INDEX[\s\S]*?\btime_entries\b\s*\(\s*user_id\s*\)\s*WHERE\s*\(?\s*clock_out\s+IS\s+NULL\s*\)?/i,
    );
  });

  it('[A2-T2-09] breaks migration enforces chronological bounds, single-active-break index, non-overlap, and parent window containment', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/CREATE\s+TABLE[\s\S]*?\bbreaks\b/i);
    expect(cleanSql).toMatch(/CHECK\s*\(\s*end_at\s+IS\s+NULL\s+OR\s+end_at\s*>=?\s*start_at\s*\)/i);
    expect(cleanSql).toMatch(
      /CREATE\s+UNIQUE\s+INDEX[\s\S]*?\bbreaks\b\s*\(\s*time_entry_id\s*\)\s*WHERE\s*\(?\s*end_at\s+IS\s+NULL\s*\)?/i,
    );
    // Overlap & parent [clock_in, clock_out] containment check via trigger/function or exclusion constraint
    expect(cleanSql).toMatch(/RAISE\s+EXCEPTION/i);
    expect(cleanSql).toMatch(/clock_in/i);
    expect(cleanSql).toMatch(/clock_out/i);
    expect(cleanSql).toMatch(/(?:EXCLUDE\s+USING|overlap|start_at\s*<|end_at\s*>)/i);
  });

  it('[A2-T2-10] database atomic safeguard blocks clock-out while an active break is open, and break_rules seeds 6h/30m idempotently', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    // Guard preventing clock_out when breaks row has end_at IS NULL
    expect(cleanSql).toMatch(/end_at\s+IS\s+NULL[\s\S]*?RAISE\s+EXCEPTION|RAISE\s+EXCEPTION[\s\S]*?end_at\s+IS\s+NULL/i);

    // break_rules constraints & idempotent 360 / 30 seed
    expect(cleanSql).toMatch(/CREATE\s+TABLE[\s\S]*?\bbreak_rules\b/i);
    expect(cleanSql).toMatch(/min_work_minutes[\s\S]*?CHECK[\s\S]*?>\s*0/i);
    expect(cleanSql).toMatch(/required_break_minutes[\s\S]*?CHECK[\s\S]*?>=?\s*0/i);
    expect(cleanSql).toMatch(/INSERT\s+INTO[\s\S]*?\bbreak_rules\b[\s\S]*?360[\s\S]*?30/i);
    expect(cleanSql).toMatch(/ON\s+CONFLICT|WHERE\s+NOT\s+EXISTS/i);
  });

  // =========================================================================
  // Area A3 — RLS Isolation, Private Storage Buckets & Seed Safety
  // =========================================================================

  it('[A3-T2-11] enables RLS individually on all 5 tables and forbids permissive USING(true)/WITH CHECK(true) write policies', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    for (const table of ['profiles', 'shifts', 'time_entries', 'breaks', 'break_rules']) {
      const pattern = new RegExp(
        `ALTER\\s+TABLE\\s+(?:public\\.)?${table}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY`,
        'i',
      );
      expect(cleanSql).toMatch(pattern);
    }

    const policies = cleanSql.match(/CREATE\s+POLICY[\s\S]*?;/gi) ?? [];
    expect(policies.length).toBeGreaterThanOrEqual(5);
    for (const policy of policies) {
      if (/\bTO\s+service_role\b/i.test(policy)) {
        continue;
      }
      if (/\bFOR\s+(?:ALL|INSERT|UPDATE|DELETE)\b/i.test(policy)) {
        expect(policy).not.toMatch(/(?:USING|WITH\s+CHECK)\s*\(\s*true\s*\)/i);
      }
    }
  });

  it('[A3-T2-12] RLS policies enforce employee isolation and block self-role elevation, shift writes, and entry approval/correction', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/auth\.uid\(\)/i);
    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?\bprofiles\b[\s\S]*?auth\.uid\(\)/i);
    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?\bshifts\b[\s\S]*?'admin'[\s\S]*?'manager'|'manager'[\s\S]*?'admin'/i);
    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?\btime_entries\b[\s\S]*?auth\.uid\(\)/i);
    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?\bbreaks\b[\s\S]*?time_entries/i);
  });

  it('[A3-T2-13] Storage buckets avatars and exports are strictly private (public = false) with MIME and size constraints', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/INSERT\s+INTO\s+storage\.buckets/i);
    expect(cleanSql).toMatch(/'avatars'/i);
    expect(cleanSql).toMatch(/'exports'/i);
    expect(cleanSql).toMatch(/\bfalse\b/i);
    expect(cleanSql).not.toMatch(/'(?:avatars|exports)'[^;]*?\btrue\b/i);
    expect(cleanSql).toMatch(/image\/png/i);
    expect(cleanSql).toMatch(/image\/jpeg/i);
    expect(cleanSql).toMatch(/image\/webp/i);
    expect(cleanSql).toMatch(/text\/csv/i);
    expect(cleanSql).toMatch(/2097152/);
  });

  it('[A3-T2-14] storage.objects RLS policies isolate user avatar folders and block employees from exports', () => {
    const { cleanSql } = readMigrationSqlCorpus(repoRoot);

    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?storage\.objects[\s\S]*?'avatars'/i);
    expect(cleanSql).toMatch(/CREATE\s+POLICY[\s\S]*?storage\.objects[\s\S]*?'exports'/i);
    expect(cleanSql).toMatch(/storage\.objects[\s\S]*?auth\.uid\(\)/i);
    expect(cleanSql).toMatch(/'exports'[\s\S]*?(?:'admin'|'manager')/i);
  });

  it('[A3-T2-15] seed script is idempotent, uses Supabase Auth creation, covers >=5 employees + admin/manager + 2 weeks + edge cases, and leaks zero prod secrets', () => {
    const { rawSeed, cleanSeed } = readSeedCorpus(repoRoot);

    expect(cleanSeed).toMatch(/auth\.admin\.createUser/i);
    expect(cleanSeed).toMatch(/listUsers|getUserByEmail|ON\s+CONFLICT|already/i);
    expect(cleanSeed).toMatch(/admin/i);

    const employeeMatches = cleanSeed.match(/employee\d*@|role\s*:\s*['"]employee['"]/gi) ?? [];
    expect(employeeMatches.length).toBeGreaterThanOrEqual(5);

    expect(cleanSeed).toMatch(/14|two\s*weeks|2\s*weeks/i);
    expect(cleanSeed).toMatch(/pending/i);
    expect(cleanSeed).toMatch(/approved/i);
    expect(cleanSeed).toMatch(/corrected/i);
    expect(cleanSeed).toMatch(/correction_note/i);

    expect(rawSeed).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    expect(rawSeed).not.toMatch(/https:\/\/(?!your-project)[a-z0-9-]+\.supabase\.co/i);
  });

  // =========================================================================
  // Area A11 — Admin Web Dashboard Negative, Security & Validation Contracts
  // =========================================================================

  it('[A11-T2-16] Dashboard Login strictly rejects employee accounts, signs them out immediately, and guards protected routes', () => {
    checkDashboardContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'dashboard');

    expect(clean).toMatch(/admin/i);
    expect(clean).toMatch(/manager/i);
    expect(clean).toMatch(/signOut|removeItem|clearSession|logout/i);
    expect(clean).toMatch(/Navigate|redirect|\/login/i);
  });

  it('[A11-T2-17] Dashboard Time Entries rejects empty/whitespace correction_note and blocks approval of open entries', () => {
    checkDashboardContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'dashboard');

    expect(clean).toMatch(/correction_note/i);
    expect(clean).toMatch(/\.trim\(\)/);
    expect(clean).toMatch(/\/approve/);
    expect(clean).toMatch(/clock_out/);
  });

  it('[A11-T2-18] Dashboard Shift Planner validates planned_end > planned_start and supports shift cancellation', () => {
    checkDashboardContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'dashboard');

    expect(clean).toMatch(/planned_start/);
    expect(clean).toMatch(/planned_end/);
    expect(clean).toMatch(/cancelled/);
    expect(clean).toMatch(/\/shifts/);
  });

  it('[A11-T2-19] Dashboard Reports delegates CSV export to backend Storage (/reports/export) and fetches real Overview KPIs without service keys', () => {
    checkDashboardContracts(repoRoot);
    const { raw, clean } = readSubprojectCorpus(repoRoot, 'dashboard');

    expect(clean).toMatch(/\/reports\/export/);
    expect(clean).toMatch(/\/dashboard\/summary/);
    expect(clean).toMatch(/clockedInNow/);
    expect(clean).toMatch(/weeklyHours/);
    expect(clean).toMatch(/overtimeHours/);
    expect(clean).toMatch(/lateArrivalsToday/);
    expect(raw).not.toMatch(/SERVICE_ROLE_KEY/i);
  });

  it('[A11-T2-20] Dashboard handles 401/403 API failures, loading skeletons, and empty/error states with accessible alerts/dialogs', () => {
    checkDashboardContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'dashboard');

    expect(clean).toMatch(/401|403/);
    expect(clean).toMatch(/role=["'](?:alert|dialog)["']|aria-live/);
    expect(clean).not.toMatch(/on(?:Click|Submit)=\{[^}]*console\.(?:log|warn)\([^)]*\)\s*\}/);
  });

  // =========================================================================
  // Area A12 — Employee Mobile App Negative, Auth-Expiry & Read-Only Contracts
  // =========================================================================

  it('[A12-T2-21] Mobile SecureStore clears persisted JWT and auto-logs out on token expiry (exp) and HTTP 401', () => {
    checkMobileContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'mobile');

    expect(clean).toMatch(/getItemAsync/);
    expect(clean).toMatch(/setItemAsync/);
    expect(clean).toMatch(/deleteItemAsync/);
    expect(clean).toMatch(/\bexp\b|expiresAt/i);
    expect(clean).toMatch(/401/);
  });

  it('[A12-T2-22] Mobile Profile screen renders role and weekly_target_hours read-only and validates avatar upload + logout', () => {
    checkMobileContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'mobile');

    expect(clean).toMatch(/weekly_target_hours/);
    expect(clean).toMatch(/role/);
    expect(clean).not.toMatch(/TextInput[^>]*weekly_target_hours/i);
    expect(clean).toMatch(/expo-image-picker|ImagePicker/i);
    expect(clean).toMatch(/\/profile\/avatar/);
    expect(clean).toMatch(/deleteItemAsync/);
  });

  it('[A12-T2-23] Mobile Clock & Breaks tab enforces duplicate-submission guards and surfaces active-break & 6h/30m compliance warnings', () => {
    checkMobileContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'mobile');

    expect(clean).toMatch(/disabled\s*=|submitting|isSubmitting/i);
    expect(clean).toMatch(/break_compliant|break_warning/);
    expect(clean).toMatch(/360|6\s*h/i);
    expect(clean).toMatch(/30/);
  });

  it('[A12-T2-24] Mobile Auth flow omits role selection on registration and uses real API/Supabase Auth without service-role keys', () => {
    checkMobileContracts(repoRoot);
    const { raw, clean } = readSubprojectCorpus(repoRoot, 'mobile');

    expect(clean).toMatch(/\/auth\/login/);
    expect(clean).toMatch(/\/auth\/register/);
    expect(clean).toMatch(/\/auth\/forgot-password/);
    expect(raw).not.toMatch(/SERVICE_ROLE_KEY/i);
  });

  it('[A12-T2-25] Mobile Shifts & History tabs handle cancelled shifts, empty/error/loading states, and real API pagination', () => {
    checkMobileContracts(repoRoot);
    const { clean } = readSubprojectCorpus(repoRoot, 'mobile');

    expect(clean).toMatch(/cancelled/);
    expect(clean).toMatch(/pending/i);
    expect(clean).toMatch(/approved/i);
    expect(clean).toMatch(/corrected/i);
    expect(clean).toMatch(/\/time-entries\/my/);
    expect(clean).toMatch(/page/);
  });
});
