import Anthropic from '@anthropic-ai/sdk';
import type {
  ChatRequest,
  LLMProvider,
  ModelInfo,
  ProviderConfig,
  StreamEvent
} from './types';

/** Anthropic 协议适配器（Claude 官方 API；reasoningEffort 映射 thinking budget） */
export class AnthropicProvider implements LLMProvider {
  readonly providerId: string;
  readonly protocol = 'anthropic' as const;
  private client: Anthropic;

  constructor(public config: ProviderConfig) {
    this.providerId = config.id;
    this.client = new Anthropic({
      baseURL: config.baseURL || undefined,
      apiKey: config.apiKey || 'not-set',
      maxRetries: 1,
      timeout: 120_000,
      fetch: globalThis.fetch as unknown as typeof fetch
    });
  }

  async *chat(req: ChatRequest): AsyncIterable<StreamEvent> {
    try {
      const system = req.messages.filter((m) => m.role === 'system');
      const rest = req.messages.filter((m) => m.role !== 'system');
      const systemText = system
        .map((m) => (typeof m.content === 'string' ? m.content : m.content.map((c) => ('text' in c ? c.text : '')).join('')))
        .join('\n');

      // reasoningEffort → 新版双通道：effort 档位（output_config）+ 需要深度推理时开 thinking
      const effortMap: Record<string, 'low' | 'medium' | 'high' | undefined> = {
        minimal: 'low',
        low: 'low',
        medium: 'medium',
        high: 'high'
      };
      const effort = req.reasoningEffort ? effortMap[req.reasoningEffort] : undefined;
      const thinkingBudget = req.reasoningEffort === 'high' ? Math.min(16384, (req.maxTokens ?? 16384) - 1) : undefined;

      const params: Anthropic.MessageStreamParams = {
        model: req.model,
        system: systemText || undefined,
        messages: rest.map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content:
            typeof m.content === 'string'
              ? [{ type: 'text' as const, text: m.content }]
              : m.content.filter((c) => c.type === 'text').map((c) => ({ type: 'text' as const, text: c.text }))
        })),
        max_tokens: req.maxTokens ?? 8192,
        ...(effort ? { output_config: { effort } } : {}),
        ...(req.tools?.length
          ? {
              tools: req.tools.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.parameters as Anthropic.Tool.InputSchema
              }))
            }
          : {})
      };
      if (thinkingBudget) {
        params.thinking = { type: 'enabled', budget_tokens: thinkingBudget };
      }

      const stream = this.client.messages.stream(params, { signal: req.signal });

      for await (const event of stream) {
        if (event.type === 'content_block_delta') {
          if (event.delta.type === 'text_delta') {
            yield { type: 'text-delta', delta: event.delta.text };
          } else if (event.delta.type === 'thinking_delta') {
            yield { type: 'reasoning-delta', delta: event.delta.thinking };
          }
        } else if (event.type === 'message_delta' && event.usage) {
          yield {
            type: 'usage',
            usage: {
              promptTokens: 0,
              completionTokens: event.usage.output_tokens ?? 0
            }
          };
        }
      }
      const final = await stream.finalMessage();
      for (const block of final.content) {
        if (block.type === 'tool_use') {
          yield { type: 'tool-call', call: { id: block.id, name: block.name, arguments: JSON.stringify(block.input) } };
        }
      }
      yield {
        type: 'done',
        finishReason: final.stop_reason === 'tool_use' ? 'tool_calls' : final.stop_reason === 'max_tokens' ? 'length' : 'stop'
      };
    } catch (err) {
      if (req.signal?.aborted) {
        yield { type: 'done', finishReason: 'stop' };
        return;
      }
      yield { type: 'error', error: err instanceof Error ? err.message : String(err) };
      yield { type: 'done', finishReason: 'error' };
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const page = await this.client.models.list({ limit: 100 });
    return page.data.map((m) => ({ id: m.id, label: m.display_name ?? m.id }));
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    try {
      await this.client.models.list({ limit: 1 });
      return { ok: true, message: '连接成功', latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err), latencyMs: Date.now() - start };
    }
  }
}
