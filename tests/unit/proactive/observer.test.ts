import { describe, expect, it } from 'vitest';
import { Observer } from '../../../src/proactive/observer.js';
import type { InboundEvent } from '../../../src/shared/types.js';

function makeEvent(userId: string, externalId: string, channel: 'web' | 'whatsapp' = 'whatsapp'): InboundEvent {
  return {
    tenantId: 'neuraledge',
    userId,
    channel,
    externalId,
    timestamp: Date.now(),
    content: { type: 'text', text: 'hi' },
    metadata: {},
    traceId: `trc_${externalId}`,
    sessionId: 'ses_1',
  };
}

describe('Observer', () => {
  it('records and queries by user', () => {
    const o = new Observer();
    o.record(makeEvent('ml', 'e1'), 1_000);
    o.record(makeEvent('ml', 'e2'), 2_000);
    o.record(makeEvent('mansi', 'e3'), 3_000);
    expect(o.forUser('ml', 0)).toHaveLength(2);
    expect(o.forUser('mansi', 0)).toHaveLength(1);
  });

  it('filters by since', () => {
    const o = new Observer();
    o.record(makeEvent('ml', 'old'), 1_000);
    o.record(makeEvent('ml', 'new'), 5_000);
    expect(o.forUser('ml', 4_000).map((e) => e.externalId)).toEqual(['new']);
  });

  it('garbage-collects past maxAge', () => {
    const o = new Observer(1_000);
    o.record(makeEvent('ml', 'a'), 0);
    o.record(makeEvent('ml', 'b'), 500);
    o.record(makeEvent('ml', 'c'), 2_500);
    expect(o.size()).toBe(1);
    expect(o.forUser('ml', 0).map((e) => e.externalId)).toEqual(['c']);
  });
});
