import { Hono } from 'hono';
import { z } from 'zod';
import { newSessionId, newTraceId } from '../../shared/tracing.js';
import {
  inboundContentSchema,
  type InboundEvent,
} from '../../shared/types.js';
import type { ConversationLoop } from '../../orchestrator/conversationLoop.js';
import { IdempotencyHit, NeuralChatError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logging.js';

const turnRequestSchema = z.object({
  userId: z.string().min(1),
  tenantId: z.string().min(1),
  sessionId: z.string().min(1).optional(),
  externalId: z.string().min(1).optional(),
  content: inboundContentSchema,
});

export interface WebDeps {
  loop: ConversationLoop;
  logger: Logger;
}

export function webRoutes(deps: WebDeps): Hono {
  const app = new Hono();

  app.post('/v1/web/turn', async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsed = turnRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'invalid_request', issues: parsed.error.issues }, 400);
    }
    const traceId = newTraceId();
    const event: InboundEvent = {
      tenantId: parsed.data.tenantId,
      userId: parsed.data.userId,
      channel: 'web',
      externalId: parsed.data.externalId ?? traceId,
      timestamp: Date.now(),
      content: parsed.data.content,
      metadata: {},
      traceId,
      sessionId: parsed.data.sessionId ?? newSessionId(),
    };
    try {
      const response = await deps.loop.handleTurn(event);
      return c.json(response, 200);
    } catch (err) {
      if (err instanceof IdempotencyHit) {
        return c.json({ error: 'duplicate' }, 409);
      }
      const code = err instanceof NeuralChatError ? err.code : 'internal_error';
      deps.logger.error({ err, traceId, code }, 'turn failed');
      return c.json({ error: code, traceId }, 500);
    }
  });

  return app;
}
