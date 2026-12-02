/**
 * Reads a build-time variable from either the QCLI_ (Quasar CLI) or VITE_
 * prefix. Both prefixes are exposed by `quasar.config.ts`; supporting both
 * keeps the documented `.env.example` and the historical variable names in
 * sync.
 */
export function envValue(name: string): string {
  const env = import.meta.env as unknown as Record<string, string | undefined>;
  return env[`QCLI_${name}`] ?? env[`VITE_${name}`] ?? '';
}
