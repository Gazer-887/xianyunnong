import { promises as fs } from 'fs';
import { join } from 'path';

/**
 * agent 工具实现
 * search_internet：DuckDuckGo HTML lite 抓取（免 key），解析前 N 条结果
 * analyze_image：读工程内图片 → data URL → 交 vision 模型问答
 */

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
}

export async function searchInternet(query: string, limit = 6): Promise<WebResult[]> {
  const res = await fetch(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) XianYunNong/0.1' },
      signal: AbortSignal.timeout(15_000)
    }
  );
  if (!res.ok) throw new Error(`搜索请求失败: ${res.status}`);
  const html = await res.text();
  // 解析 ddg html lite 结果块
  const results: WebResult[] = [];
  const blocks = html.split('class="result__body"').slice(1);
  for (const block of blocks.slice(0, limit)) {
    const titleM = block.match(/class="result__a"[^>]*>([\s\S]*?)<\/a>/);
    const urlM = block.match(/href="([^"]*uddg=([^&"]+)[^"]*)"/);
    const snipM = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    if (!titleM) continue;
    let url = urlM?.[2] ?? urlM?.[1] ?? '';
    if (urlM?.[2]) url = decodeURIComponent(urlM[2]);
    results.push({
      title: stripTags(titleM[1]),
      url,
      snippet: snipM ? stripTags(snipM[1]).slice(0, 200) : ''
    });
  }
  return results;
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim();
}

/** 图片 → data URL（OpenAI 兼容 vision 格式） */
export async function imageToDataUrl(imagePath: string): Promise<string> {
  const buf = await fs.readFile(imagePath);
  const ext = imagePath.split('.').pop()?.toLowerCase() ?? 'png';
  const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

/** analyze_image 执行器：需要 provider（由调用方注入当前模型） */
export async function analyzeImage(
  imagePath: string,
  question: string,
  provider: { chat: (req: { model: string; messages: unknown[]; maxTokens?: number }) => AsyncIterable<{ type: string; delta?: string; error?: string }> },
  modelId: string
): Promise<string> {
  const dataUrl = await imageToDataUrl(imagePath);
  let out = '';
  for await (const event of provider.chat({
    model: modelId,
    maxTokens: 1500,
    messages: [
      { role: 'user', content: [{ type: 'image_url', image_url: { url: dataUrl } }, { type: 'text', text: question || '描述这张图片的内容与可用作小说素材的要点。' }] }
    ]
  })) {
    if (event.type === 'text-delta') out += event.delta;
    else if (event.type === 'error') throw new Error(event.error);
  }
  return out;
}

/** 供 tools.ts 引用的路径守卫版本（工程内图片） */
export async function readProjectImage(rootPath: string, relativePath: string): Promise<string> {
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.includes('..') || !/^assets\//.test(norm)) throw new Error('仅允许读取 assets/ 下的图片');
  return imageToDataUrl(join(rootPath, norm));
}
