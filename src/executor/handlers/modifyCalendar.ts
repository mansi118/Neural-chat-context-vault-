import type { ExecuteHandler } from '../executor.js';

// Phase 2 — STUB. Calendar mutations are deferred to Phase 2 alongside
// proactive scheduling. In Phase 1 the action surfaces in the approvals UI
// with an explanation that execution is deferred.
export const modifyCalendarHandler: ExecuteHandler = async (action, ctx) => {
  ctx.logger.warn(
    { target: action.action.target },
    'modifyCalendar handler deferred to Phase 2',
  );
  return { ok: false, detail: 'modify_calendar deferred to Phase 2' };
};
