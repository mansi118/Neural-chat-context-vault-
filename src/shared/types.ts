import { z } from 'zod';

export const channelSchema = z.enum([
  'web',
  'whatsapp',
  'email',
  'calendar',
  'matrix',
  'neop_bus',
]);
export type Channel = z.infer<typeof channelSchema>;

export const intentLabelSchema = z.enum([
  'chat',
  'task_request',
  'info_query',
  'delegation',
  'approval_response',
  'feedback',
  'hard_reasoning',
]);
export type IntentLabel = z.infer<typeof intentLabelSchema>;

export const inboundContentSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().min(1) }),
  z.object({ type: z.literal('attachment'), url: z.string().url(), mime: z.string() }),
  z.object({ type: z.literal('event'), event: z.unknown() }),
]);
export type InboundContent = z.infer<typeof inboundContentSchema>;

export const inboundEventSchema = z.object({
  tenantId: z.string().min(1),
  userId: z.string().min(1),
  channel: channelSchema,
  externalId: z.string().min(1),
  timestamp: z.number().int(),
  content: inboundContentSchema,
  metadata: z.record(z.unknown()).default({}),
  traceId: z.string().min(1),
  sessionId: z.string().min(1),
});
export type InboundEvent = z.infer<typeof inboundEventSchema>;

export const proposedActionKindSchema = z.enum([
  'send_email',
  'send_whatsapp',
  'modify_calendar',
  'post_matrix',
]);
export type ProposedActionKind = z.infer<typeof proposedActionKindSchema>;

export const proposedActionSchema = z.object({
  kind: proposedActionKindSchema,
  target: z.string().min(1),
  payload: z.unknown(),
  estimatedCost: z.number().nonnegative().default(0),
  reason: z.string().optional(),
});
export type ProposedAction = z.infer<typeof proposedActionSchema>;

export const proposalRefSchema = z.object({
  proposedActionId: z.string(),
  expiresAt: z.number().int(),
  status: z.enum(['pending', 'auto_approved', 'rejected_by_policy']),
  approvalToken: z.string().optional(),
});
export type ProposalRef = z.infer<typeof proposalRefSchema>;

export const contextDigestSchema = z.object({
  paletteL0Tokens: z.number().int().nonnegative(),
  paletteL1Tokens: z.number().int().nonnegative(),
  chatL0Turns: z.number().int().nonnegative(),
  paletteL2Hits: z.number().int().nonnegative(),
  confidence: z.enum(['high', 'medium', 'low']),
});
export type ContextDigest = z.infer<typeof contextDigestSchema>;

export const outboundResponseSchema = z.object({
  text: z.string(),
  proposals: z.array(proposalRefSchema),
  intent: intentLabelSchema,
  traceId: z.string(),
  contextDigest: contextDigestSchema.optional(),
});
export type OutboundResponse = z.infer<typeof outboundResponseSchema>;

export const skillFragmentSchema = z.object({
  name: z.string(),
  systemFragment: z.string(),
  whenToLoad: z.array(intentLabelSchema),
  priority: z.number().int().default(50),
});
export type SkillFragment = z.infer<typeof skillFragmentSchema>;
