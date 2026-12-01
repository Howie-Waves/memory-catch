import type { ProviderFormat } from './settings';

export interface ProviderPreset {
  id: string;
  /** Display name (zh) */
  label: string;
  /** Base URL per supported wire format. */
  baseUrls: Partial<Record<ProviderFormat, string>>;
  /** Hints only — models change often; the UI can fetch the live list. */
  suggestedModels: string[];
  /** OpenAI-compatible embedding models offered by this provider, if any. */
  embeddingModels?: string[];
  keyPlaceholder?: string;
  docsUrl?: string;
  note?: string;
}

/**
 * Presets prefill the endpoint form. Every value stays editable, and any other
 * provider that speaks the Anthropic or OpenAI wire format works through "custom".
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'stepfun',
    label: '阶跃星辰 StepFun',
    baseUrls: { openai: 'https://api.stepfun.com/v1' },
    suggestedModels: ['step-3.5-flash', 'step-3.7-flash'],
    docsUrl: 'https://platform.stepfun.com/',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrls: { openai: 'https://api.deepseek.com/v1', anthropic: 'https://api.deepseek.com/anthropic' },
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    docsUrl: 'https://api-docs.deepseek.com/',
  },
  {
    id: 'moonshot',
    label: 'Kimi（月之暗面）',
    baseUrls: { openai: 'https://api.moonshot.cn/v1', anthropic: 'https://api.moonshot.cn/anthropic' },
    suggestedModels: ['kimi-k2-turbo-preview'],
    docsUrl: 'https://platform.moonshot.cn/',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    baseUrls: { openai: 'https://open.bigmodel.cn/api/paas/v4', anthropic: 'https://open.bigmodel.cn/api/anthropic' },
    suggestedModels: ['glm-4.6', 'glm-4.5-air'],
    embeddingModels: ['embedding-3'],
    docsUrl: 'https://open.bigmodel.cn/',
  },
  {
    id: 'dashscope',
    label: '通义千问（阿里云百炼）',
    baseUrls: { openai: 'https://dashscope.aliyuncs.com/compatible-mode/v1' },
    suggestedModels: ['qwen-plus', 'qwen-turbo', 'qwen-max'],
    embeddingModels: ['text-embedding-v4'],
    docsUrl: 'https://help.aliyun.com/zh/model-studio/',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrls: { openai: 'https://api.siliconflow.cn/v1' },
    suggestedModels: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-32B'],
    embeddingModels: ['BAAI/bge-m3'],
    docsUrl: 'https://docs.siliconflow.cn/',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrls: { openai: 'https://openrouter.ai/api/v1' },
    suggestedModels: [],
    docsUrl: 'https://openrouter.ai/docs',
  },
  {
    id: 'ollama',
    label: 'Ollama（本地）',
    baseUrls: { openai: 'http://localhost:11434/v1' },
    suggestedModels: ['qwen3:8b'],
    embeddingModels: ['bge-m3'],
    keyPlaceholder: 'ollama（任意值）',
    docsUrl: 'https://ollama.com/',
  },
  {
    id: 'cc-switch',
    label: '本机 CC Switch 代理',
    baseUrls: { anthropic: 'http://127.0.0.1:15721' },
    suggestedModels: [],
    keyPlaceholder: 'PROXY_MANAGED',
    note: '复用 CC Switch 当前选中的服务商；需先在 CC Switch 中开启代理。模型名填 CC Switch 映射中的名称。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrls: { openai: 'https://api.openai.com/v1' },
    suggestedModels: [],
    embeddingModels: ['text-embedding-3-small'],
    docsUrl: 'https://platform.openai.com/docs',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    baseUrls: { anthropic: 'https://api.anthropic.com' },
    suggestedModels: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
    docsUrl: 'https://docs.claude.com/',
  },
  {
    id: 'custom',
    label: '自定义',
    baseUrls: { openai: '', anthropic: '' },
    suggestedModels: [],
  },
];

export function findPreset(id: string | null | undefined): ProviderPreset | undefined {
  return PROVIDER_PRESETS.find((p) => p.id === id);
}
