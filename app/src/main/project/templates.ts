import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import type { Entry } from '@xianyunnong/schema';
import { writeMeta, type ProjectProjection } from './service';

/**
 * 本地模板库
 * 模板源：resources/templates（basic/analysis × 六语言），已随应用打包
 */

const TEMPLATE_META_FILE = 'template.json';

const TEMPLATE_CATEGORIES = [
  'chapters',
  'outline',
  'roles',
  'objects',
  'rules',
  'inspirations',
  'materials',
  'records',
  'assets'
] as const;

interface TemplateEntry {
  title?: string;
  name?: string;
  relativePath?: string;
  summary?: string;
  isSmartContext?: boolean;
  smartContextPrompt?: string;
}

export interface TemplateInfo {
  id: string; // 形如 basic/zh
  kind: string; // basic | analysis
  lang: string; // de/en/es/ja/zh/zh-TW
  label: string;
}

function templatesRoot(): string {
  // 打包后：resources/templates；开发时：app/resources/templates
  const packaged = join(process.resourcesPath, 'templates');
  const dev = join(app.getAppPath(), 'resources', 'templates');
  return packaged;
}

async function pickRoot(): Promise<string | null> {
  for (const root of [templatesRoot(), join(app.getAppPath(), 'resources', 'templates')]) {
    const ok = await fs.stat(root).then((s) => s.isDirectory()).catch(() => false);
    if (ok) return root;
  }
  return null;
}

const KIND_LABELS: Record<string, string> = { basic: '基础工程', analysis: '分析工程（含智能上下文）' };
const LANG_LABELS: Record<string, string> = {
  zh: '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  de: 'Deutsch',
  es: 'Español'
};

export async function listTemplates(): Promise<TemplateInfo[]> {
  const root = await pickRoot();
  if (!root) return [];
  const out: TemplateInfo[] = [];
  for (const kind of await fs.readdir(root).catch(() => [])) {
    const kindDir = join(root, kind);
    const isDir = await fs.stat(kindDir).then((s) => s.isDirectory()).catch(() => false);
    if (!isDir) continue;
    for (const lang of await fs.readdir(kindDir).catch(() => [])) {
      const langDir = join(kindDir, lang);
      const hasMeta = await fs
        .stat(join(langDir, TEMPLATE_META_FILE))
        .then((s) => s.isFile())
        .catch(() => false);
      if (!hasMeta) continue;
      out.push({
        id: `${kind}/${lang}`,
        kind,
        lang,
        label: `${KIND_LABELS[kind] ?? kind} · ${LANG_LABELS[lang] ?? lang}`
      });
    }
  }
  return out;
}

/** 把模板内容复制进新工程，并按模板元数据登记条目 */
export async function applyTemplate(proj: ProjectProjection, templateId: string): Promise<{ files: number }> {
  const root = await pickRoot();
  if (!root) return { files: 0 };
  const src = join(root, templateId);
  const ok = await fs.stat(src).then((s) => s.isDirectory()).catch(() => false);
  if (!ok) return { files: 0 };

  let files = 0;
  const walk = async (dir: string, rel: string): Promise<void> => {
    for (const it of await fs.readdir(dir, { withFileTypes: true })) {
      const full = join(dir, it.name);
      const relPath = rel ? `${rel}/${it.name}` : it.name;
      if (it.isDirectory()) {
        await walk(full, relPath);
      } else if (it.isFile() && !relPath.endsWith(TEMPLATE_META_FILE)) {
        const dest = join(proj.rootPath, relPath);
        await fs.mkdir(join(dest, '..'), { recursive: true });
        await fs.copyFile(full, dest);
        files++;
      }
    }
  };
  await walk(src, '');

  const rawMeta = await fs.readFile(join(src, TEMPLATE_META_FILE), 'utf-8').catch(() => null);
  if (rawMeta) {
    const tpl = JSON.parse(rawMeta) as Record<string, unknown>;
    const now = Date.now();
    for (const category of TEMPLATE_CATEGORIES) {
      const list = Array.isArray(tpl[category]) ? (tpl[category] as TemplateEntry[]) : [];
      const entries = proj.meta[category] as Entry[];
      for (const item of list) {
        if (typeof item.relativePath !== 'string') continue;
        const rel = item.relativePath.replace(/\\/g, '/');
        if (entries.some((e) => e.relativePath === rel)) continue;
        const entry: Entry & { isSmartContext?: boolean; smartContextPrompt?: string } = {
          id: `${category}-${now}-${Math.random().toString(36).slice(2, 8)}`,
          title: item.title ?? item.name ?? rel.split('/').pop()?.replace(/\.md$/, '') ?? '未命名',
          relativePath: rel,
          createdAt: now,
          updatedAt: now,
          ...(category === 'chapters' ? { status: 'synopsis' as const } : {})
        };
        if (category === 'records' && item.isSmartContext) entry.isSmartContext = true;
        if (category === 'records' && item.smartContextPrompt) entry.smartContextPrompt = item.smartContextPrompt;
        if (category === 'chapters' && item.summary) entry.summary = item.summary;
        entries.push(entry);
        (proj.meta.fileTreeOrder[category] ??= []).push(rel);
        proj.meta.fileMeta[rel] = { createdAt: now, updatedAt: now };
      }
    }
    await writeMeta(proj.rootPath, proj.meta);
  }
  return { files };
}
