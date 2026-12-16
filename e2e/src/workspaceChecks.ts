import fs from 'node:fs';
import path from 'node:path';

const REQUIRED_ROOT_DIRS = ['backend', 'dashboard', 'mobile', 'supabase/migrations', 'docs'] as const;

const REQUIRED_ROOT_FILES = [
  '.gitignore',
  '.gitattributes',
  'README.md',
  'PROJECT_REQUIREMENTS.md',
  'IMPLEMENTATION_PLAN.md',
  'PROGRESS.md',
  'REQUIREMENTS_CHECKLIST.md',
  'ARCHITECTURE.md',
  'KNOWN_ISSUES.md',
  'TEST_RESULTS.md',
  'ARENA_AI_HANDOFF.md',
  'AI_CONTINUATION_PROMPT.md',
] as const;

const REQUIRED_SUBPROJECTS = ['backend', 'dashboard', 'mobile'] as const;

const REQUIRED_SUBPROJECT_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  '.env.example',
  'README.md',
] as const;

const REQUIRED_DOCS_FILES = [
  'API_REFERENCE.md',
  'DATABASE_SCHEMA.md',
  'BUSINESS_RULES.md',
  'DEPLOYMENT.md',
  'MANUAL_TESTING_CHECKLIST.md',
  'WALKTHROUGH_VIDEO_SCRIPT.md',
  'STRENGTH_SHOWCASE_SCRIPT.md',
  'SUBMISSION_CHECKLIST.md',
] as const;

function collectFilesRecursive(dirPath: string, extensions: string[]): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const results: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(fullPath);
    }
  }
  return results;
}

function readPackageJson(pkgPath: string): Record<string, unknown> {
  if (!fs.existsSync(pkgPath)) {
    throw new Error(`Missing package.json at "${pkgPath}".`);
  }
  const raw = fs.readFileSync(pkgPath, 'utf8');
  return JSON.parse(raw) as Record<string, unknown>;
}

function hasDependency(pkg: Record<string, unknown>, depName: string): boolean {
  const deps = pkg['dependencies'] as Record<string, unknown> | undefined;
  const devDeps = pkg['devDependencies'] as Record<string, unknown> | undefined;
  return Boolean((deps && depName in deps) || (devDeps && depName in devDeps));
}

function assertPatternsPresent(
  corpus: string,
  checks: Array<{ label: string; pattern: RegExp }>,
  contextLabel: string,
): void {
  const missing: string[] = [];
  for (const check of checks) {
    if (!check.pattern.test(corpus)) {
      missing.push(check.label);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `${contextLabel} contract check failed; missing expected patterns: ${missing.join(', ')}`,
    );
  }
}

