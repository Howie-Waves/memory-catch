import type { Db } from '../db/database';
import { CapturesRepo } from './captures.repo';
import { ChunksRepo } from './chunks.repo';
import { ConversationsRepo } from './conversations.repo';
import { ItemsRepo } from './items.repo';
import { JobsRepo } from './jobs.repo';
import { SessionsRepo } from './sessions.repo';
import { SettingsRepo } from './settings.repo';
import { UsageRepo } from './usage.repo';
import { HistoryRepo } from './history.repo';
import { TopicsRepo } from './topics.repo';

export interface Repos {
  db: Db;
  items: ItemsRepo;
  sessions: SessionsRepo;
  captures: CapturesRepo;
  chunks: ChunksRepo;
  jobs: JobsRepo;
  conversations: ConversationsRepo;
  settings: SettingsRepo;
  usage: UsageRepo;
  history: HistoryRepo;
  topics: TopicsRepo;
}

export function createRepos(db: Db): Repos {
  return {
    db,
    items: new ItemsRepo(db),
    sessions: new SessionsRepo(db),
    captures: new CapturesRepo(db),
    chunks: new ChunksRepo(db),
    jobs: new JobsRepo(db),
    conversations: new ConversationsRepo(db),
    settings: new SettingsRepo(db),
    usage: new UsageRepo(db),
    history: new HistoryRepo(db),
    topics: new TopicsRepo(db),
  };
}

export { ItemsRepo, SessionsRepo, CapturesRepo, ChunksRepo, JobsRepo, ConversationsRepo, SettingsRepo, UsageRepo, HistoryRepo, TopicsRepo };
