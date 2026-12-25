import type { ProviderConfig } from './types';

/**
 * 厂商预设（常见厂商）
 */
export const PROVIDER_PRESETS: Array<Omit<ProviderConfig, 'id' | 'apiKey' | 'modelsCache'>> = [
  { name: 'DeepSeek', protocol: 'openai-compat', baseURL: 'https://api.deepseek.com/v1' },
  {
    name: '阿里云百炼',
    protocol: 'openai-compat',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1'
  },
  { name: '智谱 BigModel', protocol: 'openai-compat', baseURL: 'https://open.bigmodel.cn/api/paas/v4' },
  { name: 'Kimi', protocol: 'openai-compat', baseURL: 'https://api.kimi.com/v1' },
  { name: '火山方舟', protocol: 'openai-compat', baseURL: 'https://ark.cn-beijing.volces.com/api/v3' },
  { name: 'OpenAI', protocol: 'openai-compat', baseURL: 'https://api.openai.com/v1' },
  { name: 'OpenRouter', protocol: 'openai-compat', baseURL: 'https://openrouter.ai/api/v1' },
  { name: 'AiHubMix', protocol: 'openai-compat', baseURL: 'https://aihubmix.com/v1' },
  { name: 'Anthropic', protocol: 'anthropic', baseURL: 'https://api.anthropic.com' },
  { name: '自定义（OpenAI 兼容）', protocol: 'openai-compat', baseURL: '' }
];
