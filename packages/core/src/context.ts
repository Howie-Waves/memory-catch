import type { EventBus } from './events/bus';
import type { JobScheduler } from './jobs/types';
import type { Repos } from './repo';
import type { Clock } from './util/clock';
import type { Logger } from './util/logger';

export interface CoreConfig {
  dataDir: string;
  version: string;
  /** Origins of the Memory-Catch app itself; never captured. */
  selfOrigins: string[];
  /** Stored text cap per item. */
  maxTextChars: number;
  /** Text returned by GET /items/:id. */
  maxDetailTextChars: number;
}

/** Shared dependencies handed to every service. */
export interface CoreContext {
  repos: Repos;
  bus: EventBus;
  clock: Clock;
  logger: Logger;
  scheduler: JobScheduler;
  config: CoreConfig;
}

export const DEFAULT_CORE_CONFIG: Omit<CoreConfig, 'dataDir'> = {
  version: '0.1.0',
  selfOrigins: [],
  maxTextChars: 500_000,
  maxDetailTextChars: 300_000,
};
