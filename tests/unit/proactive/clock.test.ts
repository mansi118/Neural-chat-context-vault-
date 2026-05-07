import { describe, expect, it } from 'vitest';
import { FakeClock, parseHHMM, toLocal } from '../../../src/proactive/clock.js';

describe('parseHHMM', () => {
  it('parses HH:MM into minutes', () => {
    expect(parseHHMM('07:00')).toBe(7 * 60);
    expect(parseHHMM('00:00')).toBe(0);
    expect(parseHHMM('23:59')).toBe(23 * 60 + 59);
  });

  it('returns NaN for invalid', () => {
    expect(parseHHMM('25:00')).toBeNaN();
    expect(parseHHMM('07:60')).toBeNaN();
    expect(parseHHMM('garbage')).toBeNaN();
  });
});

describe('toLocal', () => {
  it('returns UTC fields when offset is 0', () => {
    const utc = Date.UTC(2026, 4, 7, 9, 30); // 2026-05-07 09:30 UTC
    const l = toLocal(utc, 0);
    expect(l.hours).toBe(9);
    expect(l.minutes).toBe(30);
    expect(l.dateString).toBe('2026-05-07');
    expect(l.hhmm).toBe('09:30');
  });

  it('shifts by offset', () => {
    const utc = Date.UTC(2026, 4, 7, 9, 30);
    const l = toLocal(utc, 330); // IST
    expect(l.hours).toBe(15);
    expect(l.minutes).toBe(0);
    expect(l.hhmm).toBe('15:00');
    expect(l.dateString).toBe('2026-05-07');
  });

  it('rolls date when offset crosses midnight', () => {
    const utc = Date.UTC(2026, 4, 7, 23, 0); // 23:00 UTC
    const l = toLocal(utc, 120); // +2h → 01:00 next day
    expect(l.hours).toBe(1);
    expect(l.dateString).toBe('2026-05-08');
  });
});

describe('FakeClock', () => {
  it('returns current and advances', () => {
    const c = new FakeClock(1_000);
    expect(c.now()).toBe(1_000);
    c.advance(500);
    expect(c.now()).toBe(1_500);
    c.set(0);
    expect(c.now()).toBe(0);
  });
});
