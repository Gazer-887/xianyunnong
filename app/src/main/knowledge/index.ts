import { promises as fs } from 'fs';
import { join } from 'path';
import type { ProjectProjection } from '../project/service';
import type { EntryCategory } from '@xianyunnong/schema';
import { loadSettings, splitModelId, instantiateProvider } from '../llm/service';

/**
 * 语义检索 + RAG
 *
 * 纯本地索引 + 自定义 embedding API：
 * - 索引：工程内所有 md 分块 → embedding → 本地 JSON 向量库（.xianyunnong/index/）
 * - 检索：查询 embedding → 余弦相似度 topK → 返回片段（含来源文件与行号）
 * - 无 embedding 模型时降级为 BM25 式关键词检索（零依赖可用）
 */

export interface Chunk {
  id: string;
  relativePath: string;
  category: string;
  title: string;
  text: string;
  /** 片段起始行（1-based） */
  line: number;
  vector?: number[];
}

export interface IndexFile {
  model: string;
  dim: number;
  createdAt: number;
  /** 标记索引已过期（写文件后置 true，检索时自动重建） */
  stale?: boolean;
  chunks: Chunk[];
}

/** 标记索引过期（写文件后调用；只改内存标记 + 一次轻量写，不重写整份向量） */
export async function markIndexStale(root: string): Promise<void> {
  const cached = indexCache.get(root);
  if (cached) {
    cached.index.stale = true;
    return; // 内存标记即可，检索时按需重建
  }
  const idx = await loadIndex(root);
  if (!idx || idx.stale) return;
  idx.stale = true;
  await fs.writeFile(indexPath(root), JSON.stringify(idx), 'utf-8');
}

const CHUNK_CHARS = 800;
const CHUNK_OVERLAP = 120;

function chunkText(text: string): Array<{ text: string; line: number }> {
  const lines = text.split('\n');
  const out: Array<{ text: string; line: number }> = [];
  let buf = '';
  let startLine = 1;
  for (let i = 0; i < lines.length; i++) {
    if (buf.length === 0) startLine = i + 1;
    buf += lines[i] + '\n';
    if (buf.length >= CHUNK_CHARS) {
      out.push({ text: buf, line: startLine });
      buf = buf.slice(-CHUNK_OVERLAP);
      startLine = i + 1;
    }
  }
  if (buf.trim()) out.push({ text: buf, line: startLine });
  return out;
}

function indexPath(root: string): string {
  return join(root, '.xianyunnong', 'index', 'vectors.json');
}

/** 内存索引缓存（避免每次检索全量 parse 大 JSON） */
const indexCache = new Map<string, { mtime: number; index: IndexFile }>();

export async function loadIndex(root: string): Promise<IndexFile | null> {
  const file = indexPath(root);
  try {
    const stat = await fs.stat(file);
    const cached = indexCache.get(root);
    if (cached && cached.mtime === stat.mtimeMs) return cached.index;
    const index = JSON.parse(await fs.readFile(file, 'utf-8')) as IndexFile;
    indexCache.set(root, { mtime: stat.mtimeMs, index });
    return index;
  } catch {
    return null;
  }
}

/** 用场景路由里的 smartContext 模型做 embedding（OpenAI 兼容 /embeddings） */
async function embedBatch(texts: string[]): Promise<{ vectors: number[][]; model: string } | null> {
  const settings = await loadSettings();
  // 优先用独立 embedding 配置；未配置时回退到 smartContext 场景 provider
  const emb = (settings as unknown as { embedding?: { providerId?: string; model?: string } }).embedding;
  const sc = settings.scenarios.smartContext;
  const composite = sc?.defaultModelId ?? settings.fallbackModelId;
  const { providerId, modelId } = emb?.providerId
    ? { providerId: emb.providerId, modelId: emb.model ?? '' }
    : splitModelId(composite ?? '');
  if (!providerId) return null;
  const cfg = settings.providers.find((p) => p.id === providerId);
  if (!cfg || cfg.protocol === 'mock' || cfg.protocol === 'anthropic') return null;
  const provider = instantiateProvider(cfg) as unknown as {
    config: { baseURL: string; apiKey: string; extraHeaders?: Record<string, string> };
  };
  const base = provider.config.baseURL.replace(/\/$/, '');
  const embedModel =
    (emb?.model && emb.model) || cfg.modelsCache?.find((m) => /embed/i.test(m.id))?.id || 'text-embedding-3-small';
  try {
    const res = await fetch(`${base}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
        ...(cfg.extraHeaders ?? {})
      },
      body: JSON.stringify({ model: embedModel, input: texts }),
      signal: AbortSignal.timeout(60_000)
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data: Array<{ embedding: number[] }>; model?: string };
    return { vectors: data.data.map((d) => d.embedding), model: data.model ?? embedModel };
  } catch {
    return null;
  }
}

/** 建索引：全工程 md 分块（可选 embedding） */
export async function buildIndex(
  proj: ProjectProjection,
  onProgress?: (done: number, total: number) => void
): Promise<{ chunks: number; embedded: boolean; model: string }> {
  const categories: EntryCategory[] = [
    'chapters',
    'outline',
    'roles',
    'objects',
    'rules',
    'inspirations',
    'materials',
    'records'
  ];
  const chunks: Chunk[] = [];
  for (const cat of categories) {
    for (const entry of (proj.meta[cat] as Array<{ title: string; relativePath: string }>) ?? []) {
      let text = '';
      try {
        text = await fs.readFile(join(proj.rootPath, entry.relativePath), 'utf-8');
      } catch {
        continue;
      }
      for (const [i, piece] of chunkText(text).entries()) {
        chunks.push({
          id: `${entry.relativePath}#${i}`,
          relativePath: entry.relativePath,
          category: cat,
          title: entry.title,
          text: piece.text,
          line: piece.line
        });
      }
    }
  }

  // 尝试 embedding（分批 32）
  let embedded = false;
  let model = 'keyword-fallback';
  const BATCH = 32;
  for (let i = 0; i < chunks.length; i += BATCH) {
    const batch = chunks.slice(i, i + BATCH);
    const r = await embedBatch(batch.map((c) => c.text));
    if (!r) break;
    r.vectors.forEach((v, j) => (batch[j].vector = v));
    model = r.model;
    embedded = true;
    onProgress?.(Math.min(i + BATCH, chunks.length), chunks.length);
  }

  const index: IndexFile = {
    model,
    dim: chunks[0]?.vector?.length ?? 0,
    createdAt: Date.now(),
    chunks
  };
  const dir = join(proj.rootPath, '.xianyunnong', 'index');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(indexPath(proj.rootPath), JSON.stringify(index), 'utf-8');
  indexCache.delete(proj.rootPath); // 失效缓存，下次读取新文件
  return { chunks: chunks.length, embedded, model };
}

