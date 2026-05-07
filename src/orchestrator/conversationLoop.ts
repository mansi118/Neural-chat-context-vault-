import type { Config } from '../shared/config.js';
import { IdempotencyHit, TokenBudgetExceeded } from '../shared/errors.js';
import { IdempotencyStore } from '../shared/idempotency.js';
import { KeyedMutex } from '../shared/locks.js';
import type { Logger } from '../shared/logging.js';
import type {
  InboundEvent,
  OutboundResponse,
  ProposalRef,
} from '../shared/types.js';
import type { PalaceClient } from '../palace/client.js';
import { detectHallucinatedActionClaims, parseActions } from './actionParser.js';
import type { Generator } from './generators/anthropic.js';
import type { IntentClassifier } from './intentClassifier.js';
import { NEURAL_CHAT_PERSONA } from './personas.js';
import type { NeopRouter } from './neopRouter.js';
import type { SkillsRegistry } from './skillsRegistry.js';

export type GeneratorLike = Generator;

export interface InboundObserver {
  onInbound(event: InboundEvent): Promise<unknown> | unknown;
}

export interface ConversationLoopDeps {
  palace: PalaceClient;
  classifier: IntentClassifier;
  skills: SkillsRegistry;
  router: NeopRouter;
  generators: { sonnet: Generator; haiku: Generator; opus: Generator };
  logger: Logger;
  config: Config;
  proactive?: InboundObserver;
}

interface UserBudget {
  tokens: number;
  resetAt: number;
}

export class ConversationLoop {
  private readonly mutex = new KeyedMutex();
  private readonly idempotency = new IdempotencyStore();
  private readonly budgets = new Map<string, UserBudget>();

  constructor(private readonly deps: ConversationLoopDeps) {}

  async handleTurn(event: InboundEvent): Promise<OutboundResponse> {
    const idempKey = `${event.channel}:${event.externalId}`;
    if (!this.idempotency.recordIfNew(idempKey)) {
      throw new IdempotencyHit(event.externalId);
    }
    const lockKey = `${event.userId}:${event.sessionId}`;
    return this.mutex.run(lockKey, () => this.runTurn(event));
  }

