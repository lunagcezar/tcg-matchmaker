# TCG Matchmaker

A community platform for Trading Card Game (TCG) players to find and schedule matches, trading sessions, and tournaments at local game stores or custom locations.

Initially focused on **Fortaleza, Ceará, Brasil**.

<p align="center">
  <img src="docs/assets/app.png" alt="TCG Matchmaker — find matches, play tournaments, trade cards" width="100%" />
</p>

## What it does

- **Matches**: create or join TCG matches (1v1, Commander pods, etc.) near you.
- **Trading sessions**: organize meetups to trade cards.
- **Tournaments**: create and manage tournaments with single/double elimination, round robin, Swiss, or pool play brackets.
- **Game stores**: create and manage local store pages, or submit stores for community discovery.
- **Real-time updates**: live notifications for RSVPs, confirmations, bracket changes, and moderation actions.

## Tech stack

| Layer             | Technology                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ |
| Frontend          | [Quasar](https://quasar.dev/) (Vue 3 + Vite + TypeScript)                            |
| State             | [Pinia](https://pinia.vuejs.org/api/)                                                |
| Utilities         | [VueUse](https://vueuse.org/guide/) (geolocation, storage, debounce)                 |
| API client        | [Hono RPC](https://hono.dev/docs/guides/rpc) — fully typed client from Worker routes |
| API               | [Hono](https://hono.dev/) on Cloudflare Workers                                      |
| Database          | [Supabase](https://supabase.com/) (PostgreSQL + PostGIS + Auth + Realtime)           |
| Validation        | [Zod](https://zod.dev/)                                                              |
| Maps              | [Leaflet](https://leafletjs.com/) + OpenStreetMap                                    |
| Geocoding         | [Nominatim](https://nominatim.org/) (proxied through Hono)                           |
| Bracket rendering | [D3.js](https://d3js.org/api) — SVG bracket tree via `useBracketD3` composable       |
| Tests (unit)      | [Vitest](https://vitest.dev/) + [@vue/test-utils](https://test-utils.vuejs.org/)     |
| Tests (e2e)       | [Playwright](https://playwright.dev/)                                                |
| Date/time         | [Luxon](https://moment.github.io/luxon/)                                             |
| Observability     | [Sentry](https://sentry.io/)                                                         |
| CI/CD             | Cloudflare Pages (frontend) + Workers (API)                                          |
| Bot protection    | [Turnstile](https://www.cloudflare.com/products/turnstile/)                          |
| Email             | [Resend](https://resend.com/) (custom SMTP)                                          |

The project is a monorepo organized with pnpm workspaces. The Hono API uses domain-driven design internally.

```
tcg-matchmaker/
  pnpm-workspace.yaml
  supabase/
    config.toml              # Supabase CLI config
    migrations/              # Database migrations
  packages/
    shared/                  # @tcg/shared — Zod schemas, types, constants
    frontend/                # @tcg/frontend — Quasar SPA
      src/
        pages/               # Page components
        components/          # Atomic design (atoms/molecules/organisms)
        composables/         # Vue composables
        stores/              # Pinia stores
        i18n/                # Translations (en-US, pt-BR)
        router/              # Vue Router
        boot/                # Quasar boot files
    worker/                  # @tcg/worker — Hono API
      src/
        index.ts             # App bootstrap + middleware pipeline
        auth/                # Signup, login, profile
        events/              # Matches + trading sessions
        tournaments/         # Tournaments + brackets
        stores/              # Game stores + memberships
        notifications/       # In-app + push notifications
        moderation/          # Reports, bans, admin actions
        geocoding/           # Nominatim proxy
        tcgs/                # TCG + format CRUD
        middleware/          # Auth, rate-limit, logger
        db/                  # Supabase client
```

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [pnpm](https://pnpm.io/) 9+
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — required for local Supabase
- [Supabase CLI](https://supabase.com/docs/guides/cli) — for local database
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) — for Worker

## Development setup

### Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [pnpm](https://pnpm.io/) 9+
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — required for local Supabase
- [Supabase CLI](https://supabase.com/docs/guides/cli) — `supabase start` requires Docker
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/) — for Worker development

### Quick start

```bash
# 1. Clone and install
git clone <repo-url>
cd tcg-matchmaker
pnpm install

# 2. Automated local setup (Supabase + env files + migrations + seed + auth users)
pnpm setup:local -- --reset --yes

# 3. In separate terminals:
pnpm -F @tcg/worker dev    # Worker at http://localhost:8787
pnpm -F @tcg/frontend dev  # Frontend at http://localhost:9000
```

`pnpm setup:local` is idempotent: it starts Supabase, reads the credentials with
`supabase status -o env`, writes `packages/frontend/.env` and
`packages/worker/.dev.vars`, applies pending migrations, creates the seed Auth
users and prints a summary. Use `--reset` for a fresh database (migrations +
`supabase/seed.sql`); without it, existing data is preserved.

See [`scripts/setup-local-supabase.mjs`](scripts/setup-local-supabase.mjs) for
all flags (`--dry-run`, `--skip-start`, `--skip-migrations`, `--types`, `--force`).

### Supabase local stack

The local Supabase stack provides PostgreSQL (with PostGIS), Auth, and Storage:

```bash
supabase start                    # Start all services
supabase stop                     # Stop all services
supabase db push          # Apply new migrations to local DB
supabase db reset         # Reset local DB and re-apply all migrations
supabase db diff                  # Generate migration from schema changes
supabase gen types typescript     # Generate TypeScript types from DB
```

The local Supabase dashboard is available at `http://localhost:54323`.

**Migrating**: After adding a new migration to `supabase/migrations/`, run `supabase db push` to apply it. Then regenerate types with `supabase gen types typescript > packages/shared/src/database.types.ts`.

**Resetting**: To start fresh, run `supabase db reset`. This drops all data, re-applies every migration, and runs `supabase/seed.sql`. Useful when testing schema changes or recovering from a broken state.

### Seed data

The `supabase/seed.sql` file creates sample data for local development:

- 5 users (1 admin + 4 players)
- 4 TCGs with formats (Magic, Pokémon, Yu-Gi-Oh!, One Piece)
- 3 game stores in Fortaleza
- 5 events (matches and trading sessions, some with participants)
- Sample notifications, a report, and an audit log entry

**All seed accounts use the password `password123`:**

| Email                | Username | Role   |
| -------------------- | -------- | ------ |
| `admin@tcgmatch.app` | `admin`  | Admin  |
| `alice@example.com`  | `alice`  | Player |
| `bob@example.com`    | `bob`    | Player |
| `carol@example.com`  | `carol`  | Player |
| `dave@example.com`   | `dave`   | Player |

The seed creates profile records (`public.users`) but **cannot** create Supabase Auth records, because the `auth` schema is created by the auth container on startup — after the seed runs. `pnpm setup:local` creates the matching Auth users (same UUIDs, same password) using the Auth Admin API, so login works immediately.

```bash
pnpm setup:local -- --reset --yes   # fresh DB (migrations + seed) + auth users
pnpm setup:local                    # sync env + pending migrations + auth users
pnpm setup:local -- --types         # also regenerate packages/shared/src/database.types.ts
pnpm setup:local -- --dry-run       # show planned changes without writing
```

To apply migrations without seed:

```bash
supabase db push          # Applies pending migrations only (no seed)
```

This is useful when you already have seed data you want to keep. For production, use `supabase db push --remote` (or `supabase db push` with a linked project) to run migrations only — seed is local-only by design.

To disable seed entirely, set `enabled = false` in the `[db.seed]` section of `supabase/config.toml`.

### Running tests

```bash
pnpm test              # Worker unit tests (Vitest)
pnpm test:coverage     # Frontend tests with coverage + thresholds
pnpm test:e2e          # E2E tests (Playwright — auto-starts frontend + Worker)
```

For E2E tests, ensure local Supabase is running (`supabase start`) and `.env` files are configured.

## Environment variables

### Frontend (`packages/frontend/.env`)

Both `VITE_*` and `QCLI_*` prefixes are accepted (`src/lib/env.ts`).

| Variable                        | Description                                             |
| ------------------------------- | ------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Supabase project URL                                    |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (used only for Auth)           |
| `VITE_TURNSTILE_SITE_KEY`       | Cloudflare Turnstile site key                           |
| `VITE_SENTRY_DSN`               | Sentry DSN for frontend error tracking                  |
| `VITE_API_URL`                  | Hono Worker URL (e.g., `http://localhost:8787` locally) |

### Worker (`packages/worker/.dev.vars`)

Wrangler reads local secrets from `packages/worker/.dev.vars` (generated by
`pnpm setup:local`; template in `.dev.vars.example`).

| Variable                   | Description                                      |
| -------------------------- | ------------------------------------------------ |
| `SUPABASE_URL`             | Supabase project URL                             |
| `SUPABASE_SECRET_KEY`      | Supabase secret key (used for all DB operations) |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (used to verify JWTs)   |
| `RESEND_API_KEY`           | Resend API key for transactional emails          |
| `TURNSTILE_SECRET_KEY`     | Cloudflare Turnstile secret key                  |
| `SENTRY_DSN`               | Sentry DSN for backend error tracking            |
| `NOMINATIM_USER_AGENT`     | User agent for Nominatim geocoding requests      |

### Production secrets

Worker secrets are managed with Wrangler:

```bash
cd packages/worker
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SECRET_KEY
# ... repeat for each secret
```

Frontend env variables are provided at build time by Cloudflare Pages.

## Available commands

| Command                         | Description                                                         |
| ------------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                      | Start Worker and frontend together                                  |
| `pnpm -F @tcg/frontend dev`     | Start the Quasar dev server                                         |
| `pnpm -F @tcg/worker dev`       | Start the Worker dev server                                         |
| `pnpm -F @tcg/frontend build`   | Build the frontend for production                                   |
| `pnpm build`                    | Build every workspace package                                       |
| `pnpm test`                     | Run all Vitest tests (worker + frontend)                            |
| `pnpm test:coverage`            | Run frontend tests with V8 coverage + thresholds                    |
| `pnpm test:e2e`                 | Run Playwright e2e tests (frontend)                                 |
| `pnpm test:setup`               | Run the setup-script unit tests (`node --test`)                     |
| `pnpm setup:local`              | Start Supabase, sync env, apply migrations and seed Auth users      |
| `pnpm setup:local -- --reset`   | Fresh local DB (migrations + seed) and Auth users                   |
| `pnpm db:setup`                 | Alias for `setup:local -- --reset --yes` (fully automated)          |
| `pnpm lint`                     | Check Oxfmt formatting + run Oxlint across all packages             |
| `pnpm lint:strict`              | Oxlint with `suspicious`/`perf` as warnings (progressive hardening) |
| `pnpm lint:fix`                 | Fix Oxfmt formatting + fix Oxlint issues across all packages        |
| `pnpm typecheck`                | Type-check all packages (`tsc`/`vue-tsc`)                           |
| `pnpm knip`                     | Find dead code and unused dependencies                              |
| `pnpm format`                   | Run Oxfmt format across all packages                                |
| `pnpm format:check`             | Run Oxfmt check across all packages                                 |
| `supabase start`                | Start the local Supabase stack                                      |
| `supabase db diff`              | Generate a migration from schema changes                            |
| `supabase gen types typescript` | Generate TypeScript types from the database                         |
| `wrangler dev`                  | Start the Worker locally via Wrangler                               |
| `wrangler deploy`               | Deploy the Worker to production                                     |

## Architecture notes

- **No direct database access from the browser.** The frontend uses the Supabase publishable key only for authentication. All data operations go through the Hono Worker, which uses the Supabase secret key.
- **RLS is enabled** on all tables as defense-in-depth, even though the Worker bypasses it with the secret key.
- **File uploads** (avatars, logos) go directly from the frontend to Supabase Storage, not through the Worker.
- **Real-time updates** use Supabase Realtime subscriptions on the `notifications` table.
- **Geocoding** is proxied through the Hono Worker to respect Nominatim usage policy and cache results in Cloudflare KV.
- **Domain-driven design (DDD)** is used inside the Worker. Each domain (`auth`, `events`, `tournaments`, `stores`, `notifications`, `moderation`, `geocoding`, `tcgs`) owns its routes, validators, services, and database queries. Cross-domain logic lives in `src/services/`. See `AGENTS.md` for the full structure.

## SEO strategy

This project uses a **hybrid approach** (not full SSR):

1. **Quasar Meta plugin** sets dynamic `<title>`, `<meta>`, OpenGraph, Twitter Card, and JSON-LD tags client-side.
2. **Static routes** (`/`, `/login`, `/signup`, `/stores`, legal pages) are prerendered at build time.
3. **Dynamic rendering for crawlers**: a Cloudflare Worker detects crawler user-agents and returns a minimal HTML shell with the correct meta tags and JSON-LD for detail pages.

See `docs/pages.md` and `AGENTS.md` for more details.

## Testing

### Unit & Integration (Vitest)

Worker API routes and middleware are tested with **Vitest** (mocked Supabase client).
Frontend stores and components are tested with **Vitest** + **@vue/test-utils** (mocked fetch, jsdom environment).

```bash
pnpm test              # Run all tests (worker + frontend unit)
pnpm test:watch        # Watch mode
```

### E2E (Playwright)

Frontend pages are tested with **Playwright**. Tests run against the full local stack (frontend + Worker), auto-started by Playwright.

Prerequisites:

- Local Supabase running: `supabase start`
- `.env` files configured (see `.env.example` in each package)

```bash
pnpm test:e2e          # Playwright starts Quasar + Wrangler, runs tests
pnpm dev:e2e           # Start everything manually + run tests in foreground
```

For Supabase-dependent tests, ensure the local Supabase stack is running first:

## Deployment

### Database types

Generate TypeScript types from the local Supabase database:

```bash
pnpm db:types
# Generates packages/shared/src/database.types.ts
```

This must be run after every schema migration and requires `supabase start` to be running.

### Frontend (Cloudflare Pages)

1. Connect your Git repository to Cloudflare Pages.
2. Build command: `pnpm -F @tcg/frontend build`
3. Output directory: `packages/frontend/dist/spa`
4. Environment variables (set in Pages dashboard):
   - `VITE_SUPABASE_URL` — Supabase project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable key
   - `VITE_TURNSTILE_SITE_KEY` — Cloudflare Turnstile site key
   - `VITE_SENTRY_DSN` — Sentry DSN (optional)
   - `VITE_API_URL` — Worker URL (e.g., `https://api.yourdomain.com`)
5. Deploy. Cloudflare Pages auto-builds and deploys on push.

### Worker (Cloudflare Workers)

1. Requirements:
   - Wrangler v4 is installed as a dev dependency. If you use a global install, make sure it is v4 or newer.
   - `packages/worker/wrangler.jsonc` contains placeholder KV namespace IDs (`__SET_*_BEFORE_DEPLOY__`). These must be replaced with real IDs before a production deploy.

2. Configure KV namespaces:
   - Option A — via Wrangler CLI (after `wrangler login`):
     ```bash
     cd packages/worker
     wrangler kv namespace create GEOCODING_KV --update-config --binding GEOCODING_KV
     wrangler kv namespace create RATE_LIMIT_KV --update-config --binding RATE_LIMIT_KV
     ```
     The `--update-config` flag writes the new IDs into `wrangler.jsonc` automatically.
   - Option B — create `GEOCODING_KV` and `RATE_LIMIT_KV` in the Cloudflare dashboard and copy their IDs into `packages/worker/wrangler.jsonc` manually.

3. Validate the Worker build (dry-run):

```bash
pnpm -F @tcg/worker build
```

This runs `wrangler deploy --dry-run --minify` and verifies that the Worker bundles and its bindings are valid.

4. Set secrets with `wrangler secret put`:

```bash
cd packages/worker
wrangler secret put SUPABASE_URL
wrangler secret put SUPABASE_SECRET_KEY
wrangler secret put SUPABASE_PUBLISHABLE_KEY
wrangler secret put RESEND_API_KEY
wrangler secret put TURNSTILE_SECRET_KEY
wrangler secret put SENTRY_DSN
```

5. Deploy:

```bash
wrangler deploy
```

### Supabase (Production)

```bash
supabase db push          # Apply migrations to production
pnpm db:types             # Regenerate types after migration
```

## Project documentation

- `docs/requirements.md` — functional and non-functional requirements
- `docs/use-cases.md` — user interaction flows
- `docs/data-model.md` — database entities and relationships
- `docs/pages.md` — routes, layouts, and component structure
- `AGENTS.md` — conventions and guidance for AI-assisted development
- `CHANGELOG.md` — notable changes and decisions

## Contributing

This project follows spec-driven development:

1. Write or update a spec in `/spec/spec-NNN-purpose.md`.
2. Generate a `plan.md` in the same spec directory.
3. Implement test-first following the red-green-refactor cycle.
4. Keep documentation in sync with code changes.

See `AGENTS.md` for the full workflow and coding conventions.

## License

[GNU AGPL v3.0](LICENSE) — if you run a modified version of this software as a network service, you must offer its source code to the users of that service (AGPL §13). The source is available at https://codeberg.org/lunagcezar/tcg-matchmaker.
