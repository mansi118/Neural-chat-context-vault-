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
import { morningBriefTrigger } from '../../../../src/proactive/triggers/morningBrief.js';
import type { TriggerContext } from '../../../../src/proactive/types.js';
import { MockPalaceClient } from '../../../../src/palace/mockClient.js';

function silentLogger() {
  return pino({ level: 'silent' });
}

class StubGenerator implements Generator {
  constructor(private readonly text: string) {}
  complete(_input: CompletionInput): Promise<CompletionOutput> {
    return Promise.resolve({
      text: this.text,
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 0,
      cacheCreateTokens: 0,
    });
  }
}

function buildCtx(opts: {
  clock: FakeClock;
  morningBriefTime?: string;
  briefSentOn?: string;
  timezoneOffsetMin?: number;
}): TriggerContext {
  const palace = new MockPalaceClient();
  return {
    palace,
    generators: {
      sonnet: new StubGenerator('• 09:00 standup\n• reply to alice\n• ship phase 2'),
      haiku: new StubGenerator('haiku-stub'),
    },
    logger: silentLogger(),
    clock: opts.clock,
    observer: new Observer(),
    scheduler: new Scheduler(),
    prefs: {
      userId: 'ml',
      tenantId: 'neuraledge',
      proactivityTiers: { send_email: 'auto', send_whatsapp: 'auto', modify_calendar: 'confirm', post_matrix: 'auto' },
      morningBriefTime: opts.morningBriefTime ?? '07:00',
      eodRollupTime: '18:00',
      vipContacts: [],
      routines: [],
      alwaysAllowRules: [],
      preferredBriefChannel: 'matrix',
      timezoneOffsetMin: opts.timezoneOffsetMin ?? 0,
    },
    briefing: {
      userId: 'ml',
      morningBriefSentOn: opts.briefSentOn,
    },
    tenantId: 'neuraledge',
  };
}

describe('morningBriefTrigger', () => {
  it('fires within ±5 min of brief time', async () => {
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 2)); // 07:02 UTC
    const ctx = buildCtx({ clock, morningBriefTime: '07:00' });
    const out = await morningBriefTrigger.tick(ctx);
    expect(out).not.toBeNull();
    expect(out?.action.kind).toBe('post_matrix');
    expect(out?.userId).toBe('ml');
    expect(out?.action.payload).toMatchObject({ body: expect.stringContaining('standup') });
  });

  it('skips outside the window', async () => {
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 30));
    const ctx = buildCtx({ clock, morningBriefTime: '07:00' });
    expect(await morningBriefTrigger.tick(ctx)).toBeNull();
  });

  it('skips if already sent today (local)', async () => {
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 0));
    const ctx = buildCtx({ clock, morningBriefTime: '07:00', briefSentOn: '2026-05-07' });
    expect(await morningBriefTrigger.tick(ctx)).toBeNull();
  });

  it('respects timezone offset for local date', async () => {
    // 23:00 UTC on May 7 = 04:30 IST May 8 (offset 330)
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 23, 30));
    const ctx = buildCtx({
      clock,
      morningBriefTime: '05:00',
      timezoneOffsetMin: 330,
      briefSentOn: '2026-05-07', // sent yesterday local
    });
    const out = await morningBriefTrigger.tick(ctx);
    expect(out).not.toBeNull(); // new local date, should fire
  });

  it('falls back to post_matrix when channel pref unset', async () => {
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 0));
    const ctx = buildCtx({ clock });
    delete (ctx.prefs as { preferredBriefChannel?: unknown }).preferredBriefChannel;
    const out = await morningBriefTrigger.tick(ctx);
    expect(out?.action.kind).toBe('post_matrix');
  });

  it('chooses send_email when preferred', async () => {
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 0));
    const ctx = buildCtx({ clock });
    ctx.prefs.preferredBriefChannel = 'email';
    const out = await morningBriefTrigger.tick(ctx);
    expect(out?.action.kind).toBe('send_email');
    expect((out?.action.payload as { subject?: string }).subject).toMatch(/Morning brief — 2026-/);
  });
});
