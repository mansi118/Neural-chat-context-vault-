import type { Generator } from '../orchestrator/generators/anthropic.js';
import type { Logger } from '../shared/logging.js';
import type {
  BriefingStateRecord,
  PalaceClient,
  UserPreferencesRecord,
} from '../palace/client.js';
import type { InboundEvent, ProposedAction } from '../shared/types.js';
import type { Clock } from './clock.js';
import type { Observer } from './observer.js';
import type { Scheduler } from './scheduler.js';

export interface TriggerContext {
  palace: PalaceClient;
  generators: { sonnet: Generator; haiku: Generator };
  logger: Logger;
  clock: Clock;
  observer: Observer;
  scheduler: Scheduler;
  prefs: UserPreferencesRecord;
  briefing: BriefingStateRecord;
  tenantId: string;
}

export interface TriggerOutput {
  triggerId: string;
  userId: string;
  reason: string;
  action: ProposedAction;
  ttlSec?: number;
}

export interface TimeTrigger {
  id: string;
  kind: 'time';
  tick(ctx: TriggerContext): Promise<TriggerOutput | null>;
}

export interface EventTrigger {
  id: string;
  kind: 'event';
  match(event: InboundEvent, prefs: UserPreferencesRecord): boolean;
  evaluate(event: InboundEvent, ctx: TriggerContext): Promise<TriggerOutput | null>;
}

export type Trigger = TimeTrigger | EventTrigger;

export interface ScheduledTask {
  id: string;
  userId: string;
  triggerId: string;
  executeAt: number;
  payload: Record<string, unknown>;
}
