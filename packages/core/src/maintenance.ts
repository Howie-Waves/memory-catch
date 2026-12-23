import type { CoreContext } from './context';
import type { TopicsService } from './insights/topics.service';
import type { JobRunner } from './jobs/runner';
import type { BackupService } from './services/backup.service';
import { errorMessage } from './util/errors';

const FIRST_RUN_MS = 20_000;
const HOURLY_MS = 60 * 60 * 1000;
/** Topics are sorted again once things have been quiet for this long … */
const QUIET_MS = 60_000;
/** … but not more often than this. */
const TOPICS_EVERY_MS = 10 * 60_000;

/** Unattended upkeep of a running service: old jobs, the daily backup, and topics after the library has changed. */
export class Maintenance {
  private readonly timers = new Set<NodeJS.Timeout>();
  private topicsTimer: NodeJS.Timeout | undefined;
  private topicsAt = 0;
  private started = false;

  constructor(
    private readonly ctx: CoreContext,
    private readonly parts: { runner: JobRunner; backups: BackupService; topics: TopicsService },
  ) {}

  start(): void {
    if (this.started) return;
    this.started = true;
    this.after(FIRST_RUN_MS, () => void this.hourly());
    this.topicsChanged();
  }

  stop(): void {
    this.started = false;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    if (this.topicsTimer) clearTimeout(this.topicsTimer);
  }

  /** Call when pages were added, changed or indexed. */
  topicsChanged(): void {
    if (!this.started) return;
    if (this.topicsTimer) clearTimeout(this.topicsTimer);
    const wait = Math.max(QUIET_MS, this.topicsAt + TOPICS_EVERY_MS - Date.now());
    this.topicsTimer = setTimeout(() => void this.sortTopics(), this.topicsAt === 0 ? FIRST_RUN_MS : wait);
    this.topicsTimer.unref();
  }

  private async sortTopics(): Promise<void> {
    this.topicsAt = Date.now();
    try {
      await this.parts.topics.refresh();
    } catch (error) {
      this.ctx.logger.warn(`归纳主题时出错：${errorMessage(error)}`);
    }
  }

  private async hourly(): Promise<void> {
    try {
      this.parts.runner.prune();
      await this.parts.backups.daily();
    } catch (error) {
      this.ctx.logger.warn(`例行整理时出错：${errorMessage(error)}`);
    }
    this.after(HOURLY_MS, () => void this.hourly());
  }

  private after(ms: number, run: () => void): void {
    if (!this.started) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    timer.unref();
    this.timers.add(timer);
  }
}
