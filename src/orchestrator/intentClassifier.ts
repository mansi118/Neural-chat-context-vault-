import { z } from 'zod';
import type { Generator } from './generators/anthropic.js';
import { intentLabelSchema, type IntentLabel } from '../shared/types.js';

const INTENT_SYSTEM = `You classify a user's last message into one intent label. Reply with strict JSON only.

Labels:
- "approval_response": user is approving or rejecting a previously proposed action ("approve", "send it", "no don't").
- "delegation": user explicitly asks to hand off to another agent ("ask Sales to draft", "have COS schedule").
- "task_request": user is asking for an action that produces a side effect (send email, schedule meeting, create task).
- "info_query": user is asking for information from memory or external data (no side effect).
- "feedback": user is critiquing prior assistant behavior ("don't do that again", "do it more like X").
- "hard_reasoning": user is asking for non-trivial multi-step reasoning, planning, or analysis.
- "chat": casual conversation, greeting, small talk.

Tie-breakers:
- Between info_query and chat, prefer info_query if any factual question is present.
- Between task_request and hard_reasoning, prefer task_request if a side effect is implied.

Reply ONLY with: {"intent": "<label>", "confidence": <0..1>}`;

const intentResponseSchema = z.object({
  intent: intentLabelSchema,
  confidence: z.number().min(0).max(1),
});

export interface ClassifyResult {
  intent: IntentLabel;
  confidence: number;
}

export class IntentClassifier {
  constructor(private readonly haiku: Generator) {}

  async classify(userText: string): Promise<ClassifyResult> {
    const out = await this.haiku.complete({
      system: INTENT_SYSTEM,
      systemCacheKey: 'intent-v1',
      messages: [{ role: 'user', content: userText.slice(0, 2000) }],
      maxTokens: 64,
      temperature: 0,
    });
    const json = extractJson(out.text);
    const parsed = intentResponseSchema.safeParse(json);
    if (!parsed.success) return { intent: 'chat', confidence: 0.3 };
    return parsed.data;
  }
}

function extractJson(text: string): unknown {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    return JSON.parse(match[0]);
  } catch {
    return null;
  }
}
