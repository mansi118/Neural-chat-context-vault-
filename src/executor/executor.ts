import type { PalaceClient, ConsumeTokenOutput } from '../palace/client.js';
import type { Logger } from '../shared/logging.js';
import type { ProposedActionKind } from '../shared/types.js';
import { sendEmailHandler } from './handlers/sendEmail.js';
import { sendWhatsappHandler } from './handlers/sendWhatsapp.js';
import { modifyCalendarHandler } from './handlers/modifyCalendar.js';

export interface ExecutionResult {
  ok: boolean;
  externalId?: string;
  detail?: string;
}

export interface ExecuteHandler {
  (action: ConsumeTokenOutput, ctx: ExecutorContext): Promise<ExecutionResult>;
}

export interface ExecutorContext {
  logger: Logger;
  traceId: string;
}

export class Executor {
  private readonly handlers: Partial<Record<ProposedActionKind, ExecuteHandler>>;

  constructor(
    private readonly palace: PalaceClient,
    private readonly executorId: string,
    private readonly logger: Logger,
  ) {
    this.handlers = {
      send_email: sendEmailHandler,
      send_whatsapp: sendWhatsappHandler,
      modify_calendar: modifyCalendarHandler,
      // post_matrix lands in Phase 4
    };
  }

  /**
   * Atomic: validates and consumes the token, dispatches to the handler. The
   * token is consumed even if the handler later fails — failures are logged and
   * surfaced; the user must initiate retry. This is intentional: a consumed
   * token cannot replay a side effect.
   */
  async executeWithToken(tokenId: string, traceId: string): Promise<ExecutionResult> {
    const log = this.logger.child({ traceId, executorId: this.executorId });
    const consumed = await this.palace.consumeApprovalToken({
      tokenId,
      executorId: this.executorId,
      traceId,
    });
    log.info({ kind: consumed.action.kind, target: consumed.action.target }, 'token consumed');

    const handler = this.handlers[consumed.action.kind];
    if (!handler) {
      log.error({ kind: consumed.action.kind }, 'no handler for action kind');
      return { ok: false, detail: `no_handler:${consumed.action.kind}` };
    }
    try {
      return await handler(consumed, { logger: log, traceId });
    } catch (err) {
      log.error({ err }, 'handler threw');
      return { ok: false, detail: String(err) };
    }
  }
}
