export const SEED_PASSWORD = 'password123';

export const SEED_USERS = [
  { id: '00000000-0000-0000-0000-000000000001', email: 'admin@tcgmatch.app', username: 'admin' },
  { id: '00000000-0000-0000-0000-000000000002', email: 'alice@example.com', username: 'alice' },
  { id: '00000000-0000-0000-0000-000000000003', email: 'bob@example.com', username: 'bob' },
  { id: '00000000-0000-0000-0000-000000000004', email: 'carol@example.com', username: 'carol' },
  { id: '00000000-0000-0000-0000-000000000005', email: 'dave@example.com', username: 'dave' },
].map((user) => ({ ...user, password: SEED_PASSWORD }));

function looksLikeAlreadyExists(payload) {
  const message = JSON.stringify(payload ?? '').toLowerCase();
  return /already|exist|duplicate|registered/.test(message);
}

async function existingProfileIds(restApi) {
  const ids = SEED_USERS.map((user) => user.id).join(',');
  const rows = await restApi.select('users', `select=id&id=in.(${ids})`);
  return new Set(rows.map((row) => row.id));
}

/**
 * Creates (or updates) the Auth users that match the seeded public profiles.
 * The seed SQL cannot write to `auth.*`, so this is the missing half of the
 * local fixture.
 */
export async function ensureSeedAuthUsers({
  authApi,
  restApi,
  onlyExistingProfiles = true,
  dryRun = false,
  log = console.log,
}) {
  const allowedIds = onlyExistingProfiles
    ? await existingProfileIds(restApi)
    : new Set(SEED_USERS.map((user) => user.id));

  const summary = { created: 0, updated: 0, skipped: 0 };

  for (const user of SEED_USERS) {
    if (!allowedIds.has(user.id)) {
      summary.skipped += 1;
      log(`  - ${user.email} (perfil não existe; pulando)`);
      continue;
    }

    if (dryRun) {
      log(`  [dry-run] criar/atualizar ${user.email} (${user.username})`);
      summary.created += 1;
      continue;
    }

    const created = await authApi.createUser(user);
    if (created.ok) {
      summary.created += 1;
      log(`  ✓ ${user.email} criado`);
      continue;
    }

    if (!looksLikeAlreadyExists(created.payload)) {
      throw new Error(
        `Falha ao criar usuário Auth ${user.email}: ${JSON.stringify(created.payload)}`,
      );
    }

    const updated = await authApi.updateUser(user);
    if (!updated.ok) {
      throw new Error(
        `Falha ao atualizar usuário Auth ${user.email}: ${JSON.stringify(updated.payload)}`,
      );
    }
    summary.updated += 1;
    log(`  ↻ ${user.email} já existia (senha sincronizada)`);
  }

  return summary;
}
