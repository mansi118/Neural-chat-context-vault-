import type { EventTrigger, TimeTrigger } from '../types.js';
import { morningBriefTrigger } from './morningBrief.js';
import {
  vipFollowUpEventTrigger,
  vipFollowUpTimeTrigger,
} from './vipFollowUp.js';

export const DEFAULT_TIME_TRIGGERS: TimeTrigger[] = [
  morningBriefTrigger,
  vipFollowUpTimeTrigger,
];

export const DEFAULT_EVENT_TRIGGERS: EventTrigger[] = [vipFollowUpEventTrigger];

export {
  morningBriefTrigger,
  vipFollowUpEventTrigger,
  vipFollowUpTimeTrigger,
};
