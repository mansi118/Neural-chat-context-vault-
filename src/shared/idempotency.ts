type Entry = { expiresAt: number };

export class IdempotencyStore {
  private readonly entries = new Map<string, Entry>();
  private readonly ttlMs: number;

  constructor(ttlMs: number = 7 * 24 * 60 * 60 * 1000) {
    this.ttlMs = ttlMs;
  }

  recordIfNew(key: string, now: number = Date.now()): boolean {
    const existing = this.entries.get(key);
    if (existing && existing.expiresAt > now) return false;
    this.entries.set(key, { expiresAt: now + this.ttlMs });
    if (this.entries.size > 1000) this.gc(now);
    return true;
  }

  size(): number {
    return this.entries.size;
  }

  private gc(now: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}
