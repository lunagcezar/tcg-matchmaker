import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { envValue } from '../env';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('envValue', () => {
  it('reads VITE_ prefixed variables', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321');
    expect(envValue('SUPABASE_URL')).toBe('http://127.0.0.1:54321');
  });

  it('prefers QCLI_ over VITE_ when both are set', () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://vite');
    vi.stubEnv('QCLI_SUPABASE_URL', 'http://qcli');
    expect(envValue('SUPABASE_URL')).toBe('http://qcli');
  });

  it('returns an empty string for unsupported keys', () => {
    expect(envValue('NOT_A_REAL_KEY')).toBe('');
  });
});

describe('quasar config', () => {
  it('exposes both QCLI_ and VITE_ prefixes to the client', () => {
    const config = readFileSync(join(process.cwd(), 'quasar.config.ts'), 'utf8');
    expect(config).toMatch(/clientPrefix/);
    expect(config).toContain("'QCLI_'");
    expect(config).toContain("'VITE_'");
  });
});
