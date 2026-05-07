import { describe, expect, it } from 'vitest';
import { Scheduler } from '../../../src/proactive/scheduler.js';

describe('Scheduler', () => {
  it('returns a task as due once executeAt has passed', () => {
    const s = new Scheduler();
    s.schedule({
      id: 't1',
      userId: 'ml',
      triggerId: 'vip_followup',
      executeAt: 1_000,
      payload: {},
    });
    expect(s.due(999)).toEqual([]);
    expect(s.due(1_000).map((t) => t.id)).toEqual(['t1']);
    expect(s.due(2_000).map((t) => t.id)).toEqual(['t1']);
  });

  it('filters by userId', () => {
    const s = new Scheduler();
    s.schedule({ id: 't1', userId: 'ml', triggerId: 'x', executeAt: 1, payload: {} });
    s.schedule({ id: 't2', userId: 'mansi', triggerId: 'x', executeAt: 1, payload: {} });
    expect(s.due(10, 'ml').map((t) => t.id)).toEqual(['t1']);
    expect(s.due(10, 'mansi').map((t) => t.id)).toEqual(['t2']);
  });

  it('consume removes the task', () => {
    const s = new Scheduler();
    s.schedule({ id: 't1', userId: 'ml', triggerId: 'x', executeAt: 1, payload: {} });
    expect(s.has('t1')).toBe(true);
    expect(s.consume('t1')).toBe(true);
    expect(s.has('t1')).toBe(false);
    expect(s.consume('t1')).toBe(false);
  });

  it('rescheduling same id replaces the task', () => {
    const s = new Scheduler();
    s.schedule({ id: 't1', userId: 'ml', triggerId: 'x', executeAt: 100, payload: { v: 1 } });
    s.schedule({ id: 't1', userId: 'ml', triggerId: 'x', executeAt: 200, payload: { v: 2 } });
    expect(s.size()).toBe(1);
    const due = s.due(150);
    expect(due).toHaveLength(0);
    const dueLater = s.due(250);
    expect(dueLater[0]?.payload.v).toBe(2);
  });
});
