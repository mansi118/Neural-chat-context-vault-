import type { ExecuteHandler } from '../executor.js';

// Phase 1.5 — STUB. Real impl uses Gmail MCP send_message with the user's
// stored OAuth token. Until 1.5 lands this returns ok=false so the approval
// surface shows "execution failed" rather than silently dropping.
export const sendEmailHandler: ExecuteHandler = async (action, ctx) => {
  ctx.logger.warn(
    { target: action.action.target },
    'sendEmail handler not implemented (Phase 1.5)',
  );
  return { ok: false, detail: 'send_email not implemented in Phase 1.5 stub' };
};