function cosine(a: number[], b: number[]): number {
  let dot = 0,
    na = 0,
    nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) + 1e-9);
}

/** 关键词降级打分（中文按二字组 + 英文按词） */
function keywordScore(query: string, text: string): number {
  const q = query.toLowerCase();
  const tokens = new Set<string>();
  for (const m of q.matchAll(/[a-z0-9_]{2,}/g)) tokens.add(m[0]);
  for (let i = 0; i < q.length - 1; i++) {
    const bg = q.slice(i, i + 2);
    if (/[\u4e00-\u9fa5]{2}/.test(bg)) tokens.add(bg);
  }
  const t = text.toLowerCase();
  let hit = 0;
  for (const tok of tokens) if (t.includes(tok)) hit += tok.length > 1 ? 2 : 1;
  return hit / Math.sqrt(t.length + 1);
}

export interface SearchHit {
  relativePath: string;
  title: string;
  category: string;
  line: number;
  score: number;
  snippet: string;
}

/** 语义检索：向量优先，无向量时关键词降级 */
/** 后台重建进行中的工程集合（防并发重建） */
const rebuilding = new Set<string>();

/** 触发后台重建（不阻塞调用方；完成后索引自动更新） */
export function scheduleRebuild(proj: ProjectProjection): void {
  const root = proj.rootPath;
  if (rebuilding.has(root)) return;
  rebuilding.add(root);
  void buildIndex(proj)
    .then(() => {
      indexCache.delete(root); // 强制下次读取最新文件
    })
    .catch(() => {})
    .finally(() => rebuilding.delete(root));
}

export async function semanticSearch(
  proj: ProjectProjection,
  query: string,
  topK = 8
): Promise<{ hits: SearchHit[]; mode: 'vector' | 'keyword' }> {
  const index = await loadIndex(proj.rootPath);
  // 索引过期（写文件后）→ 触发后台重建，本次仍用现有索引（不阻塞对话首 token）
  if (index?.stale) scheduleRebuild(proj);
  if (!index || index.chunks.length === 0) return { hits: [], mode: 'keyword' };

  let queryVec: number[] | null = null;
  if (index.dim > 0) {
    const r = await embedBatch([query]);
    if (r) queryVec = r.vectors[0];
  }

  const scored = index.chunks.map((c) => {
    const score =
      queryVec && c.vector ? cosine(queryVec, c.vector) : keywordScore(query, c.text);
    return { c, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const hits = scored.slice(0, topK).map(({ c, score }) => ({
    relativePath: c.relativePath,
    title: c.title,
    category: c.category,
    line: c.line,
    score,
    snippet: c.text.replace(/\n+/g, ' ').trim().slice(0, 240)
  }));
  return { hits, mode: queryVec ? 'vector' : 'keyword' };
}

/** RAG 注入：检索 topK → 拼成上下文块（Smart Context 双通道之一） */
export async function buildRagContext(proj: ProjectProjection, query: string, topK = 6): Promise<string> {
  const { hits, mode } = await semanticSearch(proj, query, topK);
  if (hits.length === 0) return '';
  return [
    `## 相关工程内容（${mode === 'vector' ? '语义' : '关键词'}检索）`,
    ...hits.map(
      (h, i) => `${i + 1}. 【${h.category}】${h.title}（${h.relativePath}:${h.line}）\n   ${h.snippet}`
    )
  ].join('\n');
}
