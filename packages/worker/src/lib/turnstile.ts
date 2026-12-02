export type TurnstileEnv = {
  SUPABASE_URL?: string;
  TURNSTILE_SECRET_KEY?: string;
};

export type TurnstileResult = { ok: boolean; error?: string };

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const VERIFY_TIMEOUT_MS = 5000;

export function isLocalEnvironment(env: TurnstileEnv | undefined): boolean {
  const url = env?.SUPABASE_URL ?? '';
  return url.includes('localhost') || url.includes('127.0.0.1');
}

/**
 * Server-side Turnstile verification. Fails closed: a missing token, a missing
 * secret in a non-local environment, a timeout or a negative response all deny
 * the request. Local development is the only bypass, matching the rate-limit
 * middleware behaviour.
 */
export async function verifyTurnstile(
  env: TurnstileEnv | undefined,
  token: string | undefined,
  remoteIp?: string,
): Promise<TurnstileResult> {
  if (isLocalEnvironment(env)) return { ok: true };

  if (!token) return { ok: false, error: 'Captcha token required' };

  const secret = env?.TURNSTILE_SECRET_KEY;
  if (!secret) return { ok: false, error: 'Captcha is not configured' };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);

  try {
    const res = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, error: 'Captcha verification failed' };

    const payload = (await res.json()) as { success?: boolean };
    if (payload.success !== true) return { ok: false, error: 'Captcha verification failed' };
    return { ok: true };
  } catch {
    return { ok: false, error: 'Captcha verification failed' };
  }
}
