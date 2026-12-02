# Local Development Setup

## Prerequisites

- [Node.js](https://nodejs.org/) 22.12+ (or 24/26)
- [pnpm](https://pnpm.io/) 9+
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Supabase CLI](https://supabase.com/docs/guides/cli)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/)

## Quick start

```bash
# 1. Install dependencies
pnpm install

# 2. Start Supabase + sync env + migrations + seed + auth users
pnpm setup:local -- --reset --yes

# 3. In separate terminals:
#    Worker at http://localhost:8787
pnpm -F @tcg/worker dev

#    Frontend at http://localhost:9000
pnpm -F @tcg/frontend dev
```

`pnpm setup:local` (without `--reset`) is the day-to-day command: it starts
Supabase if needed, reads `supabase status -o env`, writes
`packages/frontend/.env` and `packages/worker/.dev.vars`, applies pending
migrations and ensures the seed Auth users exist. It never drops data.

Useful flags:

```bash
pnpm setup:local -- --dry-run       # show planned changes
pnpm setup:local -- --reset --yes   # fresh DB (migrations + seed + auth users)
pnpm setup:local -- --types         # also regenerate database.types.ts
pnpm setup:local -- --force         # overwrite env files pointing to a remote Supabase
```

## Seed data

The setup script does two things:

1. **`supabase db reset`** (only with `--reset`) — applies all migrations then runs `supabase/seed.sql`, which inserts sample records:
   - `users` — 5 profile records (admin + 4 players)
   - `tcgs` — 4 TCGs (Magic, Pokémon, Yu-Gi-Oh!, One Piece) with formats
   - `game_stores` — 3 stores in Fortaleza
   - `events` — 5 events (matches + trading sessions, some with participants)
   - `notifications`, `reports`, `audit_log` — sample records

2. **Auth user creation** — waits for the Auth container to start, then calls the Auth Admin API to create (or update) login-capable users with the **same UUIDs** used in the seed, so all foreign keys (event creators, participants, store owners) remain valid.

### Seed accounts

All use password `password123`:

| Email                | Username | Role   |
| -------------------- | -------- | ------ |
| `admin@tcgmatch.app` | `admin`  | Admin  |
| `alice@example.com`  | `alice`  | Player |
| `bob@example.com`    | `bob`    | Player |
| `carol@example.com`  | `carol`  | Player |
| `dave@example.com`   | `dave`   | Player |

### Why a separate script?

The `auth` schema (with `users` and `identities` tables) is created by the Supabase Auth service when its container starts. This happens _after_ `supabase db reset` finishes. You cannot create auth users from `seed.sql` because the auth tables don't exist at seed time. The setup script bridges this gap by waiting for the Auth API and creating users via the admin endpoint.

## Running without seed

To apply migrations without seed data:

```bash
supabase db push
```

To permanently disable the seed, set `enabled = false` in the `[db.seed]` section of `supabase/config.toml`.

## Resetting

```bash
pnpm setup:local -- --reset --yes
```

This drops everything, re-applies migrations, re-seeds, and re-creates auth users.

## Manual auth user creation

If you need to add a user from the command line:

```bash
SERVICE_ROLE_KEY=$(supabase status --output json | grep -o '"SERVICE_ROLE_KEY":"[^"]*"' | cut -d'"' -f4)

curl -s -X POST "http://127.0.0.1:54321/auth/v1/admin/users" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
  -d '{"email":"user@example.com","password":"mypassword","email_confirm":true}'
```

The response includes the user's UUID. Insert a matching profile record:

```bash
PSQL_CMD="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres"

# Replace UUID with the one from the API response
$PSQL_CMD -c "INSERT INTO public.users (id, email, username, role) VALUES ('<uuid>', 'user@example.com', 'username', 'player');"
```

## Troubleshooting

### Worker returns 500 on event detail

Ensure the shared package is built (it exports `dist/index.js`):

```bash
cd packages/shared && pnpm build
```

Then restart the Worker.

### Auth API returns "Database error checking email"

The user already exists in `auth.users`. Delete and recreate:

```bash
PSQL_CMD="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres"
$PSQL_CMD -c "DELETE FROM auth.identities WHERE user_id IN (SELECT id FROM auth.users WHERE email='user@example.com');"
$PSQL_CMD -c "DELETE FROM auth.users WHERE email='user@example.com';"
```

Then create via the admin API (see above).

### Port already in use

If `localhost:8787` is occupied, kill the existing worker process:

```bash
lsof -ti :8787 | xargs kill
```

### Supabase containers not starting

Check Docker is running, then:

```bash
supabase stop
supabase start
```
