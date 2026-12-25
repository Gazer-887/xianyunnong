import OpenAI from 'openai';
import type {
  ChatRequest,
  LLMProvider,
  ModelInfo,
  ProviderConfig,
  StreamEvent
} from './types';

/** 内部消息 → OpenAI Chat Completions 消息（工具字段必须转换，否则模型看不到工具结果） */
function toOpenAIMessages(
  messages: ChatRequest['messages']
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  return messages.map((m): OpenAI.Chat.Completions.ChatCompletionMessageParam => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.toolCallId ?? '',
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content)
      };
    }
    if (m.role === 'assistant' && m.toolCalls?.length) {
      return {
        role: 'assistant',
        content: typeof m.content === 'string' && m.content ? m.content : null,
        tool_calls: m.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: tc.arguments }
        }))
      };
    }
    if (m.role === 'system') {
      return { role: 'system', content: typeof m.content === 'string' ? m.content : '' };
    }
    if (m.role === 'user') {
      return {
        role: 'user',
        content: m.content as string | OpenAI.Chat.Completions.ChatCompletionContentPart[]
      };
    }
    return {
      role: 'assistant',
      content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content)
    };
  });
}

/** OpenAI 兼容协议适配器：覆盖 DeepSeek/百炼/智谱/Kimi/方舟/OpenAI/OpenRouter/AiHubMix 等兼容端点 */
export class OpenAICompatProvider implements LLMProvider {
  readonly providerId: string;
  readonly protocol = 'openai-compat' as const;
  private client: OpenAI;

  constructor(public config: ProviderConfig) {
    this.providerId = config.id;
    this.client = new OpenAI({
      baseURL: config.baseURL,
      apiKey: config.apiKey || 'not-set',
      defaultHeaders: config.extraHeaders,
      // Electron 主进程直连，无浏览器限制
      dangerouslyAllowBrowser: false,
      timeout: 120_000,
      maxRetries: 1,
      fetch: globalThis.fetch as unknown as typeof fetch
    });
  }

  async *chat(req: ChatRequest): AsyncIterable<StreamEvent> {
    try {
      // reasoningEffort 透传：OpenAI 兼容端用 reasoning_effort；DeepSeek/GLM 等扩展字段同时带上
      const effort = req.reasoningEffort;
      const extraBody: Record<string, unknown> = effort
        ? { reasoning_effort: effort, ...(effort === 'high' || effort === 'medium' ? { thinking: { type: 'enabled' } } : {}) }
        : {};
      const stream = await this.client.chat.completions.create(
        {
          model: req.model,
          messages: toOpenAIMessages(req.messages),
          tools: req.tools?.map((t) => ({
            type: 'function' as const,
            function: { name: t.name, description: t.description, parameters: t.parameters }
          })),
          temperature: req.temperature,
          max_tokens: req.maxTokens,
          stream: true,
          stream_options: { include_usage: true },
          ...extraBody
        } as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
        { signal: req.signal }
      );

      const toolCallBuffers = new Map<number, { id: string; name: string; args: string }>();
      let finishReason: 'stop' | 'tool_calls' | 'length' = 'stop';

      for await (const chunk of stream) {
        const choice = chunk.choices[0];
        const delta = choice?.delta as (OpenAI.Chat.Completions.ChatCompletionChunk.Choice.Delta & {
          reasoning_content?: string;
        }) | undefined;
        if (delta?.reasoning_content) {
          yield { type: 'reasoning-delta', delta: delta.reasoning_content };
        }
        if (delta?.content) {
          yield { type: 'text-delta', delta: delta.content };
        }
        if (choice?.delta?.tool_calls) {
          for (const tc of choice.delta.tool_calls) {
            const buf = toolCallBuffers.get(tc.index) ?? { id: '', name: '', args: '' };
            if (tc.id) buf.id = tc.id;
            if (tc.function?.name) buf.name += tc.function.name;
            if (tc.function?.arguments) buf.args += tc.function.arguments;
            toolCallBuffers.set(tc.index, buf);
          }
        }
        if (choice?.finish_reason) {
          finishReason =
            choice.finish_reason === 'tool_calls'
              ? 'tool_calls'
              : choice.finish_reason === 'length'
                ? 'length'
                : 'stop';
        }
        if (chunk.usage) {
          yield {
            type: 'usage',
            usage: {
              promptTokens: chunk.usage.prompt_tokens ?? 0,
              completionTokens: chunk.usage.completion_tokens ?? 0
            }
          };
        }
      }
      for (const [, buf] of toolCallBuffers) {
        yield { type: 'tool-call', call: { id: buf.id, name: buf.name, arguments: buf.args } };
      }
      yield { type: 'done', finishReason };
    } catch (err) {
      if (req.signal?.aborted) {
        yield { type: 'done', finishReason: 'stop' };
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      yield { type: 'error', error: msg };
      yield { type: 'done', finishReason: 'error' };
    }
  }

  async listModels(): Promise<ModelInfo[]> {
    const page = await this.client.models.list();
    const out: ModelInfo[] = [];
    for await (const m of page) {
      out.push({ id: m.id, label: m.id });
    }
    return out.sort((a, b) => a.id.localeCompare(b.id));
  }

  async testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const start = Date.now();
    try {
      const models = await this.listModels();
      return {
        ok: true,
        message: `连接成功，${models.length} 个模型可用`,
        latencyMs: Date.now() - start
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start
      };
    }
  }
}
