import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isLocalSupabaseUrl } from './status.mjs';

export const DEFAULT_API_URL = 'http://localhost:8787';
export const DEFAULT_NOMINATIM_USER_AGENT = 'TCGMatchmaker/0.0';

function quoteEnvValue(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function extractEnvValue(content, key) {
  const match = content.match(new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=\\s*(.*)$`, 'm'));
  if (!match) return null;

  const rawValue = match[1].trim();
  if (
    (rawValue.startsWith('"') && rawValue.endsWith('"')) ||
    (rawValue.startsWith("'") && rawValue.endsWith("'"))
  ) {
    return rawValue.slice(1, -1);
  }
  return rawValue;
}

/**
 * Merges managed variables into an env file preserving comments, ordering and
 * variables that are not managed by this script.
 */
export function mergeManagedEnv(content, updates, { onlyIfMissing = [] } = {}) {
  const managedKeys = new Set(Object.keys(updates));
  const onlyIfMissingKeys = new Set(onlyIfMissing);
  const existingContent = content ?? '';
  const lines = existingContent.length > 0 ? existingContent.split(/\r?\n/) : [];
  const writtenKeys = new Set();

  const shouldWrite = (key) => {
    if (!managedKeys.has(key)) return false;
    if (!onlyIfMissingKeys.has(key)) return true;
    const existingValue = extractEnvValue(existingContent, key);
    return existingValue === null || existingValue.trim().length === 0;
  };

  const nextLines = lines.map((line) => {
    const match = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=/);
    if (!match) return line;

    const key = match[1];
    if (!shouldWrite(key)) return line;

    writtenKeys.add(key);
    return `${key}=${quoteEnvValue(updates[key])}`;
  });

  const missingKeys = Object.keys(updates).filter(
    (key) => !writtenKeys.has(key) && shouldWrite(key),
  );

  if (missingKeys.length > 0) {
    if (nextLines.length > 0 && nextLines[nextLines.length - 1].trim() !== '') {
      nextLines.push('');
    }
    nextLines.push('# Supabase local (gerado por scripts/setup-local-supabase.mjs)');
    for (const key of missingKeys) {
      writtenKeys.add(key);
      nextLines.push(`${key}=${quoteEnvValue(updates[key])}`);
    }
  }

  while (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
    nextLines.pop();
  }

  return { content: `${nextLines.join('\n')}\n`, writtenKeys: [...writtenKeys] };
}

export function buildEnvTargets(status) {
  return [
    {
      relativePath: 'packages/frontend/.env',
      description: 'frontend (Quasar)',
      urlKey: 'VITE_SUPABASE_URL',
      updates: {
        VITE_SUPABASE_URL: status.url,
        VITE_SUPABASE_PUBLISHABLE_KEY: status.publishableKey,
        VITE_API_URL: DEFAULT_API_URL,
        VITE_TURNSTILE_SITE_KEY: '',
        VITE_SENTRY_DSN: '',
      },
      onlyIfMissing: ['VITE_API_URL', 'VITE_TURNSTILE_SITE_KEY', 'VITE_SENTRY_DSN'],
    },
    {
      relativePath: 'packages/worker/.dev.vars',
      description: 'worker (wrangler secrets locais)',
      urlKey: 'SUPABASE_URL',
      updates: {
        SUPABASE_URL: status.url,
        SUPABASE_SECRET_KEY: status.secretKey,
        SUPABASE_PUBLISHABLE_KEY: status.publishableKey,
        NOMINATIM_USER_AGENT: DEFAULT_NOMINATIM_USER_AGENT,
        RESEND_API_KEY: '',
        TURNSTILE_SECRET_KEY: '',
        SENTRY_DSN: '',
      },
      onlyIfMissing: [
        'NOMINATIM_USER_AGENT',
        'RESEND_API_KEY',
        'TURNSTILE_SECRET_KEY',
        'SENTRY_DSN',
      ],
    },
  ];
}

export function maskSecret(value) {
  if (!value) return '(vazio)';
  if (value.length <= 16) return '***';
  return `${value.slice(0, 8)}…${value.slice(-4)}`;
}

export function writeEnvTargets({
  rootDir,
  status,
  dryRun = false,
  force = false,
  log = console.log,
}) {
  let changedFiles = 0;

  for (const target of buildEnvTargets(status)) {
    const absolutePath = path.resolve(rootDir, target.relativePath);
    const exists = existsSync(absolutePath);
    const currentContent = exists ? readFileSync(absolutePath, 'utf8') : '';

    if (!force) {
      const existingUrl = extractEnvValue(currentContent, target.urlKey);
      if (existingUrl && !isLocalSupabaseUrl(existingUrl)) {
        throw new Error(
          `${target.relativePath} aponta para um Supabase remoto (${existingUrl}). ` +
            'Use --force para sobrescrever com o Supabase local.',
        );
      }
    }

    const { content, writtenKeys } = mergeManagedEnv(currentContent, target.updates, {
      onlyIfMissing: target.onlyIfMissing ?? [],
    });

    if (dryRun) {
      log(`\n[${target.relativePath}] (${target.description})`);
      for (const key of writtenKeys) {
        log(`  ${key}=${maskSecret(target.updates[key])}`);
      }
      continue;
    }

    if (exists && currentContent === content) {
      log(`= ${target.relativePath} já está atualizado`);
      continue;
    }

    if (exists) copyFileSync(absolutePath, `${absolutePath}.bak`);
    writeFileSync(absolutePath, content, 'utf8');
    changedFiles += 1;

    log(`✓ ${target.relativePath} atualizado (${writtenKeys.length} variável(is))`);
  }

  return changedFiles;
}
