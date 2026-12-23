import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportLinksRequestInput, ImportResult, ListModelsRequestInput, SettingsUpdateInput, TestLlmRequestInput } from '@memory-catch/contract';
import { parseBookmarksHtml, parseLinkList, type ParsedLink } from '@memory-catch/client';
import { useChatStore } from '../../chat/model/ChatProvider';
import { useApi } from '../../../shared/api/client';
import { qk } from '../../../shared/api/queryKeys';

export function useSettings() {
  const api = useApi();
  return useQuery({ queryKey: qk.settings, queryFn: () => api.getSettings() });
}

/** Model usage; refreshed every minute while the settings page is open (background work keeps adding to it). */
export function useUsage() {
  const api = useApi();
  return useQuery({ queryKey: qk.usage, queryFn: () => api.usage(), refetchInterval: 60_000 });
}

export function useUpdateSettings() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (update: SettingsUpdateInput) => api.updateSettings(update),
    onSuccess: (settings) => {
      client.setQueryData(qk.settings, settings);
      void client.invalidateQueries({ queryKey: qk.health });
      void client.invalidateQueries({ queryKey: qk.stats });
    },
  });
}

export function useTestLlm() {
  const api = useApi();
  return useMutation({ mutationFn: (request: TestLlmRequestInput) => api.testLlm(request) });
}

export function useListModels() {
  const api = useApi();
  return useMutation({ mutationFn: (request: ListModelsRequestInput) => api.listModels(request) });
}

/** Everything on screen belongs to data that is gone: load it again, and forget the conversations held in memory. */
function useStartOver() {
  const client = useQueryClient();
  const chats = useChatStore();
  return () => {
    chats.clear();
    return client.resetQueries();
  };
}

export function useMaintenance() {
  const api = useApi();
  const startOver = useStartOver();
  const reindex = useMutation({ mutationFn: () => api.reindex() });
  const reprocessAll = useMutation({ mutationFn: () => api.reprocessAll() });
  const wipe = useMutation({ mutationFn: () => api.wipe(), onSuccess: startOver });
  return { reindex, reprocessAll, wipe, exportUrl: api.exportUrl(), openApiUrl: api.openApiUrl() };
}

// ---- browser extensions that may use the service -------------------------------------------

export function useExtensions() {
  const api = useApi();
  const client = useQueryClient();
  const list = useQuery({ queryKey: qk.extensions, queryFn: () => api.listExtensions() });
  const answer = useMutation({
    mutationFn: ({ id, allow }: { id: string; allow: boolean }) => api.answerExtension(id, allow),
    onSuccess: (status) => client.setQueryData(qk.extensions, status),
  });
  const forget = useMutation({
    mutationFn: (id: string) => api.forgetExtension(id),
    onSuccess: (status) => client.setQueryData(qk.extensions, status),
  });
  return { extensions: list.data?.extensions ?? [], answer, forget };
}

// ---- backups --------------------------------------------------------------------------------

export function useBackups() {
  const api = useApi();
  const client = useQueryClient();
  const list = useQuery({ queryKey: qk.backups, queryFn: () => api.listBackups() });
  const create = useMutation({ mutationFn: () => api.createBackup(), onSuccess: () => void client.invalidateQueries({ queryKey: qk.backups }) });
  const startOver = useStartOver();
  const restore = useMutation({ mutationFn: (name: string) => api.restoreBackup(name), onSuccess: startOver });
  return { list, create, restore };
}

// ---- bringing pages in ------------------------------------------------------------------------

/** What a chosen file or a pasted text turned out to be. */
export type ImportSource = { type: 'export'; file: Blob; pages: number } | { type: 'links'; links: ParsedLink[] };

/** Recognises an export of Memory-Catch, a browser's bookmark file, or any text with links in it. */
export function readImport(text: string): ImportSource | null {
  if (/^\s*\{/.test(text)) {
    try {
      const data = JSON.parse(text) as { format?: unknown; items?: unknown };
      if (data.format === 'memory-catch-export' && Array.isArray(data.items)) return { type: 'export', file: new Blob([text]), pages: data.items.length };
    } catch {
      // not JSON after all: look for links
    }
  }
  const links = /<!doctype netscape-bookmark-file|<dl[\s>]/i.test(text) ? parseBookmarksHtml(text) : parseLinkList(text);
  return links.length ? { type: 'links', links } : null;
}

const LINKS_PER_REQUEST = 2_000;

export function useImport() {
  const api = useApi();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ source, ...options }: { source: ImportSource } & Pick<ImportLinksRequestInput, 'fetchContent' | 'name'>): Promise<ImportResult> => {
      if (source.type === 'export') return api.importFile(source.file);
      const total: ImportResult = { added: 0, existing: 0, skipped: 0, conversations: 0 };
      for (let i = 0; i < source.links.length; i += LINKS_PER_REQUEST) {
        const part = await api.importLinks({ ...options, links: source.links.slice(i, i + LINKS_PER_REQUEST) });
        for (const key of Object.keys(total) as (keyof ImportResult)[]) total[key] += part[key];
      }
      return total;
    },
    onSettled: () => void client.invalidateQueries(),
  });
}
