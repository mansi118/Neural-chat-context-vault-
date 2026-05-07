import pino from 'pino';
import { describe, expect, it } from 'vitest';
import type {
  CompletionInput,
  CompletionOutput,
  Generator,
} from '../../../src/orchestrator/generators/anthropic.js';
import { FakeClock } from '../../../src/proactive/clock.js';
import { ProactiveEngine } from '../../../src/proactive/engine.js';
import { MockPalaceClient } from '../../../src/palace/mockClient.js';
import type { InboundEvent } from '../../../src/shared/types.js';

function silentLogger() {
  return pino({ level: 'silent' });
}

class StubGenerator implements Generator {
  constructor(private readonly text: string = 'morning brief body') {}
  complete(_input: CompletionInput): Promise<CompletionOutput> {
    return Promise.resolve({
      text: this.text,
      inputTokens: 50,
      outputTokens: 30,
      cacheReadTokens: 0,
      cacheCreateTokens: 0,
    });
  }
}

function setupPalaceWithMl(opts: { briefSentOn?: string; vips?: string[] } = {}): MockPalaceClient {
  const palace = new MockPalaceClient();
  palace.activeUsers.push({ userId: 'ml', tenantId: 'neuraledge' });
  palace.userPrefs.set('ml', {
    userId: 'ml',
    tenantId: 'neuraledge',
    proactivityTiers: { send_email: 'auto', send_whatsapp: 'auto', modify_calendar: 'confirm', post_matrix: 'auto' },
    morningBriefTime: '07:00',
    eodRollupTime: '18:00',
    vipContacts: opts.vips ?? ['+91-9876-VIP'],
    routines: [],
    alwaysAllowRules: [],
    preferredBriefChannel: 'matrix',
    timezoneOffsetMin: 0,
  });
  if (opts.briefSentOn) {
    palace.briefingStates.set('ml', { userId: 'ml', morningBriefSentOn: opts.briefSentOn });
  }
  return palace;
}

describe('ProactiveEngine.tick', () => {
  it('produces a morning_brief output, submits a proposal, and records briefing state', async () => {
    const palace = setupPalaceWithMl();
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 0)); // 07:00 UTC

    const engine = new ProactiveEngine({
      palace,
      generators: { sonnet: new StubGenerator('• standup at 9'), haiku: new StubGenerator() },
      logger: silentLogger(),
      tenantId: 'neuraledge',
      clock,
    });

    const result = await engine.tick();
    expect(result.errors).toEqual([]);
    expect(result.outputs).toHaveLength(1);
    expect(result.outputs[0]?.triggerId).toBe('morning_brief');
    expect(palace.proposals).toHaveLength(1);
    expect(palace.proposals[0]?.proposer.kind).toBe('orchestrator');
    expect(palace.proposals[0]?.proposer.instanceId).toBe('proactive.morning_brief');
    expect(palace.briefingStates.get('ml')?.morningBriefSentOn).toBe('2026-05-07');
  });

  it('does not double-fire morning_brief on second tick', async () => {
    const palace = setupPalaceWithMl();
    const clock = new FakeClock(Date.UTC(2026, 4, 7, 7, 0));
    const engine = new ProactiveEngine({
      palace,
      generators: { sonnet: new StubGenerator(), haiku: new StubGenerator() },
      logger: silentLogger(),
      tenantId: 'neuraledge',
      clock,
    });

    await engine.tick();
    clock.advance(60 * 1000);
    await engine.tick();
    expect(palace.proposals).toHaveLength(1);
  });

  it('skips users with no preferences', async () => {
    const palace = new MockPalaceClient();
    palace.activeUsers.push({ userId: 'ghost', tenantId: 'neuraledge' });
    const engine = new ProactiveEngine({
      palace,
      generators: { sonnet: new StubGenerator(), haiku: new StubGenerator() },
      logger: silentLogger(),
      tenantId: 'neuraledge',
      clock: new FakeClock(Date.UTC(2026, 4, 7, 7, 0)),
    });
    const result = await engine.tick();
    expect(result.outputs).toEqual([]);
    expect(palace.proposals).toEqual([]);
  });
});

describe('ProactiveEngine.onInbound', () => {
  it('records the event and arms vip_followup for a VIP message', async () => {
    const palace = setupPalaceWithMl({ vips: ['+91-9876-VIP'] });
    const clock = new FakeClock(1_000_000);
    const engine = new ProactiveEngine({
      palace,
      generators: { sonnet: new StubGenerator(), haiku: new StubGenerator() },
      logger: silentLogger(),
      tenantId: 'neuraledge',
      clock,
    });

    const event: InboundEvent = {
      tenantId: 'neuraledge',
      userId: 'ml',
      channel: 'whatsapp',
      externalId: 'm1',
      timestamp: 1_000_000,
      content: { type: 'text', text: 'urgent: deal' },
      metadata: { from: '+91-9876-VIP' },
      traceId: 'trc_t1',
      sessionId: 'ses_1',
    };
    const result = await engine.onInbound(event);
    expect(result.errors).toEqual([]);
    expect(result.outputs).toEqual([]); // arm only, no immediate proposal
    expect(engine.observer.size()).toBe(1);
    expect(engine.scheduler.size()).toBe(1);
  });

  it('on next tick after delay, fires the VIP reminder if user has not responded', async () => {
    const palace = setupPalaceWithMl({ vips: ['+91-9876-VIP'] });
    palace.userPrefs.get('ml')!.preferredBriefChannel = 'whatsapp';
    const clock = new FakeClock(1_000_000);
    const engine = new ProactiveEngine({
      palace,
      generators: { sonnet: new StubGenerator(), haiku: new StubGenerator() },
      logger: silentLogger(),
      tenantId: 'neuraledge',
      clock,
    });

    const event: InboundEvent = {
      tenantId: 'neuraledge',
      userId: 'ml',
      channel: 'whatsapp',
      externalId: 'm1',
      timestamp: 1_000_000,
      content: { type: 'text', text: 'urgent' },
      metadata: { from: '+91-9876-VIP' },
      traceId: 'trc_t1',
      sessionId: 'ses_1',
    };
    await engine.onInbound(event);

    // Move past the delay; also bump local time to a non-brief window so
    // morning_brief doesn't fire alongside vip_followup.
    clock.set(Date.UTC(2026, 4, 7, 12, 0));
    // Re-arm the scheduler manually since we changed clocks (the original arm used 1_000_000 + delay).
    engine.scheduler.schedule({
      id: 'vip_followup:ml:m1',
      userId: 'ml',
      triggerId: 'vip_followup',
      executeAt: clock.now() - 1_000,
      payload: {
        vipFrom: '+91-9876-VIP',
        sourceChannel: 'whatsapp',
        sourceExternalId: 'm1',
        sourceContent: 'urgent',
        armedAt: clock.now() - 35 * 60 * 1000,
      },
    });

    const result = await engine.tick();
    const vipOut = result.outputs.find((o) => o.triggerId === 'vip_followup');
    expect(vipOut).toBeDefined();
    expect(vipOut?.action.kind).toBe('send_whatsapp');
  });
});
