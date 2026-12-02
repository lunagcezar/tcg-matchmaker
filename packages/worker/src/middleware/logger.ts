const SENSITIVE_KEYS = new Set([
  'password',
  'passwd',
  'token',
  'access_token',
  'refresh_token',
  'id_token',
  'secret',
  'client_secret',
  'api_key',
  'apikey',
  'authorization',
  'cookie',
  'set-cookie',
  'p256dh',
  'auth',
]);

const PERSONAL_KEYS = new Set([
  'email',
  'name',
  'display_name',
  'username',
  'phone',
  'address',
  'ip',
  'remoteip',
]);

const MAX_DEPTH = 5;
const MAX_ARRAY_ITEMS = 50;

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'critical';

const LEVELS: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3, critical: 4 };

export interface SentryTransport {
  captureException(err: Error, context?: Record<string, unknown>): void;
  captureMessage(msg: string, context?: Record<string, unknown>): void;
}

interface LoggerOptions {
  level: LogLevel;
  sentry?: SentryTransport;
}

function scrubText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[REDACTED_EMAIL]')
    .replace(/\b(Bearer)\s+[A-Za-z0-9._-]+/g, '$1 [REDACTED]');
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return '[TRUNCATED]';

  if (value instanceof Error) {
    return { name: value.name, message: scrubText(value.message) };
  }

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }

  if (value && typeof value === 'object') {
    return sanitize(value as Record<string, unknown>, depth + 1);
  }

  if (typeof value === 'string') return scrubText(value);
  return value;
}

function sanitize(data: Record<string, unknown>, depth = 0): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    const normalized = key.toLowerCase();
    if (SENSITIVE_KEYS.has(normalized)) continue;
    if (PERSONAL_KEYS.has(normalized)) {
      result[key] = '[SANITIZED]';
      continue;
    }
    result[key] = sanitizeValue(value, depth);
  }
  return result;
}

export function createLogger(options: LoggerOptions) {
  const currentLevel = LEVELS[options.level] ?? 1;
  const isDev = options.level === 'debug';

  function log(level: LogLevel, message: string, extra?: Record<string, unknown>) {
    if (LEVELS[level] < currentLevel) return;

    const timestamp = new Date().toISOString();
    const safeMessage = scrubText(message);
    const sanitized = extra ? sanitize(extra) : undefined;

    console.log(`[${timestamp}] [${level}]`, safeMessage, sanitized ?? '');

    if (options.sentry && level !== 'debug') {
      if (level === 'error' || level === 'critical') {
        const err = extra?.error instanceof Error ? extra.error : new Error(safeMessage);
        const scrubbed =
          err.message === safeMessage
            ? err
            : Object.assign(new Error(safeMessage), { name: err.name });
        options.sentry.captureException(scrubbed, { extra: sanitized, level, timestamp });
      } else {
        options.sentry.captureMessage(safeMessage, { extra: sanitized, level, timestamp });
      }
    }
  }

  return {
    debug: (msg: string, extra?: Record<string, unknown>) => isDev && log('debug', msg, extra),
    info: (msg: string, extra?: Record<string, unknown>) => log('info', msg, extra),
    warn: (msg: string, extra?: Record<string, unknown>) => log('warn', msg, extra),
    error: (msg: string, extra?: Record<string, unknown>) => log('error', msg, extra),
    critical: (msg: string, extra?: Record<string, unknown>) => log('critical', msg, extra),
  };
}
