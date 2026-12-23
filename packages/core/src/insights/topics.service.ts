import type { Topic, TopicDetail, TopicsResponse } from '@memory-catch/contract';
import { PatchTopicRequest } from '@memory-catch/contract';
import type { CoreContext } from '../context';
import type { EmbeddingService } from '../embed/service';
import { topicNameSystemPrompt } from '../enrich/prompt';
import type { LlmProvider } from '../llm/provider';
import { parseJson } from '../repo/rows';
import type { TopicMember, TopicRow } from '../repo/topics.repo';
import type { SettingsService } from '../services/settings.service';
import { toIso } from '../util/clock';
import { errorMessage, notFound } from '../util/errors';
import { breathe, louvain, nearestNeighbourEdges } from './cluster';
import { countLabels, groupLabels, groupName, labelsOf, type PageLabels } from './labels';

/** Fewer pages than this are not worth sorting into topics. */
const MIN_LIBRARY = 8;
const MIN_TOPIC = 3;
const NEIGHBOURS = 8;
/** Above 1: smaller, more specific topics. */
const RESOLUTION = 1.3;
/** Comparing every pair takes time: only the most recent pages form topics, older ones join the closest. */
const MAX_COMPARED = 4000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const WEEKS = 12;
/** Model calls per run for giving new topics a better name (a short list of titles each). */
const MAX_NAMED_PER_RUN = 6;

/** Titles split into words before other work gets a turn. */
const LABELLED_AT_ONCE = 200;

interface Group {
  ids: number[];
  scores: Map<number, number>;
}

/** What naming needs to know about a page. */
interface NamedPage {
  title: string;
  labels: PageLabels;
}

/** Sorts the library into topics by itself. Runs in the background; ids and names stay put as the library grows. */
export class TopicsService {
  private running: { grouped: Promise<void>; named: Promise<void> } | null = null;
  private updatedAt: number | null = null;

  constructor(
    private readonly ctx: CoreContext,
    private readonly embeddings: EmbeddingService,
    private readonly llm: Pick<LlmProvider, 'background' | 'health'>,
    private readonly settings: Pick<SettingsService, 'captureSettings' | 'outputLanguage'>,
  ) {}

  list(): TopicsResponse {
    const { repos } = this.ctx;
    const members = this.membersByTopic();
    const topics = repos.topics
      .all()
      .flatMap((row) => {
        const pages = members.get(row.id) ?? [];
        return pages.length ? [{ row, pages }] : [];
      })
      .sort((a, b) => latest(b.pages) - latest(a.pages) || b.pages.length - a.pages.length);
    const previews = new Map(repos.items.summaries(topics.flatMap(({ pages }) => pages.slice(0, 4).map((p) => p.item_id))).map((item) => [item.id, item]));
    const sorted = topics.reduce((sum, { pages }) => sum + pages.length, 0);
    return {
      topics: topics.map(({ row, pages }): Topic => ({ ...this.summary(row, pages), preview: pages.slice(0, 4).flatMap((p) => previews.get(p.item_id) ?? []) })),
      unsorted: Math.max(0, repos.items.countByStatus().active - sorted),
      available: this.embeddings.current !== null && (topics.length > 0 || repos.items.countByStatus().active >= MIN_LIBRARY),
      updatedAt: this.updatedAt === null ? null : toIso(this.updatedAt),
    };
  }

  get(id: number): TopicDetail {
    const row = this.ctx.repos.topics.get(id);
    const pages = this.membersByTopic().get(id);
    if (!row || !pages) throw notFound('主题');
    const newestFirst = [...pages].sort((a, b) => b.last_captured_at - a.last_captured_at);
    return { ...this.summary(row, pages), items: this.ctx.repos.items.summaries(newestFirst.map((p) => p.item_id)) };
  }

  rename(id: number, input: unknown): TopicDetail {
    const { name } = PatchTopicRequest.parse(input);
    const row = this.ctx.repos.topics.get(id);
    if (!row) throw notFound('主题');
    this.ctx.repos.topics.update(id, { ...row, name, name_source: 'user', updated_at: this.ctx.clock.now() });
    this.ctx.bus.emit({ type: 'topics.updated' });
    return this.get(id);
  }

