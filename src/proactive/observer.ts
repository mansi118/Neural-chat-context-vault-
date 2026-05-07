import type { InboundEvent } from '../shared/types.js';

interface Entry {
  event: InboundEvent;
  receivedAt: number;
}

/**
 * Bounded ring of recently-observed inbound events.
 * Triggers query this to decide whether to fire (e.g., "did the user respond
 * to the VIP message yet?").
 */
export class Observer {
  private buffer: Entry[] = [];

  constructor(
    private readonly maxAgeMs: number = 6 * 60 * 60 * 1000,
    private readonly maxEntries: number = 2_000,
  ) {}

  record(event: InboundEvent, receivedAt: number = Date.now()): void {
    this.buffer.push({ event, receivedAt });
    this.gc(receivedAt);
  }

  /** All events for a user since `since` (inclusive). */
  forUser(userId: string, since: number): InboundEvent[] {
    return this.buffer
      .filter((e) => e.event.userId === userId && e.receivedAt >= since)
      .map((e) => e.event);
  }

  size(): number {
    return this.buffer.length;
  }

  private gc(now: number): void {
    const cutoff = now - this.maxAgeMs;
    while (this.buffer.length && this.buffer[0]!.receivedAt < cutoff) {
      this.buffer.shift();
    }
    if (this.buffer.length > this.maxEntries) {
      this.buffer.splice(0, this.buffer.length - this.maxEntries);
    }
  }
}
