import Anthropic from '@anthropic-ai/sdk';
import type { Config } from '../../shared/config.js';

export interface CompletionInput {
  system: string;
  systemCacheKey?: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokens?: number;
  temperature?: number;
}

export interface CompletionOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreateTokens: number;
}

export interface Generator {
  complete(input: CompletionInput): Promise<CompletionOutput>;
}

export class AnthropicGenerator implements Generator {
  private readonly client: Anthropic;

  constructor(
    private readonly model: string,
    apiKey: string,
  ) {
    this.client = new Anthropic({ apiKey });
  }

  async complete(input: CompletionInput): Promise<CompletionOutput> {
    const systemBlocks = input.systemCacheKey
      ? [{ type: 'text' as const, text: input.system, cache_control: { type: 'ephemeral' as const } }]
      : input.system;

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: input.maxTokens ?? 1024,
      temperature: input.temperature ?? 0.4,
      system: systemBlocks,
      messages: input.messages.map((m) => ({ role: m.role, content: m.content })),
    });

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');

    const usage = response.usage as Anthropic.Usage & {
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
    return {
      text,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheCreateTokens: usage.cache_creation_input_tokens ?? 0,
    };
  }
}

export interface Generators {
  sonnet: AnthropicGenerator;
  haiku: AnthropicGenerator;
  opus: AnthropicGenerator;
}

export function buildGenerators(config: Config): Generators {
  return {
    sonnet: new AnthropicGenerator(config.models.sonnet, config.anthropicApiKey),
    haiku: new AnthropicGenerator(config.models.haiku, config.anthropicApiKey),
    opus: new AnthropicGenerator(config.models.opus, config.anthropicApiKey),
  };
}