  /** Sorts everything again, including new names from the model. */
  refresh(): Promise<void> {
    return this.start().named;
  }

  /** Sorts everything again without waiting for the model: better names arrive later. */
  regroup(): Promise<void> {
    return this.start().grouped;
  }

  /** Calls while it runs share the same run. */
  private start(): { grouped: Promise<void>; named: Promise<void> } {
    if (this.running) return this.running;
    const grouped = this.sort();
    const named = grouped
      .then(async () => {
        if (await this.nameWithModel()) this.ctx.bus.emit({ type: 'topics.updated' });
      })
      .finally(() => (this.running = null));
    named.catch(() => undefined); // whoever waits for either of them gets the error
    this.running = { grouped, named };
    return this.running;
  }

  private async sort(): Promise<void> {
    const { repos, clock, bus } = this.ctx;
    const groups = await this.group();
    if (!groups) return;
    const pages = await this.labelled();
    const before = JSON.stringify([repos.topics.all(), repos.topics.members()]);
    repos.db.transaction(() => this.store(groups, pages))();
    this.updatedAt = clock.now();
    if (JSON.stringify([repos.topics.all(), repos.topics.members()]) !== before) bus.emit({ type: 'topics.updated' });
  }

  /** Groups of pages that are about the same subject; null when semantic search is off. */
  private async group(): Promise<Group[] | null> {
    const vectors = this.embeddings.itemVectors();
    const minScore = this.embeddings.relatedFrom;
    if (!vectors || minScore === null) return null;
    const { dims } = vectors;
    const recency = new Map(this.ctx.repos.items.recency().map((row, i) => [row, i]));
    // newest first; archived pages take no part
    const rows = vectors.ids.map((id, row) => ({ id, row, rank: recency.get(id) })).filter((r): r is { id: number; row: number; rank: number } => r.rank !== undefined);
    rows.sort((a, b) => a.rank - b.rank);
    if (rows.length < MIN_LIBRARY) return [];
    const compared = rows.slice(0, MAX_COMPARED);
    const data = new Float32Array(compared.length * dims);
    compared.forEach(({ row }, i) => data.set(vectors.data.subarray(row * dims, (row + 1) * dims), i * dims));
    const membership = await louvain(compared.length, await nearestNeighbourEdges(data, dims, { neighbours: NEIGHBOURS, minScore }), RESOLUTION);

    const byGroup = groupBy(membership.keys(), (i) => membership[i]!);
    const groups: (Group & { centre: Float32Array })[] = [];
    for (const members of byGroup.values()) {
      if (members.length < MIN_TOPIC) continue;
      const centre = centreOf(data, dims, members);
      const scores = new Map<number, number>();
      for (const i of members) scores.set(compared[i]!.id, similarity(data, i * dims, centre));
      // pages that hang on by a single link do not belong
      const ids = [...scores].filter(([, score]) => score >= minScore + 0.12).map(([id]) => id);
      if (ids.length >= MIN_TOPIC) groups.push({ ids, scores, centre });
    }
    // older pages, and pages that ended up in too small a group, join the closest topic if they fit it
    const placed = new Set(groups.flatMap((group) => group.ids));
    for (const { id, row } of rows) {
      if (placed.has(id)) continue;
      let best: { group: (typeof groups)[number]; score: number } | null = null;
      for (const group of groups) {
        const score = similarity(vectors.data, row * dims, group.centre);
        if (score >= minScore + 0.12 && (!best || score > best.score)) best = { group, score };
      }
      best?.group.ids.push(id);
      best?.group.scores.set(id, best.score);
    }
    return groups.map(({ ids, scores }) => ({ ids, scores }));
  }

