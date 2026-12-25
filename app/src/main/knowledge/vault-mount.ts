import { promises as fs } from 'fs';
import { join, basename } from 'path';
import { app } from 'electron';

/**
 * Obsidian vault 原位挂载
 *
 * 与「一键建工程迁移」的区别：迁移是复制进工程；挂载是**运行期只读索引**，
 * agent 可直接检索 vault 里的任意笔记作为写作参考，不复制、不污染 vault。
 * 索引落在应用数据目录（%APPDATA%/xianyunnong/vault-index/），vault 侧零写入。
 */

export interface VaultMount {
  path: string;
  name: string;
  enabled: boolean;
}

interface VaultChunk {
  vault: string;
  relativePath: string;
  text: string;
}

interface VaultIndex {
  createdAt: number;
  chunks: VaultChunk[];
}

const vaultIndexDir = () => join(app.getPath('userData'), 'vault-index');

async function configPath(): Promise<string> {
  const dir = app.getPath('userData');
  await fs.mkdir(dir, { recursive: true });
  return join(dir, 'vaults.json');
}

export async function listVaults(): Promise<VaultMount[]> {
  try {
    const raw = JSON.parse(await fs.readFile(await configPath(), 'utf-8')) as { vaults?: VaultMount[] };
    return raw.vaults ?? [];
  } catch {
    return [];
  }
}

export async function saveVaults(vaults: VaultMount[]): Promise<void> {
  await fs.writeFile(await configPath(), JSON.stringify({ vaults }, null, 2), 'utf-8');
}

function indexFile(vaultPath: string): string {
  const safe = Buffer.from(vaultPath).toString('base64url').slice(0, 60);
  return join(vaultIndexDir(), `${safe}.json`);
}

const CHUNK = 900;
const MAX_FILES = 3000;

/** 索引一个 vault（只读遍历 md，跳过隐藏目录与 .obsidian） */
export async function indexVault(mount: VaultMount): Promise<{ files: number; chunks: number }> {
  const chunks: VaultChunk[] = [];
  let files = 0;

  const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
    if (files >= MAX_FILES) return;
    const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const it of items) {
      if (files >= MAX_FILES) return;
      if (it.name.startsWith('.') || it.name === 'node_modules') continue;
      const full = join(dir, it.name);
      const relPath = rel ? `${rel}/${it.name}` : it.name;
      if (it.isDirectory()) {
        if (depth < 6) await walk(full, relPath, depth + 1);
      } else if (it.isFile() && it.name.endsWith('.md')) {
        const text = await fs.readFile(full, 'utf-8').catch(() => '');
        if (!text.trim()) continue;
        files++;
        // 分块
        for (let i = 0; i < text.length; i += CHUNK - 100) {
          chunks.push({ vault: mount.name, relativePath: relPath, text: text.slice(i, i + CHUNK) });
        }
      }
    }
  };

  await walk(mount.path, '', 0);
  await fs.mkdir(vaultIndexDir(), { recursive: true });
  const idx: VaultIndex = { createdAt: Date.now(), chunks };
  await fs.writeFile(indexFile(mount.path), JSON.stringify(idx), 'utf-8');
  return { files, chunks: chunks.length };
}

export async function indexAllVaults(): Promise<Array<{ name: string; files: number; chunks: number }>> {
  const vaults = (await listVaults()).filter((v) => v.enabled);
  const out = [];
  for (const v of vaults) {
    try {
      const r = await indexVault(v);
      out.push({ name: v.name, ...r });
    } catch {
      out.push({ name: v.name, files: 0, chunks: 0 });
    }
  }
  return out;
}

async function loadVaultIndex(vaultPath: string): Promise<VaultIndex | null> {
  try {
    return JSON.parse(await fs.readFile(indexFile(vaultPath), 'utf-8')) as VaultIndex;
  } catch {
    return null;
  }
}

/** 关键词打分（中文二字组 + 英文词；vault 检索不走 embedding，零成本） */
function score(query: string, text: string): number {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  const tokens = new Set<string>();
  for (const m of q.matchAll(/[a-z0-9_]{2,}/g)) tokens.add(m[0]);
  for (let i = 0; i < q.length - 1; i++) {
    const bg = q.slice(i, i + 2);
    if (/[\u4e00-\u9fa5]{2}/.test(bg)) tokens.add(bg);
  }
  let hit = 0;
  for (const tok of tokens) if (t.includes(tok)) hit += 2;
  return hit / Math.sqrt(t.length + 1);
}

export interface VaultHit {
  vault: string;
  relativePath: string;
  score: number;
  snippet: string;
}

/** 原位检索（跨全部挂载 vault） */
export async function searchVaults(query: string, topK = 8): Promise<VaultHit[]> {
  const vaults = (await listVaults()).filter((v) => v.enabled);
  const all: VaultHit[] = [];
  for (const v of vaults) {
    const idx = await loadVaultIndex(v.path);
    if (!idx) continue;
    for (const c of idx.chunks) {
      const s = score(query, c.text);
      if (s > 0) {
        all.push({
          vault: c.vault,
          relativePath: c.relativePath,
          score: s,
          snippet: c.text.replace(/\n+/g, ' ').trim().slice(0, 220)
        });
      }
    }
  }
  all.sort((a, b) => b.score - a.score);
  // 同文件去重（保留最高分）
  const seen = new Set<string>();
  const out: VaultHit[] = [];
  for (const h of all) {
    const key = `${h.vault}:${h.relativePath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
    if (out.length >= topK) break;
  }
  return out;
}

/** 读取 vault 内单个笔记（只读，路径守卫防逃逸） */
export async function readVaultNote(vaultName: string, relativePath: string): Promise<string> {
  const vaults = await listVaults();
  const v = vaults.find((x) => x.name === vaultName);
  if (!v) throw new Error(`未挂载的 vault：${vaultName}`);
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.includes('..')) throw new Error('路径越界');
  return fs.readFile(join(v.path, norm), 'utf-8');
}

export function vaultLabel(path: string): string {
  return basename(path) || path;
}
