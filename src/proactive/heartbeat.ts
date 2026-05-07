import type { Logger } from '../shared/logging.js';
import type { ProactiveEngine } from './engine.js';

/**
 * Wall-clock heartbeat that triggers engine.tick() at a fixed interval.
 * Replaced by Convex cron once Phase 0 deploys (see docs/phase-0-prereqs/).
 */
export class Heartbeat {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly engine: ProactiveEngine,
    private readonly intervalMs: number,
    private readonly logger: Logger,
  ) {}

  start(): void {
    if (this.timer) return;
    this.logger.info({ intervalMs: this.intervalMs }, 'heartbeat starting');
    this.timer = setInterval(() => {
      void this.engine.tick().catch((err: unknown) => {
        this.logger.error({ err }, 'heartbeat tick failed');
      });
    }, this.intervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  isRunning(): boolean {
    return this.timer !== null;
  }
}
