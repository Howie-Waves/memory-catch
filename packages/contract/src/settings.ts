import { z } from 'zod';
import { HttpUrl } from './common';

/** Wire format of a model endpoint. Any third-party provider speaking one of these works. */
export const ProviderFormat = z.enum(['anthropic', 'openai']);
export type ProviderFormat = z.infer<typeof ProviderFormat>;

export const EndpointInput = z.object({
  format: ProviderFormat,
  baseUrl: HttpUrl,
  /** Omit to keep the stored key; empty string clears it. */
  apiKey: z.string().max(1000).optional(),
  model: z.string().trim().min(1).max(200),
  preset: z.string().max(50).optional(),
});
export type EndpointInput = z.infer<typeof EndpointInput>;

export const EndpointPublic = z.object({
  format: ProviderFormat,
  baseUrl: z.string(),
  model: z.string(),
  preset: z.string().nullable(),
  hasKey: z.boolean(),
  /** e.g. "…9f2a" — never the key itself. */
  apiKeyHint: z.string().nullable(),
});
export type EndpointPublic = z.infer<typeof EndpointPublic>;

export const EmbeddingMode = z.enum(['local', 'openai', 'off']);
export type EmbeddingMode = z.infer<typeof EmbeddingMode>;

export const OutputLanguage = z.enum(['zh', 'en']);
export type OutputLanguage = z.infer<typeof OutputLanguage>;

/** What Memory-Catch remembers on its own, and what it never touches. */
export const CaptureSettings = z.object({
  /** Remember pages the user reads for at least `dwellSeconds`, without a click. */
  autoRemember: z.boolean(),
  dwellSeconds: z.number().int().min(3).max(600),
  /** Let the model summarise automatically remembered pages too (costs tokens; off by default). */
  understandAuto: z.boolean(),
  /** Mirror the browser history (titles and links only) so the assistant can find pages that were never saved. */
  syncHistory: z.boolean(),
  /** Sites never remembered or synced, e.g. "mail.google.com" or "bank.com" (subdomains included). */
  excludedDomains: z.array(z.string().max(200)).max(500),
  /** Nothing is remembered or synced before this moment (a pause the user asked for); null = not paused. */
  pausedUntil: z.string().nullable(),
});
export type CaptureSettings = z.infer<typeof CaptureSettings>;


export const EmbeddingEndpointPublic = z.object({
  baseUrl: z.string(),
  model: z.string(),
  hasKey: z.boolean(),
  apiKeyHint: z.string().nullable(),
});

/** Where API keys are kept: in the local database, or in the macOS keychain. */
export const KeyStorage = z.enum(['database', 'keychain']);
export type KeyStorage = z.infer<typeof KeyStorage>;

export const Settings = z.object({
  llm: z.object({
    chat: EndpointPublic.nullable(),
    background: EndpointPublic.nullable(),
    /** When true the background (enrichment) slot reuses the chat endpoint. */
    backgroundUsesChat: z.boolean(),
    outputLanguage: OutputLanguage,
  }),
  embedding: z.object({
    mode: EmbeddingMode,
    localModel: z.string(),
    openai: EmbeddingEndpointPublic.nullable(),
  }),
  capture: CaptureSettings,
  security: z.object({
    keyStorage: KeyStorage,
    /** Whether this machine has a keychain Memory-Catch can use. */
    keychainAvailable: z.boolean(),
  }),
  runtime: z.object({
    dataDir: z.string(),
    version: z.string(),
    /** True when the server runs with the deterministic fake model (tests / demo). */
    fakeLlm: z.boolean(),
    /** The built browser extension ("load unpacked" this folder), when it exists next to the server. */
    extensionDir: z.string().nullable(),
    /** The address AI tools connect to (Model Context Protocol). */
    mcpUrl: z.string().nullable(),
  }),
});
export type Settings = z.infer<typeof Settings>;

export const SettingsUpdate = z.object({
  llm: z
    .object({
      chat: EndpointInput.nullable().optional(),
      background: EndpointInput.nullable().optional(),
      backgroundUsesChat: z.boolean().optional(),
      outputLanguage: OutputLanguage.optional(),
    })
    .optional(),
  capture: CaptureSettings.partial().optional(),
  security: z.object({ keyStorage: KeyStorage }).optional(),
  embedding: z
    .object({
      mode: EmbeddingMode.optional(),
      localModel: z.string().trim().min(1).max(200).optional(),
      openai: z
        .object({ baseUrl: HttpUrl, model: z.string().trim().min(1).max(200), apiKey: z.string().max(1000).optional() })
        .nullable()
        .optional(),
    })
    .optional(),
});
export type SettingsUpdate = z.infer<typeof SettingsUpdate>;

export const LlmSlot = z.enum(['chat', 'background']);
export type LlmSlot = z.infer<typeof LlmSlot>;

export const TestLlmRequest = z.object({
  endpoint: EndpointInput,
  /** When endpoint.apiKey is omitted, the stored key of this slot is used. */
  slot: LlmSlot.optional(),
});
export type TestLlmRequest = z.infer<typeof TestLlmRequest>;

export const TestLlmResponse = z.object({
  ok: z.boolean(),
  latencyMs: z.number(),
  sample: z.string().nullable(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
});
export type TestLlmResponse = z.infer<typeof TestLlmResponse>;

export const ListModelsRequest = z.object({
  format: ProviderFormat,
  baseUrl: HttpUrl,
  apiKey: z.string().max(1000).optional(),
  slot: LlmSlot.optional(),
});
export type ListModelsRequest = z.infer<typeof ListModelsRequest>;

export const ListModelsResponse = z.object({ models: z.array(z.string()) });
export type ListModelsResponse = z.infer<typeof ListModelsResponse>;

export const ReindexResponse = z.object({ queued: z.number().int() });
export type ReindexResponse = z.infer<typeof ReindexResponse>;

export type SettingsUpdateInput = z.input<typeof SettingsUpdate>;
export type TestLlmRequestInput = z.input<typeof TestLlmRequest>;
export type ListModelsRequestInput = z.input<typeof ListModelsRequest>;
