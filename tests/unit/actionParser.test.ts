import { describe, expect, it } from 'vitest';
import {
  detectHallucinatedActionClaims,
  parseActions,
} from '../../src/orchestrator/actionParser.js';

describe('parseActions', () => {
  it('extracts a single send_email action', () => {
    const input = `Sure, I'll draft that.
<action kind="send_email">
{"target":"alice@x.com","payload":{"subject":"Hi","body":"Hey"}}
</action>
Anything else?`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(1);
    expect(out.actions[0]?.kind).toBe('send_email');
    expect(out.actions[0]?.target).toBe('alice@x.com');
    expect(out.text).not.toContain('<action');
    expect(out.text).toContain("Sure, I'll draft that.");
    expect(out.text).toContain('Anything else?');
    expect(out.malformed).toBe(0);
  });

  it('extracts multiple actions and preserves text', () => {
    const input = `<action kind="send_whatsapp">{"target":"+91...","payload":{"body":"hi"}}</action>
Done drafting.
<action kind="modify_calendar">{"target":"event_123","payload":{"start":1234}}</action>`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(2);
    expect(out.actions.map((a) => a.kind)).toEqual(['send_whatsapp', 'modify_calendar']);
    expect(out.text).toBe('Done drafting.');
  });

  it('flags malformed JSON as malformed and skips', () => {
    const input = `<action kind="send_email">not json</action>`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(0);
    expect(out.malformed).toBe(1);
    expect(out.text).toBe('');
  });

  it('flags missing required fields as malformed', () => {
    const input = `<action kind="send_email">{}</action>`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(0);
    expect(out.malformed).toBe(1);
  });

  it('rejects unknown action kinds', () => {
    const input = `<action kind="rm_rf_slash">{"target":"/","payload":{}}</action>`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(0);
    expect(out.malformed).toBe(1);
  });

  it('does not falsely match incomplete tags', () => {
    const input = `Here's some text <action kind="send_email"> with no closing tag`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(0);
    expect(out.malformed).toBe(0);
    expect(out.text).toContain('Here');
  });

  it('handles three actions in one response', () => {
    const input = `
<action kind="send_email">{"target":"a@x.com","payload":{"subject":"a","body":"a"}}</action>
<action kind="send_email">{"target":"b@x.com","payload":{"subject":"b","body":"b"}}</action>
<action kind="send_email">{"target":"c@x.com","payload":{"subject":"c","body":"c"}}</action>
`;
    const out = parseActions(input);
    expect(out.actions).toHaveLength(3);
    expect(out.actions.map((a) => a.target)).toEqual(['a@x.com', 'b@x.com', 'c@x.com']);
  });
});

describe('detectHallucinatedActionClaims', () => {
  it('catches "I sent the email"', () => {
    expect(detectHallucinatedActionClaims('I sent the email to Alice')).not.toEqual([]);
  });
  it("catches \"I've scheduled the meeting\"", () => {
    expect(detectHallucinatedActionClaims("I've scheduled the meeting for 3pm")).not.toEqual([]);
  });
  it('catches "I just emailed her"', () => {
    expect(detectHallucinatedActionClaims('I just emailed her this morning')).not.toEqual([]);
  });
  it('passes future-tense "I\'ll send"', () => {
    expect(detectHallucinatedActionClaims("I'll send the email once you approve")).toEqual([]);
  });
  it('passes "I would send" (conditional)', () => {
    expect(detectHallucinatedActionClaims('I would send a follow-up if you approve')).toEqual([]);
  });
  it('passes "I drafted a reply" (drafted is allowed past-tense)', () => {
    expect(detectHallucinatedActionClaims('I drafted a reply for your approval')).toEqual([]);
  });
});
