import { ConvexHttpClient } from 'convex/browser';
import { PalaceUnavailable } from '../shared/errors.js';
import type {
  AssembleContextInput,
  AssembleContextOutput,
  ChatEventInput,
  ChatEventRecord,
  ConsumeTokenInput,
  ConsumeTokenOutput,
  IngestExchangeInput,
  PalaceClient,
  ProposeInput,
  ProposeOutput,
} from './client.js';

export interface ConvexPalaceConfig {
  url: string;
  serviceToken: string;
}

// String references to Convex functions that PALACE must expose. Phase 0 of the
// implementation plan (docs/phase-0-prereqs/) lands these. Until deployed, this
// client throws PalaceUnavailable on every call.
const FN = {
  writeChatEvent: 'chat:writeEvent',
  assembleUserContext: 'serving/assembleUserContext:assembleUserContext',
  propose: 'actions/propose:propose',
  consume: 'actions/consumeToken:consume',
  ingestExchange: 'ingestion/ingest:ingestExchange',
  health: 'palace:health',
} as const;

export class ConvexPalaceClient implements PalaceClient {
  private readonly client: ConvexHttpClient;

  constructor(config: ConvexPalaceConfig) {
    this.client = new ConvexHttpClient(config.url);
    this.client.setAuth(config.serviceToken);
  }

  async writeChatEvent(input: ChatEventInput): Promise<ChatEventRecord> {
    return this.call(FN.writeChatEvent, 'mutation', input);
  }

  async assembleUserContext(input: AssembleContextInput): Promise<AssembleContextOutput> {
    return this.call(FN.assembleUserContext, 'action', input);
  }

  async proposeAction(input: ProposeInput): Promise<ProposeOutput> {
    return this.call(FN.propose, 'action', input);
  }

  async consumeApprovalToken(input: ConsumeTokenInput): Promise<ConsumeTokenOutput> {
    return this.call(FN.consume, 'mutation', input);
  }

  async ingestExchange(input: IngestExchangeInput): Promise<void> {
    await this.call(FN.ingestExchange, 'action', input);
  }

  async health() {
    try {
      const r = await this.call<unknown>(FN.health, 'query', {});
      return { ok: true, detail: typeof r === 'string' ? r : JSON.stringify(r) };
    } catch (err) {
      return { ok: false, detail: String(err) };
    }
  }

  private async call<T>(
    name: string,
    kind: 'query' | 'mutation' | 'action',
    args: unknown,
  ): Promise<T> {
    try {
      const argsRecord = args as Record<string, unknown>;
      const fn = name as unknown;
      if (kind === 'query') {
        return (await this.client.query(fn as Parameters<ConvexHttpClient['query']>[0], argsRecord)) as T;
      }
      if (kind === 'mutation') {
        return (await this.client.mutation(fn as Parameters<ConvexHttpClient['mutation']>[0], argsRecord)) as T;
      }
      return (await this.client.action(fn as Parameters<ConvexHttpClient['action']>[0], argsRecord)) as T;
    } catch (err) {
      throw new PalaceUnavailable(`${name} (${kind}) failed`, err);
    }
  }
}
