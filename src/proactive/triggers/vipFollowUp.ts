import type { InboundEvent } from '../../shared/types.js';
import type { UserPreferencesRecord } from '../../palace/client.js';
import type {
  EventTrigger,
  TimeTrigger,
  TriggerContext,
  TriggerOutput,
} from '../types.js';

export const VIP_FOLLOWUP_DELAY_MS = 30 * 60 * 1000;
const FOLLOWUP_TRIGGER_ID = 'vip_followup';

function extractFrom(event: InboundEvent): string | null {
  const meta = event.metadata as Record<string, unknown> | undefined;
  if (!meta) return null;
  const from = meta.from;
  return typeof from === 'string' ? from : null;
}

function extractText(event: InboundEvent): string {
  if (event.content.type === 'text') return event.content.text;
  if (event.content.type === 'attachment') return `[attachment: ${event.content.mime}]`;
  return '[event]';
}

/**
 * Arms a follow-up when an inbound from a VIP arrives over an external channel.
 * The actual reminder is fired by `vipFollowUpTimeTrigger` when the scheduled
 * task is due — unless the user has responded in the meantime.
 */
export const vipFollowUpEventTrigger: EventTrigger = {
  id: 'vip_followup_arm',
  kind: 'event',
  match(event: InboundEvent, prefs: UserPreferencesRecord): boolean {
    if (event.channel === 'web') return false;          // web turns are user-initiated already
    if (event.channel === 'neop_bus') return false;     // bus traffic is internal
    const from = extractFrom(event);
    if (!from) return false;
    return prefs.vipContacts.includes(from);
  },
  async evaluate(event: InboundEvent, ctx: TriggerContext): Promise<TriggerOutput | null> {
    const from = extractFrom(event) ?? 'unknown';
    const taskId = `${FOLLOWUP_TRIGGER_ID}:${event.userId}:${event.externalId}`;
    if (ctx.scheduler.has(taskId)) return null;

    ctx.scheduler.schedule({
      id: taskId,
      userId: event.userId,
      triggerId: FOLLOWUP_TRIGGER_ID,
      executeAt: ctx.clock.now() + VIP_FOLLOWUP_DELAY_MS,
      payload: {
        vipFrom: from,
        sourceChannel: event.channel,
        sourceExternalId: event.externalId,
        sourceContent: extractText(event).slice(0, 200),
        armedAt: ctx.clock.now(),
      },
    });
    return null;
  },
};

/**
 * Fires when a previously-armed follow-up is due. If the user has emitted
 * any chat turn since the original VIP message, the follow-up is dropped.
 */
export const vipFollowUpTimeTrigger: TimeTrigger = {
  id: FOLLOWUP_TRIGGER_ID,
  kind: 'time',
  async tick(ctx: TriggerContext): Promise<TriggerOutput | null> {
    const now = ctx.clock.now();
    const due = ctx.scheduler.due(now, ctx.prefs.userId)
      .filter((t) => t.triggerId === FOLLOWUP_TRIGGER_ID);
    if (due.length === 0) return null;

    const task = due[0]!;
    ctx.scheduler.consume(task.id);

    const armedAt = Number(task.payload.armedAt) || (now - VIP_FOLLOWUP_DELAY_MS);
    const sinceArmed = ctx.observer.forUser(ctx.prefs.userId, armedAt);
    const userResponded = sinceArmed.some((e) => e.channel !== task.payload.sourceChannel);
    if (userResponded) return null;

    const vipFrom = String(task.payload.vipFrom ?? 'a VIP contact');
    const preview = String(task.payload.sourceContent ?? '');
    const body = `Reminder: ${vipFrom} messaged you ~30 minutes ago and you haven't replied yet.\n\nMessage: "${preview}"`;

    return {
      triggerId: FOLLOWUP_TRIGGER_ID,
      userId: ctx.prefs.userId,
      reason: `VIP message from ${vipFrom} unanswered for >30 minutes`,
      action: {
        kind:
          ctx.prefs.preferredBriefChannel === 'whatsapp'
            ? 'send_whatsapp'
            : 'post_matrix',
        target: ctx.prefs.userId,
        payload: {
          body,
          vipFrom,
          armedAt,
        },
        estimatedCost: 0,
      },
      ttlSec: 60 * 60,
    };
  },
};
