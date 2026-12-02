/**
 * Build-time environment access.
 *
 * Vite/Quasar only guarantee static `import.meta.env.KEY` replacements,
 * therefore every supported key is read literally here. Both the `VITE_` and
 * the historical `QCLI_` prefixes are accepted.
 */
const RAW_ENV = import.meta.env;

function pick(...values: Array<string | undefined>): string {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
}

export function envValue(name: string): string {
  switch (name) {
    case 'SUPABASE_URL':
      return pick(RAW_ENV.QCLI_SUPABASE_URL, RAW_ENV.VITE_SUPABASE_URL);
    case 'SUPABASE_PUBLISHABLE_KEY':
      return pick(RAW_ENV.QCLI_SUPABASE_PUBLISHABLE_KEY, RAW_ENV.VITE_SUPABASE_PUBLISHABLE_KEY);
    case 'TURNSTILE_SITE_KEY':
      return pick(RAW_ENV.QCLI_TURNSTILE_SITE_KEY, RAW_ENV.VITE_TURNSTILE_SITE_KEY);
    case 'SENTRY_DSN':
      return pick(RAW_ENV.QCLI_SENTRY_DSN, RAW_ENV.VITE_SENTRY_DSN);
    case 'API_URL':
      return pick(RAW_ENV.QCLI_API_URL, RAW_ENV.VITE_API_URL);
    default:
      return '';
  }
}
