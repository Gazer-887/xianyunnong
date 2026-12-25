import { promises as fs } from 'fs';
import { join } from 'path';
import { loadSettings } from '../llm/service';
import type { ProjectProjection } from '../project/service';

/**
 * 视频生成（Agnes Video 2.5 异步任务体系）
 *
 * 纤云弄扩展功能：agnes 视频模型
 * 流程：POST /v1/videos 创建任务 → GET /agnesapi?video_id=… 轮询 → 下载落 assets/videos/
 */

export interface VideoGenConfig {
  providerId?: string;
  model: string;
  seconds?: string;
  size?: string;
  aspectRatio?: string;
}

export interface VideoTask {
  videoId: string;
  model: string;
}

async function resolveProvider(config?: VideoGenConfig) {
  const settings = await loadSettings();
  const vg = (settings as unknown as { videoGen?: VideoGenConfig }).videoGen;
  const cfg = config ?? vg;
  const provider =
    (cfg?.providerId && settings.providers.find((p) => p.id === cfg.providerId)) ||
    settings.providers.find((p) => /agnes/i.test(p.baseURL));
  if (!provider) throw new Error('未配置支持视频生成的服务商（如 Agnes）');
  return { provider, cfg };
}

/** 创建视频任务（异步；服务端队列满时自动退避重试） */
export async function createVideoTask(
  prompt: string,
  config?: VideoGenConfig,
  retries = 5
): Promise<VideoTask> {
  const { provider, cfg } = await resolveProvider(config);
  const model = cfg?.model ?? 'agnes-video-2.5-flash';
  const base = provider.baseURL.replace(/\/+$/, '').replace(/\/v1$/, '');

  let lastErr = '';
  // 模型候选：显式配置的优先，flash 队列满时自动降级到非 flash
  const candidates = [model, ...(model.includes('flash') ? ['agnes-video-2.5'] : [])];
  for (const m of candidates) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const res = await fetch(`${base}/v1/videos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.extraHeaders ?? {})
        },
        body: JSON.stringify({
          model: m,
          prompt,
          mode: 'text',
          seconds: cfg?.seconds ?? '5',
          size: cfg?.size ?? '720P',
          aspect_ratio: cfg?.aspectRatio ?? '16:9'
        }),
        signal: AbortSignal.timeout(120_000)
      });
      if (res.ok) {
        const data = (await res.json()) as { video_id?: string; id?: string; task_id?: string };
        const videoId = data.video_id ?? data.id ?? data.task_id;
        if (!videoId) throw new Error('视频接口未返回任务 id');
        return { videoId, model: m };
      }
      const err = await res.text().catch(() => '');
      lastErr = `${res.status} ${err.slice(0, 160)}`;
      // 队列满 → 换下一个模型；限流 → 退避重试
      if (res.status === 503) break;
      if (res.status === 429 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 15_000 * (attempt + 1)));
        continue;
      }
      break;
    }
  }
  throw new Error(
    lastErr.includes('video_queue_full')
      ? '视频服务队列已满（flash 与非 flash 模型均繁忙）。这是 Agnes 服务端繁忙，请稍后再试。'
      : `视频任务创建失败：${lastErr}`
  );
}

export interface VideoStatus {
  status: string;
  url?: string;
  error?: string;
}

/** 轮询任务状态 */
export async function getVideoStatus(task: VideoTask, config?: VideoGenConfig): Promise<VideoStatus> {
  const { provider } = await resolveProvider(config);
  const base = provider.baseURL.replace(/\/+$/, '').replace(/\/v1$/, '');
  const res = await fetch(
    `${base}/agnesapi?video_id=${encodeURIComponent(task.videoId)}&model_name=${encodeURIComponent(task.model)}`,
    {
      headers: { Authorization: `Bearer ${provider.apiKey}`, ...(provider.extraHeaders ?? {}) },
      signal: AbortSignal.timeout(60_000)
    }
  );
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`视频状态查询失败 (${res.status})：${err.slice(0, 150)}`);
  }
  const data = (await res.json()) as {
    status?: string;
    video_url?: string;
    url?: string;
    output?: { url?: string };
    error?: string;
  };
  return {
    status: data.status ?? 'unknown',
    url: data.video_url ?? data.url ?? data.output?.url,
    error: data.error
  };
}

/** 等待视频完成（轮询；默认最长 10 分钟） */
export async function waitForVideo(
  task: VideoTask,
  onProgress?: (status: string, elapsedSec: number) => void,
  maxWaitSec = 600,
  config?: VideoGenConfig
): Promise<VideoStatus> {
  const start = Date.now();
  for (;;) {
    const st = await getVideoStatus(task, config);
    const elapsed = Math.round((Date.now() - start) / 1000);
    onProgress?.(st.status, elapsed);
    if (st.status === 'completed' || st.status === 'succeeded' || st.status === 'success') return st;
    if (st.status === 'failed' || st.status === 'error') {
      throw new Error(`视频生成失败：${st.error ?? st.status}`);
    }
    if (elapsed > maxWaitSec) throw new Error(`视频生成超时（${maxWaitSec}s，最后状态 ${st.status}）`);
    await new Promise((r) => setTimeout(r, 5000));
  }
}

/** 完整流程：创建 → 等待 → 下载落盘 */
export async function generateVideo(
  proj: ProjectProjection,
  prompt: string,
  onProgress?: (status: string, elapsedSec: number) => void,
  config?: VideoGenConfig
): Promise<{ relativePath: string; bytes: number; videoId: string }> {
  const task = await createVideoTask(prompt, config);
  const done = await waitForVideo(task, onProgress, 600, config);
  if (!done.url) throw new Error('视频完成但未返回下载地址');

  const videoRes = await fetch(done.url, { signal: AbortSignal.timeout(300_000) });
  if (!videoRes.ok) throw new Error(`视频下载失败 (${videoRes.status})`);
  const buf = Buffer.from(await videoRes.arrayBuffer());

  const dir = join(proj.rootPath, 'assets', 'videos');
  await fs.mkdir(dir, { recursive: true });
  const name = `生成-${Date.now()}.mp4`;
  await fs.writeFile(join(dir, name), buf);
  const relativePath = `assets/videos/${name}`;

  const now = Date.now();
  proj.meta.fileMeta[relativePath] = { createdAt: now, updatedAt: now };
  (proj.meta.assets as Array<{ id: string; title: string; relativePath: string; createdAt: number; updatedAt: number }>).push({
    id: `vid-${now}`,
    title: prompt.slice(0, 30),
    relativePath,
    createdAt: now,
    updatedAt: now
  });
  const { writeMetaFile } = await import('../project/persist');
  await writeMetaFile(proj.rootPath, proj.meta);

  return { relativePath, bytes: buf.length, videoId: task.videoId };
}
