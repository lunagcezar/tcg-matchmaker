---
title: Audit Remediation — Security, Business Rules and Interface Consistency
version: 1.0
date_created: 2026-12-01
last_updated: 2026-12-01
owner: OpenCode
tags:
  - security
  - validation
  - authorization
  - tournaments
  - frontend
  - ui
---

# Introduction

A static audit of the repository identified blocking defects in authentication, authorization, event participation, tournament generation, store management and interface layout. This specification defines the remediation of the P0 findings plus the structural interface fixes that affect several screens at once.

## 1. Purpose & Scope

### Purpose

- Make the public signup flow produce a usable account (Auth + `public.users` + consent).
- Remove the stored XSS in the Leaflet popup.
- Make the admin bootstrap atomic and fail-closed, and protect the last admin.
- Enforce authorization for organizers, stores and tournaments in the worker.
- Make suspension and account lock actually block API access.
- Validate match results and never report success when the database write failed.
- Fix Single Elimination generation and refuse to start formats that are not correct yet.
- Fix the Quasar grid/container/spacing defects that caused inconsistent sizing.

### Scope

- `packages/shared`: stricter schemas and constants.
- `packages/worker`: auth, events, tournaments, stores, moderation, middleware, geocoding.
- `packages/frontend`: signup, map, layouts, global styles, list/table components.
- `supabase/migrations`: bootstrap guard, atomic slot reservation, indexes, RLS policies.

### Out of scope

- Implementing Double Elimination, Swiss and Pool Play standings (formats are blocked at start until implemented).
- Web Push delivery worker.
- Full UI re-theming.

## 2. Requirements

- **REQ-001**: `POST /api/auth/signup` must create the Auth user, the `public.users` row and the consent row, compensating on failure.
- **REQ-002**: Signup must pass Turnstile server-side and must not be skippable by omitting the token.
- **REQ-003**: `countAdminUsers` must propagate database errors; errors are never treated as "no admin".
- **REQ-004**: Admin bootstrap must be claimed atomically; only one claim can exist per installation.
- **REQ-005**: The last remaining admin cannot be deleted by the admin route.
- **REQ-006**: Event organizers are decided by the server; a client cannot assign an event to another user.
- **REQ-007**: Creating a store event requires an active store and owner/manager membership.
- **REQ-008**: `POST /api/events` rejects `type = tournament`.
- **REQ-009**: Tournament operations only accept events whose `type = tournament`.
- **REQ-010**: Participation capacity is reserved atomically in PostgreSQL.
- **REQ-011**: A declined participant may re-join; declined rows do not consume capacity.
- **REQ-012**: Match results require the winner to be a match participant, scores consistent with the winner, and a successful write.
- **REQ-013**: Single Elimination must connect every match to the next round and advance byes.
- **REQ-014**: Double Elimination, Swiss and Pool Play must not start while their algorithm is incomplete.
- **REQ-015**: Store members follow an explicit permission matrix; ownership can be transferred.
- **REQ-016**: Suspended/locked users receive 403 on protected routes.
- **REQ-017**: Rate limiting fails closed outside local development.
- **REQ-018**: Public listings hide drafts and cancelled events; public details hide suspended stores.
- **REQ-019**: Cursors are validated before being used in PostgREST filters.
- **REQ-020**: Log sanitization is recursive.
- **REQ-021**: The frontend grid uses Quasar `row`/`col-*` correctly; no Tailwind-only utilities remain.
- **REQ-022**: The app shell uses a fluid container with a maximum width instead of decreasing percentages.
- **REQ-023**: Page padding is defined once; forms stack on mobile; dark-mode unread notifications are readable.
- **REQ-024**: The Leaflet popup treats event names as text, not HTML.

## 3. Acceptance Criteria

- **AC-001**: Given a new signup, when it succeeds, then the same UUID exists in `auth.users`, `public.users` and `consents`.
- **AC-002**: Given two parallel onboarding requests, when both run, then exactly one admin is created.
- **AC-003**: Given a player with no organizer role, when creating a tournament, then the API returns 403.
- **AC-004**: Given a match with players A and B, when reporting winner C, then the API returns 400.
- **AC-005**: Given a full event, when two users join concurrently, then at most one is accepted.
- **AC-006**: Given a four-player single elimination, when the bracket is generated, then both semifinals point to the final and the final has no `next_match_id`.
- **AC-007**: Given `bracket_type = swiss`, when starting the tournament, then the API returns 400 with a clear message.
- **AC-008**: Given an event name containing HTML, when the map popup opens, then the markup is shown as text.
- **AC-009**: Given a viewport of 1279px and 1280px, when the shell renders, then its width does not decrease.
- **AC-010**: Given the store list at `md`, when rendered, then cards form a three-column grid.

## 4. Test Scenarios

1. Signup success, signup without Turnstile token, signup profile failure compensation.
2. Onboarding concurrency guard (claim taken), admin count failure.
3. Last admin deletion blocked.
4. Event creation with foreign organizer, with store organizer without membership, with inactive store.
5. `POST /api/events` with `type = tournament`.
6. Tournament route called with a match id.
7. Join event: full, declined re-join, concurrent reservation.
8. Match report: foreign winner, inconsistent score, failed write.
9. Bracket builders: N = 0, 1, 2, 3, 4, 5, 8; byes; next match links.
10. Store member matrix and ownership transfer.
11. Suspended user blocked by middleware.
12. Cursor validation (invalid base64, invalid UUID, invalid date).
13. UI: popup escaping, store grid structure, shell CSS values.
