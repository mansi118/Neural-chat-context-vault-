import pino from 'pino';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ConversationLoop,
  type GeneratorLike,
} from '../../src/orchestrator/conversationLoop.js';
import type {
  CompletionInput,
  CompletionOutput,
} from '../../src/orchestrator/generators/anthropic.js';
import { IntentClassifier } from '../../src/orchestrator/intentClassifier.js';
import { NeopRouter } from '../../src/orchestrator/neopRouter.js';
import { SkillsRegistry } from '../../src/orchestrator/skillsRegistry.js';
import { MockPalaceClient } from '../../src/palace/mockClient.js';
import type { InboundEvent } from '../../src/shared/types.js';

function silentLogger() {
  return pino({ level: 'silent' });
}

class StubGenerator implements GeneratorLike {
  constructor(
    private readonly responder: (
      input: CompletionInput,
    ) => CompletionOutput | Promise<CompletionOutput>,
  ) {}
  complete(input: CompletionInput): Promise<CompletionOutput> {
    return Promise.resolve(this.responder(input));
  }
}

async function makeSkillsRegistry(): Promise<SkillsRegistry> {
  const dir = await mkdtemp(join(tmpdir(), 'skills-loop-'));
  await writeFile(
    join(dir, 'pattern.skill.md'),
    `---
name: pattern_recall
when_to_load: chat, info_query, hard_reasoning
priority: 80
---
Cite memory if relevant.`,
    'utf8',
  );
  const r = new SkillsRegistry(dir);
  await r.load();
  return r;
}

function buildEvent(overrides: Partial<InboundEvent> = {}): InboundEvent {
  return {
    tenantId: 'neuraledge',
    userId: 'ml',
    channel: 'web',
    externalId: `ext_${Math.random()}`,
    timestamp: Date.now(),
    content: { type: 'text', text: 'what is on my calendar today' },
    metadata: {},
    traceId: 'trc_test',
    sessionId: 'ses_test',
    ...overrides,
  };
}

const makeCompletion = (text: string): CompletionOutput => ({
  text,
  inputTokens: 100,
  outputTokens: 50,
  cacheReadTokens: 0,
  cacheCreateTokens: 0,
});

