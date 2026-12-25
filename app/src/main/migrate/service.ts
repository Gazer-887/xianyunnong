import { promises as fs } from 'fs';
import { join, basename } from 'path';
import { createProject, type ProjectProjection } from '../project/service';
import { writeMetaFile } from '../project/persist';
import type { ProjectFile, Entry } from '@xianyunnong/schema';

/** 通用：向工程某分类写入一个 md 条目（文件 + 元数据） */
async function putEntry(
  proj: ProjectProjection,
  category: keyof ProjectFile,
  title: string,
  content: string,
  relativePath?: string
): Promise<Entry> {
  const safeTitle = title.replace(/[\\/:*?"<>|#]/g, '_').trim() || '未命名';
  const rel = relativePath ?? `${category === 'chapters' ? 'chapters' : category}/${safeTitle}.md`;
  const now = Date.now();
  await fs.mkdir(join(proj.rootPath, rel, '..'), { recursive: true });
  await fs.writeFile(join(proj.rootPath, rel), content, 'utf-8');
  const entry: Entry = {
    id: `${category}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title: safeTitle,
    relativePath: rel.replace(/\\/g, '/'),
    createdAt: now,
    updatedAt: now,
    ...(category === 'chapters' ? { status: 'synopsis' as const } : {})
  };
  proj.meta.fileMeta[entry.relativePath] = { createdAt: now, updatedAt: now };
  (proj.meta[category] as Entry[]).push(entry);
  (proj.meta.fileTreeOrder[String(category)] ??= []).push(entry.relativePath);
  return entry;
}

// ---------- SillyTavern 导出包 ----------

interface STCharaCard {
  spec?: string;
  data?: Partial<{
    name: string;
    description: string;
    personality: string;
    scenario: string;
    first_mes: string;
    mes_example: string;
  }>;
  name?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  mes_example?: string;
}

interface STWorldBook {
  name?: string;
  entries?: Record<string, { comment?: string; content?: string; key?: string[] }>;
}

/** 迁移源 2：SillyTavern 导出包（01_角色卡 → roles；02_世界书 → objects；03_人设 → materials） */
export async function migrateFromSillyTavern(stPath: string, parentDir: string, name?: string): Promise<{ proj: ProjectProjection; stats: Record<string, number> }> {
  const proj = await createProject(parentDir, name ?? basename(stPath), 'novel');
  const stats = { roles: 0, worldbook: 0, personas: 0, skipped: 0 };
  const dirs = await fs.readdir(stPath).catch(() => []);

  for (const dir of dirs) {
    const full = join(stPath, dir);
    const isDir = await fs.stat(full).then((s) => s.isDirectory()).catch(() => false);
    if (!isDir) continue;

    if (dir.startsWith('01')) {
      // 角色卡：chara_card_v3 JSON → roles/
      const files = (await fs.readdir(full)).filter((f) => f.endsWith('.json') && !f.startsWith('_'));
      for (const f of files) {
        try {
          const card = JSON.parse(await fs.readFile(join(full, f), 'utf-8')) as STCharaCard;
          const d: Partial<NonNullable<STCharaCard['data']>> = { ...(card as unknown as Partial<STCharaCard['data']>), ...(card.data ?? {}) };
          const nameC = d.name ?? basename(f, '.json');
          const md = [
            `# ${nameC}`,
            d.description ?? '',
            d.personality ? `\n## 性格\n${d.personality}` : '',
            d.scenario ? `\n## 场景\n${d.scenario}` : '',
            d.first_mes ? `\n## 开场白\n${d.first_mes}` : '',
            d.mes_example ? `\n## 对话示例\n${d.mes_example}` : ''
          ].join('\n');
          await putEntry(proj, 'roles', nameC, md);
          stats.roles++;
          // 立绘 → assets/
          const png = join(full, f.replace(/\.json$/, '.png'));
          await fs.mkdir(join(proj.rootPath, 'assets', 'images'), { recursive: true }).catch(() => {});
          await fs.copyFile(png, join(proj.rootPath, 'assets', 'images', `${nameC}.png`)).catch(() => {});
        } catch {
          stats.skipped++;
        }
      }
    } else if (dir.startsWith('02')) {
      // 世界书：entries → objects/
      const files = (await fs.readdir(full)).filter((f) => f.endsWith('.json'));
      for (const f of files) {
        try {
          const book = JSON.parse(await fs.readFile(join(full, f), 'utf-8')) as STWorldBook;
          const entries = book.entries ?? {};
          for (const [, e] of Object.entries(entries)) {
            const title = e.comment || (e.key?.[0] ?? '世界书条目');
            const md = `# ${title}\n\n${e.content ?? ''}${e.key?.length ? `\n\n触发词：${e.key.join('、')}` : ''}`;
            await putEntry(proj, 'objects', title, md);
            stats.worldbook++;
          }
        } catch {
          stats.skipped++;
        }
      }
    } else if (dir.startsWith('03') || dir.startsWith('04')) {
      // 人设/预设 md → materials/
      const files = (await fs.readdir(full)).filter((f) => f.endsWith('.md'));
      for (const f of files) {
        const content = await fs.readFile(join(full, f), 'utf-8').catch(() => '');
        await putEntry(proj, 'materials', basename(f, '.md'), content);
        stats.personas++;
      }
    }
  }
  await writeMetaFile(proj.rootPath, proj.meta);
  return { proj, stats };
}

// ---------- Obsidian vault ----------

/** vault 目录名 → 工程分类映射（约定：大纲/章节/规则/灵感/角色） */
const VAULT_DIR_MAP: Array<[RegExp, keyof ProjectFile]> = [
  [/^大纲/, 'outline'],
  [/^章节|^正文/, 'chapters'],
  [/^规则|^设定集/, 'rules'],
  [/^灵感/, 'inspirations'],
  [/^素材/, 'materials'],
  [/^角色|^人物/, 'roles'],
  [/^设定/, 'objects']
];

/** 迁移源 1：Obsidian vault（按目录约定扫描 md，递归两层） */
export async function migrateFromVault(vaultPath: string, parentDir: string, name?: string): Promise<{ proj: ProjectProjection; stats: Record<string, number> }> {
  const proj = await createProject(parentDir, name ?? basename(vaultPath), 'novel');
  const stats = { imported: 0, skipped: 0 };
  const topDirs = await fs.readdir(vaultPath, { withFileTypes: true }).catch(() => []);

  for (const dirent of topDirs) {
    if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
    const mapped = VAULT_DIR_MAP.find(([re]) => re.test(dirent.name));
    if (!mapped) continue;
    const [, category] = mapped;
    // 递归两层收集 md
    const collect = async (dir: string, depth: number): Promise<string[]> => {
      const items = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      const out: string[] = [];
      for (const it of items) {
        const full = join(dir, it.name);
        if (it.isDirectory() && depth < 2) out.push(...(await collect(full, depth + 1)));
        else if (it.isFile() && it.name.endsWith('.md') && !it.name.startsWith('_')) out.push(full);
      }
      return out;
    };
    const mds = await collect(join(vaultPath, dirent.name), 0);
    for (const mdPath of mds) {
      const content = await fs.readFile(mdPath, 'utf-8').catch(() => '');
      if (!content.trim()) continue;
      const relUnder = mdPath.slice(vaultPath.length + 1).replace(/\\/g, '/');
      await putEntry(proj, category, basename(mdPath, '.md'), content, `${String(category)}/${relUnder}`);
      stats.imported++;
    }
  }
  await writeMetaFile(proj.rootPath, proj.meta);
  return { proj, stats };
}
