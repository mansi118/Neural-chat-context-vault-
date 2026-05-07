export interface Clock {
  now(): number;
}

export const systemClock: Clock = {
  now: () => Date.now(),
};

export class FakeClock implements Clock {
  constructor(private current: number) {}

  now(): number {
    return this.current;
  }

  set(ms: number): void {
    this.current = ms;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

/**
 * Convert a UTC ms timestamp to local-time fields under a tz offset (mins from UTC).
 * Default offset is 0 (UTC).
 */
export function toLocal(utcMs: number, offsetMin: number = 0): {
  year: number;
  month: number;        // 1-12
  day: number;          // 1-31
  hours: number;        // 0-23
  minutes: number;      // 0-59
  dateString: string;   // YYYY-MM-DD
  hhmm: string;         // HH:MM
} {
  const local = new Date(utcMs + offsetMin * 60 * 1000);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth() + 1;
  const d = local.getUTCDate();
  const hh = local.getUTCHours();
  const mm = local.getUTCMinutes();
  return {
    year: y,
    month: m,
    day: d,
    hours: hh,
    minutes: mm,
    dateString: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    hhmm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

/**
 * Parse "HH:MM" to total minutes since 00:00. Returns NaN on invalid input.
 */
export function parseHHMM(s: string): number {
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return Number.NaN;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return Number.NaN;
  return hh * 60 + mm;
}