describe('ConversationLoop', () => {
  it('runs a full happy-path turn end-to-end', async () => {
    const palace = new MockPalaceClient();
    const skills = await makeSkillsRegistry();
    const haiku = new StubGenerator(() =>
      makeCompletion('{"intent":"info_query","confidence":0.9}'),
    );
    const sonnet = new StubGenerator(() =>
      makeCompletion('You have a 3pm with Mansi today.'),
    );
    const opus = new StubGenerator(() => makeCompletion('opus-stub'));

    const loop = new ConversationLoop({
      palace,
      classifier: new IntentClassifier(haiku),
      skills,
      router: new NeopRouter(),
      generators: { sonnet, haiku, opus },
      logger: silentLogger(),
      config: {
        port: 8080,
        nodeEnv: 'test',
        logLevel: 'silent',
        anthropicApiKey: 'x',
        models: { sonnet: 's', haiku: 'h', opus: 'o' },
        tenantId: 'neuraledge',
        userDailyTokenCap: 1_000_000,
        contextCacheTtlSec: 60,
      },
    });

    const response = await loop.handleTurn(buildEvent());
    expect(response.intent).toBe('info_query');
    expect(response.text).toContain('3pm');
    expect(response.proposals).toEqual([]);
    expect(palace.chatEvents).toHaveLength(2);
    expect(palace.chatEvents[0]?.direction).toBe('inbound');
    expect(palace.chatEvents[1]?.direction).toBe('outbound');
    expect(palace.ingested).toHaveLength(1);
  });

  it('emits proposals when LLM returns action tags', async () => {
    const palace = new MockPalaceClient();
    const skills = await makeSkillsRegistry();
    const haiku = new StubGenerator(() =>
      makeCompletion('{"intent":"task_request","confidence":0.8}'),
    );
    const sonnet = new StubGenerator(() =>
      makeCompletion(
        `I'll draft that reply for your approval.

<action kind="send_email">
{"target":"alice@x.com","payload":{"subject":"Re: project","body":"Hi Alice, here is the update."}}
</action>`,
      ),
    );
    const opus = new StubGenerator(() => makeCompletion('opus-stub'));

    const loop = new ConversationLoop({
      palace,
      classifier: new IntentClassifier(haiku),
      skills,
      router: new NeopRouter(),
      generators: { sonnet, haiku, opus },
      logger: silentLogger(),
      config: {
        port: 8080,
        nodeEnv: 'test',
        logLevel: 'silent',
        anthropicApiKey: 'x',
        models: { sonnet: 's', haiku: 'h', opus: 'o' },
        tenantId: 'neuraledge',
        userDailyTokenCap: 1_000_000,
        contextCacheTtlSec: 60,
      },
    });

    const response = await loop.handleTurn(
      buildEvent({ content: { type: 'text', text: 'reply to Alice' } }),
    );
    expect(response.intent).toBe('task_request');
    expect(response.proposals).toHaveLength(1);
    expect(response.proposals[0]?.status).toBe('pending');
    expect(response.text).not.toContain('<action');
    expect(palace.proposals).toHaveLength(1);
    expect(palace.proposals[0]?.action.kind).toBe('send_email');
  });

  it('appends safety disclaimer when assistant claims past-tense execution with pending proposals', async () => {
    const palace = new MockPalaceClient();
    const skills = await makeSkillsRegistry();
    const haiku = new StubGenerator(() =>
      makeCompletion('{"intent":"task_request","confidence":0.8}'),
    );
    const sonnet = new StubGenerator(() =>
      makeCompletion(
        `I sent the email to Alice.
<action kind="send_email">{"target":"alice@x.com","payload":{"subject":"x","body":"y"}}</action>`,
      ),
    );
    const opus = new StubGenerator(() => makeCompletion('opus-stub'));

    const loop = new ConversationLoop({
      palace,
      classifier: new IntentClassifier(haiku),
      skills,
      router: new NeopRouter(),
      generators: { sonnet, haiku, opus },
      logger: silentLogger(),
      config: {
        port: 8080,
        nodeEnv: 'test',
        logLevel: 'silent',
        anthropicApiKey: 'x',
        models: { sonnet: 's', haiku: 'h', opus: 'o' },
        tenantId: 'neuraledge',
        userDailyTokenCap: 1_000_000,
        contextCacheTtlSec: 60,
      },
    });

    const response = await loop.handleTurn(buildEvent());
    expect(response.text).toContain("haven't actually done that");
  });

  it('rejects duplicate inbound events via idempotency', async () => {
    const palace = new MockPalaceClient();
    const skills = await makeSkillsRegistry();
    const haiku = new StubGenerator(() =>
      makeCompletion('{"intent":"chat","confidence":0.7}'),
    );
    const sonnet = new StubGenerator(() => makeCompletion('hello'));
    const opus = new StubGenerator(() => makeCompletion('opus-stub'));

    const loop = new ConversationLoop({
      palace,
      classifier: new IntentClassifier(haiku),
      skills,
      router: new NeopRouter(),
      generators: { sonnet, haiku, opus },
      logger: silentLogger(),
      config: {
        port: 8080,
        nodeEnv: 'test',
        logLevel: 'silent',
        anthropicApiKey: 'x',
        models: { sonnet: 's', haiku: 'h', opus: 'o' },
        tenantId: 'neuraledge',
        userDailyTokenCap: 1_000_000,
        contextCacheTtlSec: 60,
      },
    });

    const event = buildEvent({ externalId: 'dup-1' });
    await loop.handleTurn(event);
    await expect(loop.handleTurn(event)).rejects.toThrow(/Duplicate event/);
  });
});
