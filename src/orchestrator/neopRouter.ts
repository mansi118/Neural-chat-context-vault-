import type { IntentLabel } from '../shared/types.js';

export type RouteDecision =
  | { kind: 'self_handle' }
  | { kind: 'delegate'; neop: 'sales' | 'cos' | 'axe' | 'operations' };

/**
 * Phase 1 stub: every turn is self-handled. Phase 3 wires real bus delegation.
 */
export class NeopRouter {
  route(_intent: IntentLabel, _userText: string): RouteDecision {
    return { kind: 'self_handle' };
  }
}