  /** Writes the groups, matching them with the topics that already exist so that ids and names stay. */
  private store(found: Group[], pages: Map<number, NamedPage>): void {
    const { repos, clock } = this.ctx;
    const now = clock.now();
    // sorting took a while: pages may have been deleted or archived since
    const active = new Set(repos.items.recency());
    const groups = found.map((group) => ({ ...group, ids: group.ids.filter((id) => active.has(id)) })).filter((group) => group.ids.length);
    const existing = repos.topics.all();
    const oldMembers = new Map<number, Set<number>>(existing.map((topic) => [topic.id, new Set()]));
    for (const member of repos.topics.members()) oldMembers.get(member.topic_id)?.add(member.item_id);

    const pairs = existing.flatMap((topic) =>
      groups.map((group, g) => {
        const old = oldMembers.get(topic.id)!;
        const shared = group.ids.filter((id) => old.has(id)).length;
        return { topic, g, shared, share: shared / Math.max(1, Math.min(old.size, group.ids.length)) };
      }),
    );
    // the user's own names have first pick, then the strongest overlap
    pairs.sort((a, b) => Number(b.topic.name_source === 'user') - Number(a.topic.name_source === 'user') || b.shared - a.shared || b.share - a.share);
    const topicOf = new Map<number, TopicRow>();
    const taken = new Set<number>();
    for (const { topic, g, shared, share } of pairs) {
      if (shared < 2 || share < 0.4 || topicOf.has(g) || taken.has(topic.id)) continue;
      topicOf.set(g, topic);
      taken.add(topic.id);
    }

    const library = countLabels([...pages.values()].map((page) => page.labels));
    const members: TopicMember[] = [];
    const names = new Set(existing.filter((topic) => taken.has(topic.id) && topic.name_source === 'user').map((topic) => topic.name));
    groups.forEach((group, g) => {
      const labels = groupLabels(group.ids.flatMap((id) => pages.get(id)?.labels ?? []), library);
      const keywords = labels.slice(0, 6).map((label) => label.text);
      const known = topicOf.get(g);
      let topicId: number;
      if (known) {
        const rename = known.name_source !== 'user' && changed(known.named_for, group.ids);
        const name = rename ? unique(groupName(labels, known.name), labels.map((l) => l.text), names) : known.name;
        repos.topics.update(known.id, {
          name,
          name_source: rename ? 'auto' : known.name_source,
          keywords,
          named_for: rename ? group.ids : known.named_for,
          updated_at: now,
        });
        names.add(name);
        topicId = known.id;
      } else {
        const name = unique(groupName(labels, pages.get(group.ids[0]!)?.title.slice(0, 24) ?? '未命名主题'), labels.map((l) => l.text), names);
        names.add(name);
        topicId = repos.topics.insert({ name, name_source: 'auto', keywords, named_for: group.ids, created_at: now, updated_at: now });
      }
      for (const id of group.ids) members.push({ item_id: id, topic_id: topicId, score: Number((group.scores.get(id) ?? 0).toFixed(4)) });
    });

    // a topic the user named stays, with the pages that are in no other topic
    const placed = new Set(members.map((member) => member.item_id));
    for (const topic of existing) {
      if (taken.has(topic.id)) continue;
      const left = topic.name_source === 'user' ? [...oldMembers.get(topic.id)!].filter((id) => !placed.has(id)) : [];
      if (left.length) for (const id of left) members.push({ item_id: id, topic_id: topic.id, score: 0 });
      else repos.topics.delete(topic.id);
    }
    repos.topics.replaceMembers(members);
  }

  /**
   * Asks the model for better names for new topics. Only titles of pages the model may see are sent: pages
   * remembered while reading stay on this computer unless the user allowed otherwise.
   */
  private async nameWithModel(): Promise<boolean> {
    const { repos, clock, logger } = this.ctx;
    const client = this.llm.background();
    if (!client || (this.llm.health?.waitMs(client.providerKey) ?? 0) > 0) return false;
    const autoToo = this.settings.captureSettings().understandAuto;
    const members = this.membersByTopic();
    let renamed = false;
    const waiting = repos.topics.all().filter((topic) => topic.name_source === 'auto');
    for (const topic of waiting.slice(0, MAX_NAMED_PER_RUN)) {
      const pages = repos.items.summaries((members.get(topic.id) ?? []).slice(0, 30).map((p) => p.item_id));
      const titles = pages.filter((page) => page.origin === 'manual' || autoToo).slice(0, 12).map((page) => page.title.slice(0, 100));
      if (titles.length < MIN_TOPIC) continue;
      try {
        const { text } = await client.complete({
          system: topicNameSystemPrompt(this.settings.outputLanguage()),
          messages: [{ role: 'user', content: `初步名字：${topic.name}\n标题：\n${titles.map((title) => `- ${title}`).join('\n')}` }],
          maxTokens: 60,
        });
        const current = repos.topics.get(topic.id);
        if (!current || current.name_source !== 'auto') continue; // renamed by the user meanwhile
        const name = cleanName(text) || current.name;
        repos.topics.update(topic.id, { ...current, name, name_source: 'model', updated_at: clock.now() });
        renamed ||= name !== current.name;
      } catch (error) {
        logger.debug(`没能让模型给主题起名：${errorMessage(error)}`);
        break;
      }
    }
    return renamed;
  }

