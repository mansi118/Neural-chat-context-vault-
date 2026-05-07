import type { ProposedAction } from '../shared/types.js';

export interface ChatEventInput {
  tenantId: string;
  userId: string;
  sessionId: string;
  channel: string;
  direction: 'inbound' | 'outbound';
  contentText: string;
  intentLabel?: string;
  parentEventId?: string;
  traceId: string;
  externalId?: string;
}

export interface ChatEventRecord extends ChatEventInput {
  eventId: string;
  createdAt: number;
}

export interface AssembleContextInput {
  tenantId: string;
  userId: string;
  query: string;
  sessionId: string;
  maxTokens?: number;
  traceId: string;
}

export interface AssembleContextOutput {
  text: string;
  tokenEstimate: number;
  searchConfidence: 'high' | 'medium' | 'low';
  resultCount: number;
  paletteL0Tokens: number;
  paletteL1Tokens: number;
  chatL0Turns: number;
  paletteL2Hits: number;
}

export interface ProposeInput {
  tenantId: string;
  userId: string;
  proposer: { kind: 'orchestrator' | 'neop'; instanceId: string };
  action: ProposedAction;
  ttlSec?: number;
  traceId: string;
}

export interface ProposeOutput {
  proposedActionId: string;
  expiresAt: number;
  status: 'pending' | 'auto_approved' | 'rejected_by_policy';
  approvalToken?: string;
}

export interface IngestExchangeInput {
  tenantId: string;
  userId: string;
  human: string;
  assistant: string;
  timestamp: number;
  sessionId: string;
  channel: string;
  traceId: string;
}

export interface ConsumeTokenInput {
  tokenId: string;
  executorId: string;
  traceId: string;
}

export interface ConsumeTokenOutput {
  proposedActionId: string;
  userId: string;
  tenantId: string;
  action: ProposedAction;
}

// ─── Phase 2: proactivity reads ──────────────────────────────

export interface ActiveUserRef {
  userId: string;
  tenantId: string;
}

export interface UserPreferencesRecord {
  userId: string;
  tenantId: string;
  proactivityTiers: Record<string, 'auto' | 'confirm' | 'silent_only'>;
  morningBriefTime: string;          // 'HH:MM' (UTC)
  eodRollupTime: string;
  vipContacts: string[];
  routines: unknown[];
  alwaysAllowRules: unknown[];
  preferredBriefChannel?: 'web' | 'whatsapp' | 'email' | 'matrix';
  timezoneOffsetMin?: number;        // minutes from UTC; defaults to 0
}

export interface BriefingStateRecord {
  userId: string;
  morningBriefSentOn?: string;       // 'YYYY-MM-DD' user-local
  eodRollupSentOn?: string;
}

export interface RecordBriefingStateInput {
  userId: string;
  tenantId: string;
  morningBriefSentOn?: string;
  eodRollupSentOn?: string;
}

export interface PalaceClient {
  writeChatEvent(input: ChatEventInput): Promise<ChatEventRecord>;
  assembleUserContext(input: AssembleContextInput): Promise<AssembleContextOutput>;
  proposeAction(input: ProposeInput): Promise<ProposeOutput>;
  consumeApprovalToken(input: ConsumeTokenInput): Promise<ConsumeTokenOutput>;
  ingestExchange(input: IngestExchangeInput): Promise<void>;
  health(): Promise<{ ok: boolean; detail?: string }>;

  // Phase 2 proactivity reads
  listActiveUsers(input: { tenantId: string }): Promise<ActiveUserRef[]>;
  getUserPreferences(input: { userId: string; tenantId: string }): Promise<UserPreferencesRecord | null>;
  getBriefingState(input: { userId: string }): Promise<BriefingStateRecord>;
  recordBriefingState(input: RecordBriefingStateInput): Promise<void>;
}
