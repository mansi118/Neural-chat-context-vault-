import { nanoid } from 'nanoid';

export function newTraceId(): string {
  return `trc_${nanoid(16)}`;
}

export function newSessionId(): string {
  return `ses_${nanoid(12)}`;
}

export function newProposalId(): string {
  return `pa_${nanoid(16)}`;
}

export function newApprovalToken(): string {
  return `tok_${nanoid(24)}`;
}
