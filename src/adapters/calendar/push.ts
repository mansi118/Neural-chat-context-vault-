// Phase 1.6 — STUB. Google Calendar push notifications.
//
// TODO before going live:
// - GCal channel registration with sync token storage in user_credentials
// - On push: fetch events since sync token, upsert into wing=user_<emp>, hall=calendar
// - Recurring events: each instance is its own closet (instance-id keyed)
// - Read-only this phase; modify via executor lands in Phase 2
//
// This file exists so the layout is in place; not wired in server.ts yet.

import { Hono } from 'hono';

export function calendarRoutes(): Hono {
  const app = new Hono();
  app.all('/webhooks/calendar', (c) => c.json({ error: 'not_implemented_phase_1_6' }, 501));
  return app;
}
