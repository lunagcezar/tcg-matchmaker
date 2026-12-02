import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SEED_USERS } from '../auth-users.mjs';
import { extractEnvValue, mergeManagedEnv, maskSecret, buildEnvTargets } from '../env-files.mjs';
import { isLocalSupabaseUrl, parseSupabaseStatusEnv } from '../status.mjs';

describe('parseSupabaseStatusEnv', () => {
  it('parses simple, quoted and commented lines', () => {
    const parsed = parseSupabaseStatusEnv(
      [
        '# comment',
        'API_URL=http://127.0.0.1:54321',
        'ANON_KEY="eyJhbGciOi..."',
        "DB_URL='postgresql://postgres:postgres@127.0.0.1:54322/postgres'",
        'Stopped services: [x]',
      ].join('\n'),
    );

    assert.deepEqual(parsed, {
      API_URL: 'http://127.0.0.1:54321',
      ANON_KEY: 'eyJhbGciOi...',
      DB_URL: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres',
    });
  });
});

describe('isLocalSupabaseUrl', () => {
  it('accepts localhost and rejects remote URLs', () => {
    assert.equal(isLocalSupabaseUrl('http://localhost:54321'), true);
    assert.equal(isLocalSupabaseUrl('http://127.0.0.1:54321'), true);
    assert.equal(isLocalSupabaseUrl('https://abc.supabase.co'), false);
  });
});

describe('mergeManagedEnv', () => {
  const updates = {
    VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
    VITE_API_URL: 'http://localhost:8787',
  };

  it('updates managed keys and preserves comments and other keys', () => {
    const { content, writtenKeys } = mergeManagedEnv(
      ['# keep me', 'OTHER=1', 'VITE_SUPABASE_URL=https://remote.supabase.co'].join('\n'),
      updates,
    );

    assert.deepEqual(writtenKeys.sort(), ['VITE_API_URL', 'VITE_SUPABASE_URL']);
    assert.match(content, /# keep me/);
    assert.match(content, /OTHER=1/);
    assert.match(content, /VITE_SUPABASE_URL="http:\/\/127\.0\.0\.1:54321"/);
  });

  it('does not overwrite only-if-missing keys that already have a value', () => {
    const { content } = mergeManagedEnv('VITE_API_URL=http://custom:9999\n', updates, {
      onlyIfMissing: ['VITE_API_URL'],
    });

    assert.match(content, /VITE_API_URL=http:\/\/custom:9999/);
  });
});

describe('extractEnvValue', () => {
  it('reads quoted and unquoted values', () => {
    assert.equal(extractEnvValue('A=1\nB="two"\n', 'A'), '1');
    assert.equal(extractEnvValue("A=1\nB='two'\n", 'B'), 'two');
    assert.equal(extractEnvValue('A=1\n', 'MISSING'), null);
  });
});

describe('buildEnvTargets', () => {
  it('targets both frontend and worker env files', () => {
    const targets = buildEnvTargets({
      url: 'http://127.0.0.1:54321',
      publishableKey: 'k',
      secretKey: 's',
    });
    const paths = targets.map((target) => target.relativePath);
    assert.deepEqual(paths, ['packages/frontend/.env', 'packages/worker/.dev.vars']);
  });
});

describe('maskSecret', () => {
  it('never prints the full secret', () => {
    assert.equal(maskSecret(''), '(vazio)');
    assert.equal(maskSecret('short'), '***');
    const masked = maskSecret('sb_secret_1234567890abcdef');
    assert.match(masked, /^sb_secre…cdef$/);
  });
});

describe('seed users', () => {
  it('contains the five fixed profiles used by supabase/seed.sql', () => {
    assert.equal(SEED_USERS.length, 5);
    assert.equal(SEED_USERS[0].id, '00000000-0000-0000-0000-000000000001');
    assert.ok(SEED_USERS.every((user) => user.password === 'password123'));
  });
});
