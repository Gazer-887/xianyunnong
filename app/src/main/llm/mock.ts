import type {
  ChatRequest,
  LLMProvider,
  ModelInfo,
  ProviderConfig,
  StreamEvent
} from './types';

/**
 * Mock provider：无 key 环境驱动 agent 层完整测试。
 * 行为：按输入回显固定剧本，支持 tools 回调模拟。
 */
export class MockProvider implements LLMProvider {
  readonly providerId: string;
  readonly protocol = 'openai-compat' as const;

  constructor(public config: ProviderConfig) {
    this.providerId = config.id;
  }

  async *chat(req: ChatRequest): AsyncIterable<StreamEvent> {
    const lastUser = [...req.messages].reverse().find((m) => m.role === 'user');
    const prompt = typeof lastUser?.content === 'string' ? lastUser.content : '';
    const isSummarizer = /提炼|摘要|智能上下文/.test(
      req.messages.find((m) => m.role === 'system')?.content as string ?? ''
    );
    // 剧本：普通对话且用户明确要求写入时发起一次 write_file 工具调用（验证审批全链路）
    if (!isSummarizer && /写入|写到|保存到|存到/.test(prompt) && !req.messages.some((m) => m.role === 'tool')) {
      yield {
        type: 'tool-call',
        call: {
          id: 'mock-call-1',
          name: 'write_file',
          arguments: JSON.stringify({
            relativePath: 'chapters/mock验证.md',
            content: '# Mock 验证\n\n这是审批链路验证写入的内容。'
          })
        }
      };
      yield { type: 'done', finishReason: 'tool_calls' };
      return;
    }
    const text = isSummarizer
      ? `# 智能上下文（mock 提炼）\n\n## 文风与基调\nmock 提炼输出：叙事风格冷峻克制，语言凝练。\n\n## 人物档案\n- 主角：在 mock 模式下无法真实提炼，请接入真实模型后重新生成。\n\n## 世界设定\n- 故事类型：玄幻\n\n## 剧情进展\n- 主线：mock 占位内容。`
      : `【mock 回复】收到：${prompt.slice(0, 60) || '(结构化消息)'}。模型 ${req.model} 未接入真实 API——这是 mock provider 的剧本输出，用于无 key 环境验证 agent 编排。`;
    for (const piece of text.match(/.{1,12}/gs) ?? []) {
      yield { type: 'text-delta', delta: piece };
      await new Promise((r) => setTimeout(r, 20));
    }
    yield { type: 'usage', usage: { promptTokens: 100, completionTokens: 50 } };
    yield { type: 'done', finishReason: 'stop' };
  }

  async listModels(): Promise<ModelInfo[]> {
    return [
      { id: 'mock-novel-writer', label: 'Mock 写作模型' },
      { id: 'mock-fast', label: 'Mock 快速模型' }
    ];
  }

  async testConnection() {
    return { ok: true, message: 'mock provider 永远在线', latencyMs: 1 };
  }
}

/** settings.json 里 provider.protocol === 'mock' 时实例化 mock */
export function isMockConfig(config: ProviderConfig): boolean {
  return config.protocol === 'mock';
}
