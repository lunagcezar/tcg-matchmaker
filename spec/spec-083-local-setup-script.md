---
title: Cross-platform local setup script
version: 1.0
date_created: 2026-12-02
last_updated: 2026-12-02
owner: OpenCode
tags:
  - tooling
  - dx
  - supabase
---

# Introduction

The previous local bootstrap was a bash script (`scripts/setup-dev.sh`) that
depended on `curl`, `grep`, `cut` and `seq`. It did not run on Windows without
Git Bash/WSL and it did not configure the frontend/worker environment files.
This specification replaces it with a Node script that mirrors the setup
experience used in `controle-de-vendas`.

## 1. Purpose & Scope

### Purpose

- One command to bootstrap local development on Windows, macOS and Linux.
- Keep environment files and Supabase credentials in sync automatically.
- Make the seed Auth-user creation idempotent and safe to re-run.

### Scope

- `scripts/setup-local-supabase.mjs` and `scripts/lib/setup-local/*`.
- Root `package.json` scripts and `.gitignore` entries.
- README, `docs/dev-setup.md`, `AGENTS.md`, `CHANGELOG.md`.
- Unit tests for the pure helpers (`node --test`).

### Out of scope

- Production secret management.
- Remote database migrations (`supabase db push --remote`).

## 2. Requirements

- **REQ-001**: `pnpm setup:local` must start Supabase if it is not running.
- **REQ-002**: Credentials must be read from `supabase status -o env` and never
  hardcoded.
- **REQ-003**: `packages/frontend/.env` and `packages/worker/.dev.vars` must be
  created/updated preserving comments and unmanaged keys.
- **REQ-004**: Existing env files pointing to a remote Supabase must not be
  overwritten without `--force`.
- **REQ-005**: Default execution must apply pending migrations without dropping
  data; `--reset` must require confirmation (or `--yes`).
- **REQ-006**: The five seed Auth users must be created or updated idempotently
  using the Auth Admin API and the UUIDs from `supabase/seed.sql`.
- **REQ-007**: `--dry-run` must not write files or mutate the database.
- **REQ-008**: The script must work on Windows without bash.
- **REQ-009**: `--types` must regenerate `packages/shared/src/database.types.ts`.

## 3. Acceptance Criteria

- **AC-001**: Given Supabase stopped, when `pnpm setup:local` runs, then
  `supabase start` runs before reading credentials.
- **AC-002**: Given an empty `packages/frontend/.env`, when the script runs,
  then it contains `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`
  pointing at the local stack.
- **AC-003**: Given `packages/worker/.dev.vars` already contains a custom
  `NOMINATIM_USER_AGENT`, when the script runs, then that value is preserved.
- **AC-004**: Given an env file pointing at `https://xyz.supabase.co`, when the
  script runs without `--force`, then it aborts with a clear message.
- **AC-005**: Given the seed profiles exist, when the script runs twice, then
  the second run updates the Auth users instead of failing.
- **AC-006**: Given `--dry-run`, when the script runs, then no `.env`/`.dev.vars`
  file is written and no database command is executed.

## 4. Test Scenarios

1. Parse `supabase status -o env` with quotes, comments and informational lines.
2. Merge env files preserving unmanaged keys and only-if-missing values.
3. Reject remote URLs with `isLocalSupabaseUrl`.
4. Seed fixture contains the five fixed UUIDs and `password123`.
5. `--help` prints all flags.
6. `pnpm test:setup` passes.