  private async runTurn(event: InboundEvent): Promise<OutboundResponse> {
    const log = this.deps.logger.child({
      traceId: event.traceId,
      userId: event.userId,
      sessionId: event.sessionId,
      channel: event.channel,
    });
    const userText = extractUserText(event);
    this.assertBudget(event.userId);

    await this.deps.palace.writeChatEvent({
      tenantId: event.tenantId,
      userId: event.userId,
      sessionId: event.sessionId,
      channel: event.channel,
      direction: 'inbound',
      contentText: userText,
      traceId: event.traceId,
      externalId: event.externalId,
    });

    if (this.deps.proactive) {
      void Promise.resolve(this.deps.proactive.onInbound(event)).catch(
        (err: unknown) => log.warn({ err }, 'proactive.onInbound failed'),
      );
    }

    const [intentResult, contextResult] = await Promise.all([
      this.deps.classifier.classify(userText),
      this.deps.palace.assembleUserContext({
        tenantId: event.tenantId,
        userId: event.userId,
        query: userText,
        sessionId: event.sessionId,
        maxTokens: 5000,
        traceId: event.traceId,
      }),
    ]);
    log.info(
      { intent: intentResult.intent, confidence: intentResult.confidence, contextHits: contextResult.resultCount },
      'classify+context complete',
    );

    const route = this.deps.router.route(intentResult.intent, userText);
    if (route.kind === 'delegate') {
      const text = `I'd hand this off to ${route.neop} but cross-NEop delegation lands in Phase 3. I'll handle it myself for now.`;
      await this.deps.palace.writeChatEvent({
        tenantId: event.tenantId,
        userId: event.userId,
        sessionId: event.sessionId,
        channel: event.channel,
        direction: 'outbound',
        contentText: text,
        traceId: event.traceId,
        intentLabel: intentResult.intent,
      });
      return { text, proposals: [], intent: intentResult.intent, traceId: event.traceId };
    }

    const skills = this.deps.skills.loadFor(intentResult.intent);
    const skillBlock = skills
      .map((s) => `## Skill: ${s.name}\n${s.systemFragment}`)
      .join('\n\n');
    const system = [NEURAL_CHAT_PERSONA, skillBlock ? `\n# Active skills\n${skillBlock}` : '']
      .filter(Boolean)
      .join('\n\n');

    const userMessage = [
      '# Memory context (read-only, current as of this turn)',
      contextResult.text,
      '',
      '# User',
      userText,
    ].join('\n');

    const generator =
      intentResult.intent === 'hard_reasoning' ? this.deps.generators.opus : this.deps.generators.sonnet;
    const completion = await generator.complete({
      system,
      systemCacheKey: 'persona-v1',
      messages: [{ role: 'user', content: userMessage }],
      maxTokens: 1500,
      temperature: 0.4,
    });
    this.recordTokens(event.userId, completion.inputTokens + completion.outputTokens);

    const parsed = parseActions(completion.text);
    if (parsed.malformed > 0) {
      log.warn({ malformed: parsed.malformed }, 'malformed action tags dropped');
    }

    let responseText = parsed.text;
    if (parsed.actions.length > 0) {
      const violations = detectHallucinatedActionClaims(responseText);
      if (violations.length > 0) {
        log.error({ violations }, 'past-tense violation with pending proposals');
        responseText += "\n\n(I haven't actually done that yet — see the approval card.)";
      }
    }

    const proposals: ProposalRef[] = [];
    for (const action of parsed.actions) {
      const r = await this.deps.palace.proposeAction({
        tenantId: event.tenantId,
        userId: event.userId,
        proposer: { kind: 'orchestrator', instanceId: `neural_chat.${event.userId}` },
        action,
        traceId: event.traceId,
      });
      const ref: ProposalRef = {
        proposedActionId: r.proposedActionId,
        expiresAt: r.expiresAt,
        status: r.status,
      };
      if (r.approvalToken) ref.approvalToken = r.approvalToken;
      proposals.push(ref);
    }

    await this.deps.palace.writeChatEvent({
      tenantId: event.tenantId,
      userId: event.userId,
      sessionId: event.sessionId,
      channel: event.channel,
      direction: 'outbound',
      contentText: responseText,
      traceId: event.traceId,
      intentLabel: intentResult.intent,
    });

    void this.deps.palace
      .ingestExchange({
        tenantId: event.tenantId,
        userId: event.userId,
        human: userText,
        assistant: responseText,
        timestamp: event.timestamp,
        sessionId: event.sessionId,
        channel: event.channel,
        traceId: event.traceId,
      })
      .catch((err: unknown) => log.warn({ err }, 'ingestExchange failed (non-blocking)'));

    return {
      text: responseText,
      proposals,
      intent: intentResult.intent,
      traceId: event.traceId,
      contextDigest: {
        paletteL0Tokens: contextResult.paletteL0Tokens,
        paletteL1Tokens: contextResult.paletteL1Tokens,
        chatL0Turns: contextResult.chatL0Turns,
        paletteL2Hits: contextResult.paletteL2Hits,
        confidence: contextResult.searchConfidence,
      },
    };
  }

  private assertBudget(userId: string): void {
    const now = Date.now();
    const budget = this.budgets.get(userId);
    if (!budget || budget.resetAt <= now) {
      this.budgets.set(userId, { tokens: 0, resetAt: nextResetUtc(now) });
      return;
    }
    if (budget.tokens >= this.deps.config.userDailyTokenCap) {
      throw new TokenBudgetExceeded(userId);
    }
  }

  private recordTokens(userId: string, tokens: number): void {
    const now = Date.now();
    const budget = this.budgets.get(userId) ?? { tokens: 0, resetAt: nextResetUtc(now) };
    if (budget.resetAt <= now) {
      this.budgets.set(userId, { tokens, resetAt: nextResetUtc(now) });
    } else {
      this.budgets.set(userId, { tokens: budget.tokens + tokens, resetAt: budget.resetAt });
    }
  }
}

function extractUserText(event: InboundEvent): string {
  if (event.content.type === 'text') return event.content.text;
  if (event.content.type === 'attachment') {
    return `[attachment: ${event.content.mime} ${event.content.url}]`;
  }
  return `[event: ${JSON.stringify(event.content.event).slice(0, 500)}]`;
}

function nextResetUtc(now: number): number {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d.getTime();
}
