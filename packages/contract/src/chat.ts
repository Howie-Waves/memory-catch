import { z } from 'zod';
import { ItemSummary } from './items';

/** A tab that is currently open in the browser (provided by the extension bridge). */
export const OpenTab = z.object({
  tabId: z.number().int(),
  windowId: z.number().int(),
  title: z.string().max(1000),
  url: z.string().max(8192),
  favIconUrl: z.string().max(200_000).optional(),
  active: z.boolean(),
  pinned: z.boolean(),
  audible: z.boolean().optional(),
  discarded: z.boolean().optional(),
  groupTitle: z.string().max(200).nullable().optional(),
  /** epoch ms */
  lastAccessed: z.number().optional(),
});
export type OpenTab = z.infer<typeof OpenTab>;

export const ChatSurface = z.enum(['app', 'sidepanel']);
export type ChatSurface = z.infer<typeof ChatSurface>;

/** What a conversation is about when it was started from a page or a topic ("ask about this page"). */
export const ChatFocus = z.object({ type: z.enum(['item', 'topic']), id: z.number().int() });
export type ChatFocus = z.infer<typeof ChatFocus>;

export const ChatContext = z.object({
  surface: ChatSurface.default('app'),
  timezone: z.string().max(64).optional(),
  openTabs: z.array(OpenTab).max(500).optional(),
  /** Whether the browser extension answered: without it nothing is remembered and tabs cannot be read. */
  extension: z.enum(['connected', 'missing']).optional(),
  focus: ChatFocus.optional(),
});
export type ChatContext = z.infer<typeof ChatContext>;

export const ChatRequest = z.object({
  conversationId: z.string().max(100).optional(),
  message: z.string().trim().min(1).max(4000),
  /** Answers the last question again: it and its answer are replaced by this turn. */
  retry: z.boolean().optional(),
  context: ChatContext.optional(),
});
export type ChatRequest = z.infer<typeof ChatRequest>;
export type ChatRequestInput = z.input<typeof ChatRequest>;

export const ActionState = z.enum(['proposed', 'done', 'dismissed']);
export type ActionState = z.infer<typeof ActionState>;

export const OpenItemsAction = z.object({
  id: z.string(),
  type: z.literal('open_items'),
  /** Saved items to reopen (may be empty when only history pages are proposed). */
  itemIds: z.array(z.number().int()),
  /** Pages found in the browser history that are not in the library. */
  pages: z.array(z.object({ url: z.string(), title: z.string() })).max(20).optional(),
  groupTitle: z.string().optional(),
  reason: z.string().optional(),
  state: ActionState,
  result: z.string().optional(),
});
export type OpenItemsAction = z.infer<typeof OpenItemsAction>;

export const CatchTabsAction = z.object({
  id: z.string(),
  type: z.literal('catch_tabs'),
  tabs: z.array(z.object({ tabId: z.number().int(), title: z.string(), url: z.string() })).min(1),
  sessionName: z.string().optional(),
  closeAfter: z.boolean(),
  state: ActionState,
  result: z.string().optional(),
});
export type CatchTabsAction = z.infer<typeof CatchTabsAction>;

export const AgentAction = z.discriminatedUnion('type', [OpenItemsAction, CatchTabsAction]);
export type AgentAction = z.infer<typeof AgentAction>;

export const ToolTraceEntry = z.object({
  id: z.string(),
  /** Tool name, or "note" for the assistant's own narration between lookups. */
  name: z.string(),
  /** Human readable, e.g. "搜索：稀疏注意力". */
  label: z.string(),
  /** null while running */
  ok: z.boolean().nullable(),
  summary: z.string().nullable(),
});
export type ToolTraceEntry = z.infer<typeof ToolTraceEntry>;

export const MessageStatus = z.enum(['streaming', 'complete', 'error', 'aborted']);
export type MessageStatus = z.infer<typeof MessageStatus>;

export const UIMessage = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  createdAt: z.string(),
  /** Items cited in `text` as [#id], hydrated with their current state. */
  citations: z.array(ItemSummary),
  actions: z.array(AgentAction),
  toolTrace: z.array(ToolTraceEntry),
  status: MessageStatus,
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type UIMessage = z.infer<typeof UIMessage>;

export const ChatEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    conversationId: z.string(),
    userMessageId: z.string(),
    assistantMessageId: z.string(),
  }),
  z.object({ type: z.literal('tool_start'), id: z.string(), name: z.string(), label: z.string() }),
  z.object({ type: z.literal('tool_end'), id: z.string(), ok: z.boolean(), summary: z.string() }),
  z.object({ type: z.literal('text_delta'), delta: z.string() }),
  /**
   * The text streamed in the last step only narrated a lookup ("让我查一下…"): it moves out of the
   * answer into the tool trace (as an entry named "note").
   */
  z.object({ type: z.literal('narration'), text: z.string() }),
  z.object({ type: z.literal('citations'), items: z.array(ItemSummary) }),
  z.object({ type: z.literal('action'), action: AgentAction }),
  z.object({ type: z.literal('done'), message: UIMessage }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type ChatEvent = z.infer<typeof ChatEvent>;
export type ChatEventType = ChatEvent['type'];

export const ConversationSummary = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  messageCount: z.number().int(),
  focus: ChatFocus.extend({ title: z.string() }).nullable(),
});
export type ConversationSummary = z.infer<typeof ConversationSummary>;

export const ConversationList = z.object({ conversations: z.array(ConversationSummary) });
export type ConversationList = z.infer<typeof ConversationList>;

export const ConversationDetail = ConversationSummary.extend({
  messages: z.array(UIMessage),
});
export type ConversationDetail = z.infer<typeof ConversationDetail>;

export const PatchConversationRequest = z.object({ title: z.string().trim().min(1).max(120) });
export type PatchConversationRequest = z.infer<typeof PatchConversationRequest>;

export const ActionResultRequest = z.object({
  state: z.enum(['done', 'dismissed']),
  result: z.string().max(1000).optional(),
});
export type ActionResultRequest = z.infer<typeof ActionResultRequest>;

export const ActionResultResponse = z.object({ action: AgentAction });
export type ActionResultResponse = z.infer<typeof ActionResultResponse>;

export type ActionResultRequestInput = z.input<typeof ActionResultRequest>;
