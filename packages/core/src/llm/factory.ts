import { AnthropicLlm, type AdapterOptions } from './anthropic';
import { OpenAiLlm } from './openai';
import type { LlmClient, LlmEndpoint } from './types';

export function createLlmClient(endpoint: LlmEndpoint, opts: AdapterOptions = {}): LlmClient {
  return endpoint.format === 'anthropic' ? new AnthropicLlm(endpoint, opts) : new OpenAiLlm(endpoint, opts);
}
