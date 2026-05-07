# Phase 0 prerequisites — what to land in NEOS_Memory

This directory contains the concrete diffs and new files that **must be applied to `NEOS_Memory`** before `NEOS_NeuralChat`'s `ConvexPalaceClient` can work end-to-end. Until these land, run the orchestrator with `CONVEX_URL` unset to use `MockPalaceClient`.

These are *prerequisites* — review and apply in `NEOS_Memory`, not here.

## Index

1. **[01-schema-migration.md](./01-schema-migration.md)** — five new tables (`chat_events`, `proposed_actions`, `approval_tokens`, `user_preferences`, `user_credentials`), three field additions (`closets.userId`, `wings.ownerType`, `wings.ownerId`), two new hall types (`communications`, `calendar`).
2. **[02-actions-and-helpers.md](./02-actions-and-helpers.md)** — Convex actions and mutations the orchestrator calls: `serving/assembleUserContext`, `actions/propose`, `actions/consumeToken`, `chat/writeEvent`. Plus the small ACL extension to support wildcard wing matching (`user_*`).

## What the orchestrator needs at runtime

These are the function references in `src/palace/convexClient.ts`:

| Convex function | Used by |
|---|---|
| `chat:writeEvent` (mutation) | every turn writes inbound + outbound |
| `serving/assembleUserContext:assembleUserContext` (action) | every turn reads context |
| `actions/propose:propose` (action) | every action emitted by LLM |
| `actions/consumeToken:consume` (mutation) | executor before performing side effect |
| `ingestion/ingest:ingestExchange` (action) | already exists in NEOS_Memory; extend with `userId` arg |
| `palace:health` (query) | health check |

`ingestion/ingest:ingestExchange` already exists at `convex/ingestion/ingest.ts`. The migration in `01-schema-migration.md` adds an optional `userId` arg and a corresponding `closets.userId` field; the existing 442 closets backfill to `null`.

## Apply order

1. Schema migration (additive only — no destructive changes).
2. ACL wildcard extension.
3. New actions and helpers.
4. Per-user provisioning script (see `02-actions-and-helpers.md` § Provisioning).
5. Provision ML, Mansi, Rahul.
6. Smoke from orchestrator with `CONVEX_URL` set: `curl /health` should report `palace.ok: true`.
