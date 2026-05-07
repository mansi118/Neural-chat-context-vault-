import type { ExecuteHandler } from '../executor.js';

// Phase 1.4 — STUB. Real impl uses WhatsApp Business API send_message.
export const sendWhatsappHandler: ExecuteHandler = async (action, ctx) => {
  ctx.logger.warn(
    { target: action.action.target },
    'sendWhatsapp handler not implemented (Phase 1.4)',
  );
  return { ok: false, detail: 'send_whatsapp not implemented in Phase 1.4 stub' };
};