export function checkRepoLayout(repoRoot: string): void {
  const missing: string[] = [];

  for (const dir of REQUIRED_ROOT_DIRS) {
    const full = path.join(repoRoot, dir);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
      missing.push(`directory "${dir}" (${full})`);
    }
  }

  for (const file of REQUIRED_ROOT_FILES) {
    const full = path.join(repoRoot, file);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
      missing.push(`file "${file}" (${full})`);
    }
  }

  for (const sub of REQUIRED_SUBPROJECTS) {
    for (const file of REQUIRED_SUBPROJECT_FILES) {
      const full = path.join(repoRoot, sub, file);
      if (!fs.existsSync(full)) {
        missing.push(`subproject file "${sub}/${file}" (${full})`);
      }
    }
    const tsConfigPath = path.join(repoRoot, sub, 'tsconfig.json');
    if (fs.existsSync(tsConfigPath)) {
      const tsConfigText = fs.readFileSync(tsConfigPath, 'utf8');
      if (!/"strict"\s*:\s*true/.test(tsConfigText)) {
        missing.push(`"strict": true in "${tsConfigPath}"`);
      }
    }
  }

  for (const docFile of REQUIRED_DOCS_FILES) {
    const full = path.join(repoRoot, 'docs', docFile);
    if (!fs.existsSync(full)) {
      missing.push(`doc file "docs/${docFile}" (${full})`);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Repository layout check failed under "${repoRoot}". Missing deliverables:\n- ${missing.join('\n- ')}`,
    );
  }
}

export function checkSupabaseMigrations(repoRoot: string): { migrationFiles: string[] } {
  const migrationsDir = path.join(repoRoot, 'supabase', 'migrations');
  if (!fs.existsSync(migrationsDir) || !fs.statSync(migrationsDir).isDirectory()) {
    throw new Error(`Missing Supabase migrations directory at "${migrationsDir}".`);
  }

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => path.join(migrationsDir, f));

  if (migrationFiles.length === 0) {
    throw new Error(`No .sql migration files found in "${migrationsDir}".`);
  }

  const sqlCorpus = migrationFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');

  assertPatternsPresent(
    sqlCorpus,
    [
      { label: 'profiles table', pattern: /CREATE\s+TABLE[\s\S]*?\bprofiles\b/i },
      { label: 'shifts table', pattern: /CREATE\s+TABLE[\s\S]*?\bshifts\b/i },
      { label: 'time_entries table', pattern: /CREATE\s+TABLE[\s\S]*?\btime_entries\b/i },
      { label: 'breaks table', pattern: /CREATE\s+TABLE[\s\S]*?\bbreaks\b/i },
      { label: 'break_rules table', pattern: /CREATE\s+TABLE[\s\S]*?\bbreak_rules\b/i },
      { label: 'auth.users signup trigger', pattern: /auth\.users/i },
      { label: 'safe default employee role', pattern: /'employee'/i },
      { label: '6h/30m break_rules seed (360, 30)', pattern: /\b360\b[\s\S]*?\b30\b/ },
      { label: 'single open entry constraint/index', pattern: /clock_out\s+IS\s+NULL/i },
      { label: 'single active break constraint/index', pattern: /end_at\s+IS\s+NULL/i },
      { label: 'ROW LEVEL SECURITY enabled', pattern: /ENABLE\s+ROW\s+LEVEL\s+SECURITY/i },
      { label: 'RLS policies', pattern: /CREATE\s+POLICY/i },
      { label: 'avatars storage bucket', pattern: /avatars/i },
      { label: 'exports storage bucket', pattern: /exports/i },
    ],
    `Supabase migrations (${migrationsDir})`,
  );

  const seedDir = path.join(repoRoot, 'supabase', 'seed');
  if (!fs.existsSync(seedDir)) {
    throw new Error(`Missing Supabase seed directory at "${seedDir}".`);
  }
  const seedFiles = collectFilesRecursive(seedDir, ['.ts', '.js', '.sql', '.md']);
  if (seedFiles.length === 0) {
    throw new Error(`No seed files found in "${seedDir}".`);
  }

  return { migrationFiles };
}

export function checkDashboardContracts(repoRoot: string): { sourceFiles: string[] } {
  const dashboardDir = path.join(repoRoot, 'dashboard');
  const pkg = readPackageJson(path.join(dashboardDir, 'package.json'));

  for (const dep of ['react', 'vite', 'tailwindcss']) {
    if (!hasDependency(pkg, dep)) {
      throw new Error(`Dashboard package.json missing expected dependency "${dep}".`);
    }
  }

  const srcDir = path.join(dashboardDir, 'src');
  const sourceFiles = collectFilesRecursive(srcDir, ['.ts', '.tsx']);
  if (sourceFiles.length === 0) {
    throw new Error(`No dashboard TypeScript source files found in "${srcDir}".`);
  }

  const corpus = sourceFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  assertPatternsPresent(
    corpus,
    [
      { label: 'admin/manager role guard', pattern: /admin|manager/i },
      { label: 'dashboard summary / KPI integration', pattern: /\/dashboard\/summary|clockedInNow/i },
      { label: 'time entries management', pattern: /\/time-entries/i },
      { label: 'correction note requirement', pattern: /correction_note/i },
      { label: 'shift planner', pattern: /\/shifts/i },
      { label: 'reports & CSV export', pattern: /\/reports\/(summary|export)/i },
    ],
    `Dashboard (${srcDir})`,
  );

  return { sourceFiles };
}

export function checkMobileContracts(repoRoot: string): { sourceFiles: string[] } {
  const mobileDir = path.join(repoRoot, 'mobile');
  const pkg = readPackageJson(path.join(mobileDir, 'package.json'));

  for (const dep of ['expo', 'react-native', 'expo-secure-store']) {
    if (!hasDependency(pkg, dep)) {
      throw new Error(`Mobile package.json missing expected dependency "${dep}".`);
    }
  }

  const srcDir = path.join(mobileDir, 'src');
  const sourceFiles = collectFilesRecursive(srcDir, ['.ts', '.tsx']);
  if (sourceFiles.length === 0) {
    throw new Error(`No mobile TypeScript source files found in "${srcDir}".`);
  }

  const corpus = sourceFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  assertPatternsPresent(
    corpus,
    [
      { label: 'SecureStore JWT persistence', pattern: /expo-secure-store|SecureStore/i },
      { label: 'auth endpoints', pattern: /\/auth\/(login|register|forgot-password|me)/i },
      { label: 'Clock tab/screen', pattern: /Clock/i },
      { label: 'Shifts tab/screen', pattern: /Shifts/i },
      { label: 'History tab/screen', pattern: /History/i },
      { label: 'Profile tab/screen', pattern: /Profile/i },
      { label: 'clock-in/out & breaks', pattern: /\/time-entries\/(clock-in|clock-out|active)/i },
      { label: 'avatar upload', pattern: /\/profile\/avatar|weekly_target_hours/i },
    ],
    `Mobile (${srcDir})`,
  );

  return { sourceFiles };
}
