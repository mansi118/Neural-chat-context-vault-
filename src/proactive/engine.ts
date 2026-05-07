import type { Generator } from '../orchestrator/generators/anthropic.js';
import type { Logger } from '../shared/logging.js';
import type { PalaceClient } from '../palace/client.js';
import type { InboundEvent } from '../shared/types.js';
import { newTraceId } from '../shared/tracing.js';
import { type Clock, systemClock, toLocal } from './clock.js';
import { Observer } from './observer.js';
import { Proposer } from './proposer.js';
import { Scheduler } from './scheduler.js';
import {
  DEFAULT_EVENT_TRIGGERS,
  DEFAULT_TIME_TRIGGERS,
} from './triggers/index.js';
import type {
  EventTrigger,
  TimeTrigger,
  TriggerContext,
  TriggerOutput,
} from './types.js';

export interface ProactiveEngineDeps {
  palace: PalaceClient;
  generators: { sonnet: Generator; haiku: Generator };
  logger: Logger;
  tenantId: string;
  clock?: Clock;
  observer?: Observer;
  scheduler?: Scheduler;
  proposer?: Proposer;
  timeTriggers?: TimeTrigger[];
  eventTriggers?: EventTrigger[];
}

export interface TickResult {
  outputs: TriggerOutput[];
  errors: Array<{ triggerId: string; userId: string; err: unknown }>;
}

/**
 * Composes observer, scheduler, proposer, and the trigger registries.
 *
 * Two entry points:
 *   - tick(): runs all time triggers for all active users
 *   - onInbound(event): records the event and runs matching event triggers
 */
export class ProactiveEngine {
  private readonly clock: Clock;
  readonly observer: Observer;
  readonly scheduler: Scheduler;
  private readonly proposer: Proposer;
  private readonly timeTriggers: TimeTrigger[];
  private readonly eventTriggers: EventTrigger[];

  constructor(private readonly deps: ProactiveEngineDeps) {
    this.clock = deps.clock ?? systemClock;
    this.observer = deps.observer ?? new Observer();
    this.scheduler = deps.scheduler ?? new Scheduler();
    this.proposer = deps.proposer ?? new Proposer(deps.palace, deps.tenantId, deps.logger);
    this.timeTriggers = deps.timeTriggers ?? DEFAULT_TIME_TRIGGERS;
    this.eventTriggers = deps.eventTriggers ?? DEFAULT_EVENT_TRIGGERS;
  }

  async tick(): Promise<TickResult> {
    const outputs: TriggerOutput[] = [];
    const errors: TickResult['errors'] = [];
    const users = await this.deps.palace.listActiveUsers({ tenantId: this.deps.tenantId });

    for (const user of users) {
      const prefs = await this.deps.palace.getUserPreferences({
        userId: user.userId,
        tenantId: this.deps.tenantId,
      });
      if (!prefs) continue;
      const briefing = await this.deps.palace.getBriefingState({ userId: user.userId });

      for (const trigger of this.timeTriggers) {
        const ctx = this.buildContext(prefs, briefing);
        try {
          const out = await trigger.tick(ctx);
          if (!out) continue;
          await this.proposer.submit(out, newTraceId());
          outputs.push(out);
          await this.recordSideEffect(trigger.id, prefs.userId, prefs.tenantId);
        } catch (err) {
          this.deps.logger.error(
            { err, triggerId: trigger.id, userId: user.userId },
            'time trigger failed',
          );
          errors.push({ triggerId: trigger.id, userId: user.userId, err });
        }
      }
    }
    return { outputs, errors };
  }

  /** Called by the conversation loop on every inbound event. */
  async onInbound(event: InboundEvent): Promise<TickResult> {
    this.observer.record(event, this.clock.now());
    const outputs: TriggerOutput[] = [];
    const errors: TickResult['errors'] = [];

    const prefs = await this.deps.palace.getUserPreferences({
      userId: event.userId,
      tenantId: event.tenantId,
    });
    if (!prefs) return { outputs, errors };
    const briefing = await this.deps.palace.getBriefingState({ userId: event.userId });

    for (const trigger of this.eventTriggers) {
      if (!trigger.match(event, prefs)) continue;
      const ctx = this.buildContext(prefs, briefing);
      try {
        const out = await trigger.evaluate(event, ctx);
        if (!out) continue;
        await this.proposer.submit(out, event.traceId);
        outputs.push(out);
      } catch (err) {
        this.deps.logger.error(
          { err, triggerId: trigger.id, userId: event.userId },
          'event trigger failed',
        );
        errors.push({ triggerId: trigger.id, userId: event.userId, err });
      }
    }
    return { outputs, errors };
  }

  private buildContext(
    prefs: NonNullable<Awaited<ReturnType<PalaceClient['getUserPreferences']>>>,
    briefing: Awaited<ReturnType<PalaceClient['getBriefingState']>>,
  ): TriggerContext {
    return {
      palace: this.deps.palace,
      generators: this.deps.generators,
      logger: this.deps.logger,
      clock: this.clock,
      observer: this.observer,
      scheduler: this.scheduler,
      prefs,
      briefing,
      tenantId: this.deps.tenantId,
    };
  }

  private async recordSideEffect(
    triggerId: string,
    userId: string,
    tenantId: string,
  ): Promise<void> {
    if (triggerId === 'morning_brief') {
      const local = toLocal(this.clock.now());
      await this.deps.palace.recordBriefingState({
        userId,
        tenantId,
        morningBriefSentOn: local.dateString,
      });
    }
  }
}
