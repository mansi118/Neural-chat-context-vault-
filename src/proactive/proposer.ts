import type { Logger } from '../shared/logging.js';
import { newTraceId } from '../shared/tracing.js';
import type { PalaceClient, ProposeOutput } from '../palace/client.js';
import type { TriggerOutput } from './types.js';

/**
 * Submits a TriggerOutput to PALACE as a proposed_action and returns the
 * resulting ProposeOutput. PALACE-side respects user_preferences.proactivityTiers
 * — auto means immediate token issuance, confirm means pending, silent_only is rejected.
 */
export class Proposer {
  constructor(
    private readonly palace: PalaceClient,
    private readonly tenantId: string,
    private readonly logger: Logger,
  ) {}

  async submit(out: TriggerOutput, traceId: string = newTraceId()): Promise<ProposeOutput> {
    const action = { ...out.action, reason: out.reason };
    const result = await this.palace.proposeAction({
      tenantId: this.tenantId,
      userId: out.userId,
      proposer: { kind: 'orchestrator', instanceId: `proactive.${out.triggerId}` },
      action,
      ttlSec: out.ttlSec,
      traceId,
    });
    this.logger.info(
      {
        triggerId: out.triggerId,
        userId: out.userId,
        actionKind: action.kind,
        status: result.status,
        proposedActionId: result.proposedActionId,
        traceId,
      },
      'proactive proposal submitted',
    );
    return result;
  }
}
