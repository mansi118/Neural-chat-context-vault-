import { describe, expect, it } from 'vitest';
import {
  inboundEventSchema,
  proposedActionSchema,
  outboundResponseSchema,
} from '../../src/shared/types.js';

describe('inboundEventSchema', () => {
  it('accepts a well-formed text event', () => {
    const input = {
      tenantId: 'neuraledge',
      userId: 'ml',
      channel: 'web',
      externalId: 'ext_1',
      timestamp: 1_700_000_000_000,
      content: { type: 'text', text: 'hello' },
      metadata: {},
      traceId: 'trc_abc',
      sessionId: 'ses_1',
    };
    const result = inboundEventSchema.safeParse(input);
    expect(result.success).toBe(true);
  });

  it('rejects an empty userId', () => {
    const input = {
      tenantId: 'neuraledge',
      userId: '',
      channel: 'web',
      externalId: 'ext_1',
      timestamp: 1,
      content: { type: 'text', text: 'hi' },
      traceId: 'trc',
      sessionId: 'ses',
    };
    const result = inboundEventSchema.safeParse(input);
    expect(result.success).toBe(false);
  });

  it('defaults metadata to {}', () => {
    const input = {
      tenantId: 'neuraledge',
      userId: 'ml',
      channel: 'web',
      externalId: 'ext_1',
      timestamp: 1,
      content: { type: 'text', text: 'hi' },
      traceId: 'trc',
      sessionId: 'ses',
    };
    const result = inboundEventSchema.parse(input);
    expect(result.metadata).toEqual({});
  });

  it('rejects unknown channel', () => {
    const input = {
      tenantId: 'neuraledge',
      userId: 'ml',
      channel: 'fax',
      externalId: 'ext_1',
      timestamp: 1,
      content: { type: 'text', text: 'hi' },
      traceId: 'trc',
      sessionId: 'ses',
    };
    expect(inboundEventSchema.safeParse(input).success).toBe(false);
  });
});

describe('proposedActionSchema', () => {
  it('accepts a well-formed send_email proposal', () => {
    const input = {
      kind: 'send_email',
      target: 'alice@x.com',
      payload: { subject: 'hi', body: 'hello' },
    };
    const r = proposedActionSchema.safeParse(input);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.estimatedCost).toBe(0);
    }
  });

  it('rejects unknown kind', () => {
    const input = { kind: 'send_telegram', target: 'x', payload: {} };
    expect(proposedActionSchema.safeParse(input).success).toBe(false);
  });

  it('rejects empty target', () => {
    const input = { kind: 'send_email', target: '', payload: {} };
    expect(proposedActionSchema.safeParse(input).success).toBe(false);
  });
});

describe('outboundResponseSchema', () => {
  it('accepts response with no proposals', () => {
    const input = {
      text: 'hello',
      proposals: [],
      intent: 'chat',
      traceId: 'trc_x',
    };
    expect(outboundResponseSchema.safeParse(input).success).toBe(true);
  });
});
