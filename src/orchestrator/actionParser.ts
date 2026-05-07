import { proposedActionSchema, type ProposedAction } from '../shared/types.js';

const ACTION_TAG = /<action\s+kind="([^"]+)">\s*([\s\S]*?)\s*<\/action>/g;

export interface ParsedResponse {
  text: string;
  actions: ProposedAction[];
  malformed: number;
}

export function parseActions(raw: string): ParsedResponse {
  const actions: ProposedAction[] = [];
  let malformed = 0;
  const cleaned = raw.replace(ACTION_TAG, (_match, kind: string, body: string) => {
    const json = safeParseJson(body);
    if (!json) {
      malformed += 1;
      return '';
    }
    const candidate = { kind, ...json };
    const result = proposedActionSchema.safeParse(candidate);
    if (!result.success) {
      malformed += 1;
      return '';
    }
    actions.push(result.data);
    return '';
  });
  return {
    text: cleaned.replace(/\n{3,}/g, '\n\n').trim(),
    actions,
    malformed,
  };
}

function safeParseJson(text: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text);
    return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const PAST_TENSE_PATTERNS: RegExp[] = [
  /\bI (?:have |just )?(?:sent|emailed|scheduled|messaged|posted|created|moved|cancelled|booked|added|forwarded|replied)\b/i,
  /\bI(?:'ve| have) (?:gone ahead and |just )?(?:sent|emailed|scheduled|messaged|posted|created|moved|cancelled|booked|added|forwarded|replied)\b/i,
];

/**
 * Detects past-tense action claims in assistant text. When proposals are pending,
 * the assistant must not claim a side effect happened until the executor confirms.
 */
export function detectHallucinatedActionClaims(text: string): string[] {
  const hits: string[] = [];
  for (const pattern of PAST_TENSE_PATTERNS) {
    const m = text.match(pattern);
    if (m) hits.push(m[0]);
  }
  return hits;
}
