import { t } from '../shared/i18n';
import type { ServerState } from './service';

const SAFE = '#1f7a45';
const ATTENTION = '#a84c08';
const QUIET = '#5a5a53';

export interface BadgeDeps {
  chrome: typeof chrome;
  /** Captures waiting for the service. */
  pending: () => Promise<number>;
  serverState: () => ServerState | null;
  paused: () => Promise<boolean>;
}

/**
 * The few characters on the toolbar icon. For a tab: ✓ = this page is remembered, close it whenever you like.
 * For all others: what is waiting, that the extension still has to be allowed, or that recording is paused.
 */
export class Badge {
  constructor(private readonly deps: BadgeDeps) {}

  async refresh(): Promise<void> {
    const pending = await this.deps.pending();
    const waiting = this.deps.serverState() === 'waiting';
    const paused = !waiting && !pending && (await this.deps.paused());
    const title = waiting ? t.waiting : pending ? t.pendingSync(pending) : paused ? t.paused : null;
    await this.show(waiting ? '!' : pending ? String(pending) : paused ? t.badgePaused : '', paused ? QUIET : ATTENTION);
    await this.deps.chrome.action.setTitle({ title: title ? `Memory-Catch · ${title}` : 'Memory-Catch' });
  }

  /** The browser takes the mark away by itself when another page opens in the tab. */
  async safe(tabId: number): Promise<void> {
    try {
      await this.show('✓', SAFE, tabId);
      await this.deps.chrome.action.setTitle({ title: `Memory-Catch · ${t.state.remembered}`, tabId });
    } catch {
      // the tab is gone
    }
  }

  /** A short answer to something done with a shortcut. */
  async flash(text: string, tone: 'good' | 'attention'): Promise<void> {
    await this.show(text, tone === 'good' ? SAFE : ATTENTION);
    setTimeout(() => void this.refresh(), 2_500);
  }

  private async show(text: string, color: string, tabId?: number): Promise<void> {
    const { action } = this.deps.chrome;
    const tab = tabId === undefined ? {} : { tabId };
    await action.setBadgeBackgroundColor({ color, ...tab });
    await action.setBadgeTextColor({ color: '#ffffff', ...tab });
    await action.setBadgeText({ text, ...tab });
  }
}