  private async labelled(): Promise<Map<number, NamedPage>> {
    const { items } = this.ctx.repos;
    const rows = items.labelSources();
    const tags = items.allTags();
    const pages = new Map<number, NamedPage>();
    for (const { id, title, keywords } of rows) {
      pages.set(id, { title, labels: labelsOf({ title, tags: tags.get(id) ?? [], keywords: parseJson<string[]>(keywords, []) }) });
      if (pages.size % LABELLED_AT_ONCE === 0) await breathe();
    }
    return pages;
  }

  private membersByTopic() {
    return groupBy(this.ctx.repos.topics.activeMembers(), (member) => member.topic_id);
  }

  private summary(row: TopicRow, pages: { first_captured_at: number; last_captured_at: number }[]): Omit<Topic, 'preview'> {
    const weekly = Array.from({ length: WEEKS }, () => 0);
    const now = this.ctx.clock.now();
    for (const page of pages) {
      const week = WEEKS - 1 - Math.floor((now - page.last_captured_at) / WEEK_MS);
      if (week >= 0 && week < WEEKS) weekly[week]!++;
    }
    return {
      id: row.id,
      name: row.name,
      nameSource: row.name_source === 'user' ? 'user' : 'auto',
      keywords: row.keywords,
      itemCount: pages.length,
      firstAt: toIso(Math.min(...pages.map((p) => p.first_captured_at))),
      lastAt: toIso(latest(pages)),
      weekly,
    };
  }
}

function groupBy<T, K>(list: Iterable<T>, keyOf: (entry: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const entry of list) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

const latest = (pages: { last_captured_at: number }[]) => Math.max(...pages.map((p) => p.last_captured_at));

function centreOf(data: Float32Array, dims: number, rows: number[]): Float32Array {
  const centre = new Float32Array(dims);
  for (const row of rows) for (let d = 0; d < dims; d++) centre[d]! += data[row * dims + d]!;
  let length = 0;
  for (const value of centre) length += value * value;
  length = Math.sqrt(length) || 1;
  return centre.map((value) => value / length);
}

function similarity(data: Float32Array, offset: number, centre: Float32Array): number {
  let sum = 0;
  for (let d = 0; d < centre.length; d++) sum += data[offset + d]! * centre[d]!;
  return sum;
}

/** Less than half of the pages a topic was named for are still in it, or it has more than doubled. */
function changed(namedFor: number[], now: number[]): boolean {
  const current = new Set(now);
  const kept = namedFor.filter((id) => current.has(id)).length;
  return kept < namedFor.length / 2 || now.length > namedFor.length * 2;
}

/** Two topics with the same name cannot be told apart: add the next label. */
function unique(name: string, labels: string[], taken: Set<string>): string {
  if (!taken.has(name)) return name;
  for (const label of labels) {
    if (name.includes(label)) continue;
    const longer = `${name} · ${label}`;
    if (!taken.has(longer)) return longer;
  }
  for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`)) return `${name} ${n}`;
}

function cleanName(text: string): string {
  return (text.trim().split('\n')[0] ?? '')
    .replace(/^(主题|名字|名称|name)\s*[:：]\s*/i, '')
    .replace(/^["'“”「『《]+|["'“”」』》。.!！]+$/g, '')
    .trim()
    .slice(0, 30);
}
