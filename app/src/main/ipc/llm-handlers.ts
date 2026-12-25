import { ipcMain, BrowserWindow } from 'electron';
import { randomUUID } from 'crypto';
import type { ChatRequest, LLMSettings, ProviderConfig } from '../llm/types';
import { PROVIDER_PRESETS } from '../llm/presets';
import { loadSettings, saveSettings, instantiateProvider, resolveScenarioModel } from '../llm/service';
import { MockProvider } from '../llm/mock';
import type { ScenarioKey } from '../llm/types';

/** 活跃 chat 的 AbortController 注册表 */
const activeChats = new Map<string, AbortController>();

function buildProvider(config: ProviderConfig) {
  if (config.protocol === 'mock') {
    return new MockProvider(config);
  }
  return instantiateProvider(config);
}

export function registerLlmIpc(): void {
  ipcMain.handle('llm:settings-get', async () => ({
    settings: await loadSettings(),
    presets: PROVIDER_PRESETS
  }));

  ipcMain.handle('llm:settings-save', async (_e, settings: LLMSettings) => {
    await saveSettings(settings);
    return true;
  });

  ipcMain.handle('llm:test-connection', async (_e, config: ProviderConfig) => {
    try {
      return await buildProvider(config).testConnection();
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err), latencyMs: 0 };
    }
  });

  ipcMain.handle('llm:list-models', async (_e, config: ProviderConfig) => {
    try {
      const models = await buildProvider(config).listModels();
      return { ok: true as const, models };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  });

  /** 流式对话：返回 chatId，事件经 llm:chat-event:{chatId} 推送 */
  ipcMain.handle('llm:chat-start', async (e, req: ChatRequest, providerConfig: ProviderConfig) => {
    const chatId = randomUUID();
    const controller = new AbortController();
    activeChats.set(chatId, controller);
    const win = BrowserWindow.fromWebContents(e.sender);
    const send = (event: unknown) => {
      if (win && !win.isDestroyed()) win.webContents.send(`llm:chat-event:${chatId}`, event);
    };

    (async () => {
      try {
        const provider = buildProvider(providerConfig);
        for await (const event of provider.chat({ ...req, signal: controller.signal })) {
          send(event);
        }
      } catch (err) {
        send({ type: 'error', error: err instanceof Error ? err.message : String(err) });
        send({ type: 'done', finishReason: 'error' });
      } finally {
        activeChats.delete(chatId);
      }
    })();

    return { chatId };
  });

  ipcMain.handle('llm:chat-abort', async (_e, chatId: string) => {
    activeChats.get(chatId)?.abort();
    activeChats.delete(chatId);
    return true;
  });

  /** 场景路由解析（agent 层用） */
  ipcMain.handle('llm:resolve-scenario', async (_e, scenario: ScenarioKey) => {
    const resolved = await resolveScenarioModel(scenario);
    if (!resolved) return null;
    const { provider, modelId, scenarioConfig } = resolved;
    return {
      modelId,
      scenarioConfig: scenarioConfig ?? null,
      providerConfig: provider.config
    };
  });
}
