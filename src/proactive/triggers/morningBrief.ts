import { newTraceId } from '../../shared/tracing.js';
import { parseHHMM, toLocal } from '../clock.js';
import type {
  TimeTrigger,
  TriggerContext,
  TriggerOutput,
} from '../types.js';

const BRIEF_SYSTEM = `You are composing a one-shot morning brief for the user.

Rules:
- Lead with the most time-sensitive item (next meeting, urgent email).
- 5–8 short bullets max.
- Group: Calendar / Inbox / Tasks / Memory hits.
- If a section is empty, omit it — never say "you have no meetings today".
- Do not invent items; only use what's in the memory context.
- Tone: direct, no greeting, no signoff.`;

const FIRE_WINDOW_MIN = 5;

function defaultChannelToActionKind(
  pref: 'web' | 'whatsapp' | 'email' | 'matrix' | undefined,
): 'send_email' | 'send_whatsapp' | 'post_matrix' {
  switch (pref) {
    case 'whatsapp':
      return 'send_whatsapp';
    case 'email':
      return 'send_email';
    case 'matrix':
    case 'web':
    default:
      return 'post_matrix';
  }
}

export const morningBriefTrigger: TimeTrigger = {
  id: 'morning_brief',
  kind: 'time',
  async tick(ctx: TriggerContext): Promise<TriggerOutput | null> {
    const now = ctx.clock.now();
    const offset = ctx.prefs.timezoneOffsetMin ?? 0;
    const local = toLocal(now, offset);

    if (ctx.briefing.morningBriefSentOn === local.dateString) return null;

    const briefMinutes = parseHHMM(ctx.prefs.morningBriefTime);
    if (!Number.isFinite(briefMinutes)) {
      ctx.logger.warn(
        { userId: ctx.prefs.userId, value: ctx.prefs.morningBriefTime },
        'invalid morningBriefTime — skipping',
      );
      return null;
    }
    const localMinutes = local.hours * 60 + local.minutes;
    if (Math.abs(localMinutes - briefMinutes) > FIRE_WINDOW_MIN) return null;

    const traceId = newTraceId();
    const context = await ctx.palace.assembleUserContext({
      tenantId: ctx.tenantId,
      userId: ctx.prefs.userId,
      query:
        'morning brief: today\'s calendar, priority emails, open tasks, recent decisions',
      sessionId: 'proactive.morning_brief',
      maxTokens: 4000,
      traceId,
    });

    const draft = await ctx.generators.sonnet.complete({
      system: BRIEF_SYSTEM,
      systemCacheKey: 'morning-brief-v1',
      messages: [
        {
          role: 'user',
          content: `Compose the morning brief for ${ctx.prefs.userId}.\n\n=== Memory context ===\n${context.text}`,
        },
      ],
      maxTokens: 600,
      temperature: 0.4,
    });

    const kind = defaultChannelToActionKind(ctx.prefs.preferredBriefChannel);

    return {
      triggerId: 'morning_brief',
      userId: ctx.prefs.userId,
      reason: `morning brief at user's preferred time ${ctx.prefs.morningBriefTime} (local)`,
      action: {
        kind,
        target: ctx.prefs.userId,
        payload: {
          subject: kind === 'send_email' ? `Morning brief — ${local.dateString}` : undefined,
          body: draft.text.trim(),
          generatedAt: now,
        },
        estimatedCost: 0,
      },
      ttlSec: 8 * 60 * 60,
    };
  },
};
