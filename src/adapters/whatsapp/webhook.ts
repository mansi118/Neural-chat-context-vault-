// Phase 1.4 — STUB. WhatsApp Business API webhook receiver.
//
// TODO before going live:
// - Verify META webhook signature with WHATSAPP_APP_SECRET
// - Map wa_phone -> userId via user_credentials.whatsappNumber
// - Idempotency on wa_message_id
// - Voice notes: ack receipt, store attachment ref, do not transcribe (Phase 5)
// - Outbound quick-reply parser for 'approve <id>' / 'reject <id>'
// - Confirmation message after executor confirms
//
// This file exists so the layout is in place; routes are NOT registered in
// server.ts until credentials and tier are confirmed.

import { Hono } from 'hono';

export function whatsappRoutes(): Hono {
  const app = new Hono();
  app.all('/webhooks/whatsapp', (c) => c.json({ error: 'not_implemented_phase_1_4' }, 501));
  return app;
}
