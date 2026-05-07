export class NeuralChatError extends Error {
  readonly code: string;
  override readonly cause?: unknown;
  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = 'NeuralChatError';
    this.code = code;
    this.cause = cause;
  }
}

export class IdempotencyHit extends NeuralChatError {
  constructor(externalId: string) {
    super('idempotency_hit', `Duplicate event ${externalId}`);
  }
}

export class PalaceUnavailable extends NeuralChatError {
  constructor(detail: string, cause?: unknown) {
    super('palace_unavailable', `PALACE call failed: ${detail}`, cause);
  }
}

export class TokenBudgetExceeded extends NeuralChatError {
  constructor(userId: string) {
    super('token_budget_exceeded', `Daily token cap exceeded for ${userId}`);
  }
}

export class ApprovalTokenInvalid extends NeuralChatError {
  constructor(reason: 'missing' | 'expired' | 'consumed' | 'mismatch') {
    super('approval_token_invalid', `Approval token invalid: ${reason}`);
  }
}
