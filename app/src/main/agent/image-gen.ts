import { promises as fs } from 'fs';
import { join } from 'path';
import { loadSettings } from '../llm/service';
import type { ProjectProjection } from '../project/service';

/**
 * 图片生成
 * 走 OpenAI 兼容 /images/generations（DALL·E / 通义万相 / 方舟 / 任意兼容端点）
 * 产出落工程 assets/images/，agent 与编辑器可直接引用
 */

export interface ImageGenConfig {
  /** 复用某个 provider 的 baseURL/key，或独立配置 */
  providerId?: string;
  model: string;
  size?: string;
}

/** 按魔数判定图片真实格式（生图接口常返回 JPEG/WebP 而非 PNG） */
function sniffImageExt(buf: Buffer): { ext: string; mime: string } {
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  if (buf.slice(0, 3).toString('ascii') === 'GIF') {
    return { ext: 'gif', mime: 'image/gif' };
  }
  return { ext: 'png', mime: 'image/png' };
}

export async function generateImage(
  proj: ProjectProjection,
  prompt: string,
  config?: ImageGenConfig
): Promise<{ relativePath: string; bytes: number; format: string }> {
  const settings = await loadSettings();
  const imageSettings = (settings as unknown as { imageGen?: ImageGenConfig }).imageGen;
  const cfg = config ?? imageSettings;

  const provider =
    (cfg?.providerId && settings.providers.find((p) => p.id === cfg.providerId)) ||
    settings.providers.find((p) => p.protocol === 'openai-compat');
  if (!provider) throw new Error('未配置 OpenAI 兼容模型服务，无法生成图片');

  // 模型优先级：显式配置 → provider 模型缓存里的生图模型 → 常见默认名
  const cachedImageModel = provider.modelsCache?.find((m) =>
    /image|dall|flux|seedream|t2i|imagen|wanx/i.test(m.id)
  )?.id;
  const model = cfg?.model ?? cachedImageModel;
  if (!model) {
    throw new Error(
      `当前模型服务「${provider.name}」没有可用的生图模型。请在设置→图片生成中指定一个生图模型（如 dall-e-3 / seedream / flux），或换用支持 /images/generations 的服务商。`
    );
  }

  const base = provider.baseURL.replace(/\/$/, '');
  const res = await fetch(`${base}/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
      ...(provider.extraHeaders ?? {})
    },
    body: JSON.stringify({
      model,
      prompt,
      n: 1,
      size: cfg?.size ?? '1024x1024',
      response_format: 'b64_json'
    }),
    signal: AbortSignal.timeout(180_000)
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    if (res.status === 404) {
      throw new Error(
        `模型服务「${provider.name}」不支持图片生成接口（404）。请在设置→图片生成中换用支持生图的服务商（如 OpenAI / 火山方舟 / 通义万相），或指定可用的生图模型。`
      );
    }
    throw new Error(`图片生成失败 (${res.status})：${err.slice(0, 200)}`);
  }
  const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const item = data.data?.[0];
  let buf: Buffer;
  if (item?.b64_json) {
    buf = Buffer.from(item.b64_json, 'base64');
  } else if (item?.url) {
    const imgRes = await fetch(item.url, { signal: AbortSignal.timeout(120_000) });
    buf = Buffer.from(await imgRes.arrayBuffer());
  } else {
    throw new Error('图片接口未返回图片数据');
  }

  const dir = join(proj.rootPath, 'assets', 'images');
  await fs.mkdir(dir, { recursive: true });
  const { ext, mime } = sniffImageExt(buf);
  const name = `生成-${Date.now()}.${ext}`;
  await fs.writeFile(join(dir, name), buf);
  const relativePath = `assets/images/${name}`;

  // 登记进 assets 分类
  const now = Date.now();
  proj.meta.fileMeta[relativePath] = { createdAt: now, updatedAt: now };
  (proj.meta.assets as Array<{ id: string; title: string; relativePath: string; createdAt: number; updatedAt: number }>).push({
    id: `img-${now}`,
    title: prompt.slice(0, 30),
    relativePath,
    createdAt: now,
    updatedAt: now
  });
  const { writeMetaFile } = await import('../project/persist');
  await writeMetaFile(proj.rootPath, proj.meta);

  return { relativePath, bytes: buf.length, format: mime };
}
