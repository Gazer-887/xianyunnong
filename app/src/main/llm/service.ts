import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import type {
  LLMProvider,
  LLMSettings,
  ProviderConfig,
  ScenarioKey,
  ScenarioConfig
} from './types';
import { OpenAICompatProvider } from './openai-compat';
import { AnthropicProvider } from './anthropic';
import { MockProvider } from './mock';

const EMPTY_SETTINGS: LLMSettings = { providers: [], scenarios: {} };

async function settingsPath(): Promise<string> {
  const dir = app.getPath('userData');
  await fs.mkdir(dir, { recursive: true });
  return join(dir, 'settings.json');
}

export async function loadSettings(): Promise<LLMSettings> {
  try {
    return { ...EMPTY_SETTINGS, ...JSON.parse(await fs.readFile(await settingsPath(), 'utf-8')) };
  } catch {
    return { ...EMPTY_SETTINGS };
  }
}

export async function saveSettings(settings: LLMSettings): Promise<void> {
  const file = await settingsPath();
  const tmp = file + '.tmp';
  // 原子写：写坏不会导致"所有模型凭空消失"
  await fs.writeFile(tmp, JSON.stringify(settings, null, 2), 'utf-8');
  await fs.rename(tmp, file);
}

/** 工厂：配置 → provider 实例 */
export function instantiateProvider(config: ProviderConfig): LLMProvider {
  switch (config.protocol) {
    case 'anthropic':
      return new AnthropicProvider(config);
    case 'mock':
      return new MockProvider(config);
    default:
      return new OpenAICompatProvider(config);
  }
}

/** 场景路由：场景配置 → 兜底模型 → null */
export async function resolveScenarioModel(scenario: ScenarioKey): Promise<{
  provider: LLMProvider;
  modelId: string;
  scenarioConfig: ScenarioConfig | undefined;
} | null> {
  const settings = await loadSettings();
  const sc = settings.scenarios[scenario];
  const modelId = sc?.defaultModelId ?? settings.fallbackModelId;
  if (!modelId) return null;
  const sep = modelId.indexOf(':');
  const providerId = sep > 0 ? modelId.slice(0, sep) : '';
  const bareModel = sep > 0 ? modelId.slice(sep + 1) : modelId;
  const config = settings.providers.find((p) => p.id === providerId);
  if (!config) return null;
  return { provider: instantiateProvider(config), modelId: bareModel, scenarioConfig: sc };
}

/** 解析 "providerId:modelId" 复合键 */
export function splitModelId(composite: string): { providerId: string; modelId: string } {
  const sep = composite.indexOf(':');
  return sep > 0
    ? { providerId: composite.slice(0, sep), modelId: composite.slice(sep + 1) }
    : { providerId: '', modelId: composite };
}
