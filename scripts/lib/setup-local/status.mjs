import { execSync, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

export const ROOT_DIR = path.resolve(MODULE_DIR, '../../..');

/**
 * Runs a command inheriting stdio (interactive-friendly).
 */
export function runCommand(command, options = {}) {
  const result = spawnSync(command, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: true,
    env: { ...process.env, ...(options.env ?? {}) },
  });

  if (result.status !== 0) {
    throw new Error(`Comando falhou (${result.status}): ${command}`);
  }
}

/**
 * Runs a command capturing stdout.
 */
export function captureCommand(command, options = {}) {
  return execSync(command, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

export function assertSupabaseCliAvailable() {
  try {
    captureCommand('supabase --version');
  } catch {
    throw new Error(
      'Supabase CLI não encontrado. Instale em https://supabase.com/docs/guides/local-development e tente novamente.',
    );
  }
}

/**
 * Parses `supabase status -o env` output into a plain object.
 * Ignores comments and informational lines.
 */
export function parseSupabaseStatusEnv(output) {
  const values = {};

  for (const rawLine of String(output).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;

    const [, key, rawValue] = match;
    let value = rawValue.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }

  return values;
}

export function loadSupabaseStatus() {
  const parsed = parseSupabaseStatusEnv(captureCommand('supabase status -o env'));

  const url = parsed.API_URL;
  const publishableKey = parsed.PUBLISHABLE_KEY ?? parsed.ANON_KEY;
  const secretKey = parsed.SERVICE_ROLE_KEY ?? parsed.SECRET_KEY;
  const databaseUrl = parsed.DB_URL;

  const missing = [
    ['API_URL', url],
    ['PUBLISHABLE_KEY/ANON_KEY', publishableKey],
    ['SERVICE_ROLE_KEY/SECRET_KEY', secretKey],
    ['DB_URL', databaseUrl],
  ]
    .filter(([, value]) => !value)
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new Error(
      `Não foi possível ler as credenciais do Supabase local. Campos ausentes: ${missing.join(', ')}.`,
    );
  }

  return {
    url,
    publishableKey,
    secretKey,
    databaseUrl,
    studioUrl: parsed.STUDIO_URL ?? 'http://localhost:54323',
    inbucketUrl: parsed.INBUCKET_URL ?? 'http://localhost:54324',
  };
}

export function isLocalSupabaseUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  } catch {
    return false;
  }
}
