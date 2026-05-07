// Phase 1.5 — STUB. Gmail via MCP + Pub/Sub push.
//
// TODO before going live:
// - GCP project + Pub/Sub topic + per-user watch
// - OAuth flow: gmail.readonly + gmail.send scopes
// - user_credentials encryption at rest in PALACE
// - Triage flow: priority -> conversationLoop, normal -> ingestExchange directly
// - Outbound: send_email handler in executor uses stored OAuth token
//
// This file exists so the layout is in place; not wired in server.ts yet.

import { Hono } from 'hono';

export function gmailRoutes(): Hono {
  const app = new Hono();
  app.all('/webhooks/gmail', (c) => c.json({ error: 'not_implemented_phase_1_5' }, 501));
  return app;
}
