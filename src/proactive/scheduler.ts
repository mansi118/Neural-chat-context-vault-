import type { ScheduledTask } from './types.js';

/**
 * In-memory deferred-task queue. Used by event triggers to "arm" a follow-up
 * that fires after a delay (e.g., VIP message → check 30 min later).
 *
 * NOTE: in-memory only — restart loses pending tasks. A future Phase 2.5
 * iteration persists this in PALACE so restarts don't drop reminders.
 */
export class Scheduler {
  private readonly tasks = new Map<string, ScheduledTask>();

  schedule(task: ScheduledTask): void {
    this.tasks.set(task.id, task);
  }

  /** Tasks that are ready to fire at `now`. Does not consume them. */
  due(now: number, userId?: string): ScheduledTask[] {
    const out: ScheduledTask[] = [];
    for (const t of this.tasks.values()) {
      if (t.executeAt > now) continue;
      if (userId && t.userId !== userId) continue;
      out.push(t);
    }
    return out;
  }

  consume(id: string): boolean {
    return this.tasks.delete(id);
  }

  has(id: string): boolean {
    return this.tasks.has(id);
  }

  size(): number {
    return this.tasks.size;
  }
}
