import { newApprovalToken, newProposalId } from '../shared/tracing.js';
import { ApprovalTokenInvalid } from '../shared/errors.js';
import type {
  ActiveUserRef,
  AssembleContextInput,
  AssembleContextOutput,
  BriefingStateRecord,
  ChatEventInput,
  ChatEventRecord,
  ConsumeTokenInput,
  ConsumeTokenOutput,
  IngestExchangeInput,
  PalaceClient,
  ProposeInput,
  ProposeOutput,
  RecordBriefingStateInput,
  UserPreferencesRecord,
} from './client.js';

interface PendingProposal extends ProposeInput {
  proposedActionId: string;
  expiresAt: number;
  approvalToken: string;
  consumedAt?: number;
}

export class MockPalaceClient implements PalaceClient {
  readonly chatEvents: ChatEventRecord[] = [];
  readonly proposals: PendingProposal[] = [];
  readonly ingested: IngestExchangeInput[] = [];
  readonly activeUsers: ActiveUserRef[] = [];
  readonly userPrefs = new Map<string, UserPreferencesRecord>();
  readonly briefingStates = new Map<string, BriefingStateRecord>();

  contextResponse: AssembleContextOutput = {
    text: '[MOCK CONTEXT]',
    tokenEstimate: 50,
    searchConfidence: 'medium',
    resultCount: 0,
    paletteL0Tokens: 50,
    paletteL1Tokens: 0,
    chatL0Turns: 0,
    paletteL2Hits: 0,
  };

  async writeChatEvent(input: ChatEventInput): Promise<ChatEventRecord> {
    const record: ChatEventRecord = {
      ...input,
      eventId: `evt_${this.chatEvents.length + 1}`,
      createdAt: Date.now(),
    };
    this.chatEvents.push(record);
    return record;
  }

  async assembleUserContext(_input: AssembleContextInput): Promise<AssembleContextOutput> {
    return { ...this.contextResponse };
  }

  async proposeAction(input: ProposeInput): Promise<ProposeOutput> {
    const proposedActionId = newProposalId();
    const expiresAt = Date.now() + (input.ttlSec ?? 300) * 1000;
    const approvalToken = newApprovalToken();
    this.proposals.push({ ...input, proposedActionId, expiresAt, approvalToken });
    return { proposedActionId, expiresAt, status: 'pending', approvalToken };
  }

  async consumeApprovalToken(input: ConsumeTokenInput): Promise<ConsumeTokenOutput> {
    const proposal = this.proposals.find((p) => p.approvalToken === input.tokenId);
    if (!proposal) throw new ApprovalTokenInvalid('missing');
    if (proposal.consumedAt) throw new ApprovalTokenInvalid('consumed');
    if (proposal.expiresAt <= Date.now()) throw new ApprovalTokenInvalid('expired');
    proposal.consumedAt = Date.now();
    return {
      proposedActionId: proposal.proposedActionId,
      userId: proposal.userId,
      tenantId: proposal.tenantId,
      action: proposal.action,
    };
  }

  async ingestExchange(input: IngestExchangeInput): Promise<void> {
    this.ingested.push(input);
  }

  async health() {
    return { ok: true, detail: 'mock' };
  }

  async listActiveUsers(_input: { tenantId: string }): Promise<ActiveUserRef[]> {
    return [...this.activeUsers];
  }

  async getUserPreferences(input: { userId: string; tenantId: string }): Promise<UserPreferencesRecord | null> {
    return this.userPrefs.get(input.userId) ?? null;
  }

  async getBriefingState(input: { userId: string }): Promise<BriefingStateRecord> {
    return this.briefingStates.get(input.userId) ?? { userId: input.userId };
  }

  async recordBriefingState(input: RecordBriefingStateInput): Promise<void> {
    const existing = this.briefingStates.get(input.userId) ?? { userId: input.userId };
    this.briefingStates.set(input.userId, {
      userId: input.userId,
      morningBriefSentOn: input.morningBriefSentOn ?? existing.morningBriefSentOn,
      eodRollupSentOn: input.eodRollupSentOn ?? existing.eodRollupSentOn,
    });
  }
}
