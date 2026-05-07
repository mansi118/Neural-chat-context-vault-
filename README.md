# NEOS Neural Chat

Per-user personal AI co-worker that sits on top of **CORTEX-PALACE** (memory) and **OpenClaw** (runtime). Currently scoped to **Phase 1** of the implementation plan: single-user reactive assistant across web, WhatsApp, email, and calendar.

This is the orchestrator + adapters layer. The memory primitives live in [`NEOS_Memory`](https://github.com/mansi118/NEOS_Memory) (CORTEX-PALACE).

---

## Status

**Tests:** 35/35 passing · **Typecheck:** clean · **Build:** emits to `dist/` · **Server:** boots in ~500ms

| Phase 1 step | Status | Notes |
|---|---|---|
| 1.1 Repo + skeleton | ✅ done | Hono, Zod, pino, Anthropic SDK, Convex client |
| 1.2 Conversation loop | ✅ done | full turn lifecycle, idempotency, per-session locking, token budget, hallucination invariant |
| 1.3 Web adapter | ✅ partial | Hono `POST /v1/web/turn` (no React UI yet) |
| 1.4 WhatsApp adapter | 🟡 stub | needs WA Business API creds |
| 1.5 Email/Gmail adapter | 🟡 stub | needs Gmail MCP OAuth + GCP Pub/Sub |
| 1.6 Calendar adapter | 🟡 stub | needs Google Calendar OAuth |
| 1.7 Approval gate UI | ⛔ deferred | depends on 1.3 UI |
| 1.8 Skills | ✅ 3 of 6 | `email_triage`, `pattern_recall`, `vip_signal` |

**Phase 0 prereqs** (PALACE-side schema migration + new Convex actions) are documented in [`docs/phase-0-prereqs/`](./docs/phase-0-prereqs/) but **not yet deployed**. Until they land, `ConvexPalaceClient` will throw `PalaceUnavailable`. The orchestrator falls back to `MockPalaceClient` when `CONVEX_URL` is unset.

---

## Quick start

```bash
npm install
cp .env.example .env.local
# minimum: ANTHROPIC_API_KEY
# leave CONVEX_URL unset to use MockPalaceClient

npm run dev
```

Smoke test:

```bash
curl -sS http://localhost:8080/health
# {"ok":true,"palace":{"ok":true,"detail":"mock"},"skills":3}

curl -sS -X POST http://localhost:8080/v1/web/turn \
  -H 'content-type: application/json' \
  -d '{"userId":"ml","tenantId":"neuraledge","content":{"type":"text","text":"what is on my calendar"}}'
```

Run the full check suite:

```bash
npm run typecheck   # tsc -p tsconfig.check.json
npm run build       # tsc + copy skill .md files
npm test            # vitest run
```

---

## Layout

```
src/
├── orchestrator/        conversation loop, intent classifier, action parser,
│                        skills registry, anthropic generators, persona
├── palace/              typed seam to PALACE
│   ├── client.ts        the PalaceClient interface (5 methods)
│   ├── mockClient.ts    in-memory dev/test impl
│   └── convexClient.ts  real impl — depends on Phase 0 prereqs
├── adapters/
│   ├── web/             Hono POST /v1/web/turn — fully wired
│   ├── whatsapp/        stub (Phase 1.4)
│   ├── gmail/           stub (Phase 1.5)
│   └── calendar/        stub (Phase 1.6)
├── executor/            validates approval tokens, performs side effects
├── skills/files/        NeP markdown skill files (loaded at startup)
├── shared/              Zod types, logging, tracing, idempotency, per-key mutex, errors
└── server.ts            Hono app composition + bootstrap

tests/unit/              35 tests across 6 files
docs/phase-0-prereqs/    schema diffs + action implementations for NEOS_Memory
scripts/                 build helpers (skill copy)
```

---

## Hard invariants

1. **Honest-to-user:** the orchestrator never claims a side effect happened until the executor confirms. Enforced by `actionParser.detectHallucinatedActionClaims` (regex catch) + persona system prompt + a unit test that fuzzes for past-tense action verbs.
2. **Approval gate:** every outbound side effect requires a single-use, time-bound approval token issued by PALACE. `Executor.executeWithToken` consumes atomically.
3. **Turn serialization:** per-`(userId, sessionId)` turns serialized via `KeyedMutex` — no interleaved state races.
4. **Idempotency:** webhook re-deliveries deduped by `(channel, externalId)` for 7 days.
5. **Token budget:** per-user daily cap soft-fails the turn rather than running up cost.

---

## How it talks to PALACE

The `PalaceClient` interface is the single seam:

| Method | When called | Convex function |
|---|---|---|
| `writeChatEvent` | every inbound + outbound turn | `chat:writeEvent` (mutation) |
| `assembleUserContext` | every turn (parallel with intent classify) | `serving/assembleUserContext` (action) |
| `proposeAction` | for each LLM-emitted action tag | `actions/propose` (action) |
| `consumeApprovalToken` | executor before performing side effect | `actions/consumeToken` (mutation) |
| `ingestExchange` | after every turn (fire-and-forget) | `ingestion/ingest:ingestExchange` (action) — extends existing |
| `health` | `/health` endpoint | `palace:health` (query) |

The first four are **net-new in PALACE** and live as drafts in [`docs/phase-0-prereqs/02-actions-and-helpers.md`](./docs/phase-0-prereqs/02-actions-and-helpers.md). Schema additions are in [`docs/phase-0-prereqs/01-schema-migration.md`](./docs/phase-0-prereqs/01-schema-migration.md).

---

## Roadmap

This repo covers Phase 1 only. The full plan (Phases D → 4) lives in `Memory organisation/` design docs:

- **Phase D** — decisions to lock (tenant model, auth boundary, embedding stack, bridge fix path, AAAK, repo layout)
- **Phase 0** — PALACE foundations (schema, ACL upgrades, action primitives, Bedrock rotation, bridge fix)
- **Phase 1** — single-user personal assistant *(this repo, in flight)*
- **Phase 2** — proactivity (heartbeat, daily brief, EOD rollup, VIP signals)
- **Phase 3** — multi-NEop coordination (Sales/COS/Axe NEops over the agent bus)
- **Phase 4** — team chat (Matrix as Slack replacement, AI-to-AI cross-user)

---

## License

Private. NeuralEDGE / Synlex Technologies PVT. LTD.
