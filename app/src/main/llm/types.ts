/**
 * 纤云弄 · LLM Provider 接口
 *
 * 全部 agent 编排、场景路由、UI 都只依赖本文件定义的接口；
 * 协议适配器（OpenAI 兼容 / Anthropic）与 mock 都实现它。
 * mock provider 使 agent 层可在无 key 环境完整测试。
 */

export type ChatRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;
  toolCallId?: string;
  toolCalls?: ToolCall[];
}

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  temperature?: number;
  /** 推理档位：minimal/low/medium/high（OpenAI 风格）；Anthropic 映射为 thinking budget */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
  maxTokens?: number;
  signal?: AbortSignal;
}

export type StreamEvent =
  | { type: 'text-delta'; delta: string }
  | { type: 'reasoning-delta'; delta: string }
  | { type: 'tool-call'; call: ToolCall }
  | { type: 'usage'; usage: { promptTokens: number; completionTokens: number } }
  | { type: 'done'; finishReason: 'stop' | 'tool_calls' | 'length' | 'error' }
  | { type: 'error'; error: string };

export interface ModelInfo {
  id: string;
  /** 模型展示名（去掉 provider 前缀后的短名） */
  label?: string;
  supportsVision?: boolean;
  supportsReasoning?: boolean;
}

/** LLM Provider 统一接口 */
export interface LLMProvider {
  /** provider 实例 id（配置唯一键） */
  readonly providerId: string;
  /** 协议类型（mock 用于无 key 测试） */
  readonly protocol: 'openai-compat' | 'anthropic' | 'mock';
  /** 构造时的配置快照 */
  readonly config: ProviderConfig;
  chat(req: ChatRequest): AsyncIterable<StreamEvent>;
  listModels(): Promise<ModelInfo[]>;
  testConnection(): Promise<{ ok: boolean; message: string; latencyMs: number }>;
}

/** Provider 配置（持久化到 %APPDATA%/xianyunnong/settings.json） */
export interface ProviderConfig {
  id: string;
  name: string;
  protocol: 'openai-compat' | 'anthropic' | 'mock';
  baseURL: string;
  /** 仅本地存储，永不外发 */
  apiKey: string;
  /** 可选自定义请求头（部分网关可能需要） */
  extraHeaders?: Record<string, string>;
  /** 该 provider 下用户拉取过的模型清单缓存 */
  modelsCache?: ModelInfo[];
}

/** 场景路由配置：四场景独立模型 */
export type ScenarioKey = 'writing' | 'modification' | 'summary' | 'smartContext';

export interface ScenarioConfig {
  /** 形如 "providerId:modelId" */
  defaultModelId?: string;
  temperature?: number;
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
}

export interface LLMSettings {
  providers: ProviderConfig[];
  /** 图片生成配置（独立于文本模型） */
  imageGen?: { providerId?: string; model: string; size?: string };
  /** 语音输入配置 */
  stt?: { providerId?: string; model?: string };
  /** 视频生成配置（纤云弄扩展，Agnes Video） */
  videoGen?: { providerId?: string; model: string; seconds?: string; size?: string; aspectRatio?: string };
  /** 向量检索配置（RAG 语义模式；未配置则关键词降级） */
  embedding?: { providerId?: string; model?: string };
  scenarios: Partial<Record<ScenarioKey, ScenarioConfig>>;
  /** 全局兜底模型（场景未配置时使用） */
  fallbackModelId?: string;
  /** 个性化 · 秘书名称（默认昵称「云绒」，作用于称呼与秘书部提示词） */
  secretaryName?: string;
}

/** 场景中文名（UI 用） */
export const SCENARIO_LABELS: Record<ScenarioKey, string> = {
  writing: '写作',
  modification: '修改',
  summary: '摘要',
  smartContext: '智能上下文'
};
