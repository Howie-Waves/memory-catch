import type { ExportDocument, ExportedSession, SessionNameSource, SessionSource } from '@memory-catch/contract';
import type { ChatService } from '../agent/chat.service';
import type { CoreContext } from '../context';
import type { EmbeddingService } from '../embed/service';
import { toIso } from '../util/clock';
import type { BackupService } from './backup.service';
import type { ItemsService } from './items.service';

/** Export and wipe: the user owns their data. */
export class DataService {
  constructor(
    private readonly ctx: CoreContext,
    private readonly items: ItemsService,
    private readonly chat: ChatService,
    private readonly embeddings: EmbeddingService,
    private readonly backups: Pick<BackupService, 'clear'>,
  ) {}

  export(): ExportDocument {
    const { repos, clock } = this.ctx;
    const ids = repos.items.ids({ status: 'all' });
    const sessions: ExportedSession[] = repos.sessions.all().map((s) => ({
      id: s.id,
      name: s.name,
      nameSource: s.name_source as SessionNameSource,
      source: s.source as SessionSource,
      createdAt: toIso(s.created_at),
      itemIds: repos.sessions.itemIds(s.id, 100_000),
    }));
    return {
      format: 'memory-catch-export',
      version: 1,
      exportedAt: toIso(clock.now()),
      items: ids.map((id) => this.items.get(id)),
      sessions,
      conversations: repos.conversations.all().map((c) => this.chat.get(c.id)),
    };
  }

  /** Deletes everything the user has read, saved and asked, backups included. Settings (model configuration) are kept. */
  wipe(): void {
    const { repos } = this.ctx;
    repos.db.transaction(() => {
      repos.db.exec('DELETE FROM jobs; DELETE FROM items; DELETE FROM sessions; DELETE FROM conversations; DELETE FROM history; DELETE FROM topics;');
    })();
    // give the space back, so the deleted text does not linger in the file
    repos.db.exec('VACUUM');
    this.backups.clear();
    this.embeddings.dropIndex();
    this.ctx.bus.emit({ type: 'jobs.status', jobs: repos.jobs.status() });
    this.ctx.bus.emit({ type: 'topics.updated' });
    this.ctx.bus.emit({ type: 'settings.changed' });
  }
}
