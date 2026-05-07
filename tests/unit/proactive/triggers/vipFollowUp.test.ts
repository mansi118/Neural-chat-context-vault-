import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type {
  CompletionInput,
  CompletionOutput,
  Generator,
} from '../../../../src/orchestrator/generators/anthropic.js';
import { FakeClock } from '../../../../src/proactive/clock.js';
import { Observer } from '../../../../src/proactive/observer.js';
import { Scheduler } from '../../../../src/proactive/scheduler.js';
import {
  VIP_FOLLOWUP_DELAY_MS,
  vipFollowUpEventTrigger,
  vipFollowUpTimeTrigger,
} from '../../../../src/proactive/triggers/vipFollowUp.js';
import type { TriggerContext } from '../../../../src/proactive/types.js';
import { MockPalaceClient } from '../../../../src/palace/mockClient.js';
import type { InboundEvent } from '../../../../src/shared/types.js';

function silentLogger() {
  return pino({ level: 'silent' });
}

class StubGenerator implements Generator {
  complete(_input: CompletionInput): Promise<CompletionOutput> {
    return Promise.resolve({
      text: '',
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreateTokens: 0,
    });
  }
}

function buildCtx(opts: {
  clock: FakeClock;
  observer?: Observer;
  scheduler?: Scheduler;
  vipContacts?: string[];
}): TriggerContext {
  return {
    palace: new MockPalaceClient(),
    generators: { sonnet: new StubGenerator(), haiku: new StubGenerator() },
    logger: silentLogger(),
    clock: opts.clock,
    observer: opts.observer ?? new Observer(),
    scheduler: opts.scheduler ?? new Scheduler(),
    prefs: {
      userId: 'ml',
      tenantId: 'neuraledge',
      proactivityTiers: { send_email: 'auto', send_whatsapp: 'auto', modify_calendar: 'confirm', post_matrix: 'auto' },
      morningBriefTime: '07:00',
      eodRollupTime: '18:00',
      vipContacts: opts.vipContacts ?? ['+91-9876-VIP', 'naveen@x.com'],
      routines: [],
      alwaysAllowRules: [],
      preferredBriefChannel: 'whatsapp',
      timezoneOffsetMin: 0,
    },
    briefing: { userId: 'ml' },
    tenantId: 'neuraledge',
  };
}

function vipMessage(opts: {
  channel: 'whatsapp' | 'email' | 'web';
  from: string;
  text: string;
  externalId: string;
  userId?: string;
}): InboundEvent {
  return {
    tenantId: 'neuraledge',
    userId: opts.userId ?? 'ml',
    channel: opts.channel,
    externalId: opts.externalId,
    timestamp: Date.now(),
    content: { type: 'text', text: opts.text },
    metadata: { from: opts.from },
    traceId: `trc_${opts.externalId}`,
    sessionId: `ses_${opts.externalId}`,
  };
}

describe('vipFollowUpEventTrigger.match', () => {
  it('matches WhatsApp inbound from a VIP contact', () => {
    const ctx = buildCtx({ clock: new FakeClock(0) });
    const event = vipMessage({ channel: 'whatsapp', from: '+91-9876-VIP', text: 'urgent', externalId: 'm1' });
    expect(vipFollowUpEventTrigger.match(event, ctx.prefs)).toBe(true);
  });

  it('does not match non-VIP', () => {
    const ctx = buildCtx({ clock: new FakeClock(0) });
    const event = vipMessage({ channel: 'whatsapp', from: '+91-OTHER', text: 'hi', externalId: 'm2' });
    expect(vipFollowUpEventTrigger.match(event, ctx.prefs)).toBe(false);
  });

  it('does not match web channel even from VIP', () => {
    const ctx = buildCtx({ clock: new FakeClock(0) });
    const event = vipMessage({ channel: 'web', from: '+91-9876-VIP', text: 'x', externalId: 'm3' });
    expect(vipFollowUpEventTrigger.match(event, ctx.prefs)).toBe(false);
  });
});

describe('vipFollowUpEventTrigger.evaluate', () => {
  it('arms a scheduled task with the VIP follow-up delay', async () => {
    const clock = new FakeClock(1_000_000);
    const scheduler = new Scheduler();
    const ctx = buildCtx({ clock, scheduler });
    const event = vipMessage({ channel: 'whatsapp', from: '+91-9876-VIP', text: 'urgent', externalId: 'm1' });
    const out = await vipFollowUpEventTrigger.evaluate(event, ctx);
    expect(out).toBeNull();
    expect(scheduler.size()).toBe(1);
    const due = scheduler.due(clock.now() + VIP_FOLLOWUP_DELAY_MS);
    expect(due[0]?.userId).toBe('ml');
    expect(due[0]?.payload.vipFrom).toBe('+91-9876-VIP');
  });

  it('does not double-arm for the same external_id', async () => {
    const clock = new FakeClock(1_000_000);
    const scheduler = new Scheduler();
    const ctx = buildCtx({ clock, scheduler });
    const event = vipMessage({ channel: 'whatsapp', from: '+91-9876-VIP', text: 'urgent', externalId: 'm1' });
    await vipFollowUpEventTrigger.evaluate(event, ctx);
    await vipFollowUpEventTrigger.evaluate(event, ctx);
    expect(scheduler.size()).toBe(1);
  });
});

describe('vipFollowUpTimeTrigger.tick', () => {
  it('fires a reminder when no user response since arming', async () => {
    const armedAt = 1_000_000;
    const clock = new FakeClock(armedAt + VIP_FOLLOWUP_DELAY_MS);
    const observer = new Observer();
    const scheduler = new Scheduler();
    const ctx = buildCtx({ clock, observer, scheduler });

    // Arm the task manually.
    const event = vipMessage({ channel: 'whatsapp', from: 'naveen@x.com', text: 'when can we sync?', externalId: 'm1' });
    observer.record(event, armedAt);
    const armCtx = { ...ctx, clock: new FakeClock(armedAt) };
    await vipFollowUpEventTrigger.evaluate(event, armCtx);

    const out = await vipFollowUpTimeTrigger.tick(ctx);
    expect(out).not.toBeNull();
    expect(out?.action.kind).toBe('send_whatsapp');
    expect((out?.action.payload as { body: string }).body).toContain('naveen@x.com');
    expect(scheduler.size()).toBe(0); // consumed
  });

  it('drops the reminder if user has responded since arming', async () => {
    const armedAt = 1_000_000;
    const clock = new FakeClock(armedAt + VIP_FOLLOWUP_DELAY_MS);
    const observer = new Observer();
    const scheduler = new Scheduler();
    const ctx = buildCtx({ clock, observer, scheduler });

    // VIP message arrives over WA.
    const vipEvent = vipMessage({ channel: 'whatsapp', from: 'naveen@x.com', text: 'urgent', externalId: 'm1' });
    observer.record(vipEvent, armedAt);
    await vipFollowUpEventTrigger.evaluate(vipEvent, { ...ctx, clock: new FakeClock(armedAt) });

    // User responds via web 5 minutes later.
    const userResponse = vipMessage({ channel: 'web', from: 'ml', text: 'ok', externalId: 'r1' });
    observer.record(userResponse, armedAt + 5 * 60 * 1000);

    const out = await vipFollowUpTimeTrigger.tick(ctx);
    expect(out).toBeNull();
    expect(scheduler.size()).toBe(0); // consumed silently
  });

  it('returns null when no follow-ups are due', async () => {
    const clock = new FakeClock(1_000_000);
    const ctx = buildCtx({ clock });
    expect(await vipFollowUpTimeTrigger.tick(ctx)).toBeNull();
  });
});
