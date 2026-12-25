import { loadSettings } from '../llm/service';

/**
 * STT 语音输入
 *
 * 两条通道：
 * 1. 自定义 STT API（推荐，纯本地合规）：录音 → OpenAI 兼容 /audio/transcriptions
 *    （OpenAI Whisper / 智谱 / 百炼 / 方舟 等均提供该接口）
 * 2. Web Speech API（浏览器内置，但**需要联网**访问系统语音服务——违反纯本地原则，仅作备选）
 */

export interface SttConfig {
  providerId?: string;
  model?: string;
}

export async function transcribeAudio(
  audio: Buffer,
  mimeType: string,
  config?: SttConfig
): Promise<{ text: string; provider: string; model: string }> {
  const settings = await loadSettings();
  const stt = (settings as unknown as { stt?: SttConfig }).stt;
  const cfg = config ?? stt;

  const provider =
    (cfg?.providerId && settings.providers.find((p) => p.id === cfg.providerId)) ||
    settings.providers.find((p) => p.protocol === 'openai-compat');
  if (!provider) throw new Error('未配置 OpenAI 兼容服务，无法转写语音');

  const model = cfg?.model ?? 'whisper-1';
  const base = provider.baseURL.replace(/\/$/, '');

  const ext = mimeType.includes('webm') ? 'webm' : mimeType.includes('mp4') ? 'm4a' : 'wav';
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType }), `audio.${ext}`);
  form.append('model', model);

  const res = await fetch(`${base}/audio/transcriptions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.extraHeaders ?? {})
    },
    body: form,
    signal: AbortSignal.timeout(120_000)
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    if (res.status === 404) {
      throw new Error(
        `模型服务「${provider.name}」不支持语音转写接口（404）。请在设置→语音输入中换用支持 /audio/transcriptions 的服务（OpenAI Whisper / 智谱 / 百炼 等），或指定可用模型。`
      );
    }
    throw new Error(`语音转写失败 (${res.status})：${err.slice(0, 200)}`);
  }
  const data = (await res.json()) as { text?: string };
  const text = (data.text ?? '').trim();
  if (!text) throw new Error('语音转写结果为空');
  return { text, provider: provider.name, model };
}
