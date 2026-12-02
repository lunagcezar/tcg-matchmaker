function extractErrorMessage(payload) {
  if (payload && typeof payload === 'object') {
    const parts = [
      payload.message,
      payload.msg,
      payload.error_description,
      payload.details,
      payload.hint,
    ].filter((part) => typeof part === 'string' && part.trim().length > 0);
    if (parts.length > 0) return parts.join(' | ');
  }
  return typeof payload === 'string' && payload.trim().length > 0
    ? payload.trim()
    : 'erro desconhecido';
}

async function readPayload(response) {
  const text = await response.text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function createRestApi({ url, secretKey }) {
  const baseUrl = `${url.replace(/\/+$/, '')}/rest/v1`;

  async function request(pathname, { method = 'GET', body, prefer } = {}) {
    const headers = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;

    const response = await fetch(`${baseUrl}/${pathname}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await readPayload(response);

    if (!response.ok) {
      throw new Error(
        `Supabase REST ${method} ${pathname} falhou (${response.status}): ${extractErrorMessage(payload)}`,
      );
    }
    return payload;
  }

  return {
    request,
    async select(table, query = 'select=id&limit=1') {
      return (await request(`${table}?${query}`)) ?? [];
    },
    async insert(table, row) {
      const data = await request(table, {
        method: 'POST',
        body: row,
        prefer: 'return=representation',
      });
      return Array.isArray(data) ? data[0] : data;
    },
    async upsert(table, row, onConflict) {
      const query = onConflict ? `?on_conflict=${onConflict}` : '';
      const data = await request(`${table}${query}`, {
        method: 'POST',
        body: row,
        prefer: 'resolution=merge-duplicates,return=representation',
      });
      return Array.isArray(data) ? data[0] : data;
    },
  };
}

export function createAuthAdminApi({ url, secretKey }) {
  const baseUrl = `${url.replace(/\/+$/, '')}/auth/v1`;

  async function request(pathname, { method = 'GET', body } = {}) {
    const headers = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const response = await fetch(`${baseUrl}/${pathname}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await readPayload(response);

    return { ok: response.ok, status: response.status, payload };
  }

  return {
    request,
    createUser(user) {
      return request('admin/users', {
        method: 'POST',
        body: {
          id: user.id,
          email: user.email,
          password: user.password,
          email_confirm: true,
          user_metadata: { username: user.username },
        },
      });
    },
    updateUser(user) {
      return request(`admin/users/${user.id}`, {
        method: 'PUT',
        body: {
          email: user.email,
          password: user.password,
          email_confirm: true,
          user_metadata: { username: user.username },
        },
      });
    },
  };
}

export async function waitForAuth({ url, secretKey }, { attempts = 30, delayMs = 1000 } = {}) {
  const healthUrl = `${url.replace(/\/+$/, '')}/auth/v1/health`;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(healthUrl, {
        headers: { apikey: secretKey, Authorization: `Bearer ${secretKey}` },
      });
      if (response.ok) return true;
    } catch {
      // Auth container still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  throw new Error('Auth API não respondeu dentro do tempo esperado.');
}

export async function checkDatabaseHealth(api) {
  const [users, admins, stores, tcgs, events] = await Promise.all([
    api.select('users', 'select=id&limit=1'),
    api.select('users', 'select=id&role=eq.admin&deleted_at=is.null&limit=1'),
    api.select('game_stores', 'select=id&limit=1'),
    api.select('tcgs', 'select=id&limit=1'),
    api.select('events', 'select=id&limit=1'),
  ]);

  return {
    reachable: true,
    hasUser: users.length > 0,
    hasAdmin: admins.length > 0,
    hasStore: stores.length > 0,
    hasTcg: tcgs.length > 0,
    hasEvent: events.length > 0,
  };
}
