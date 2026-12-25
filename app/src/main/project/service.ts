import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import {
  PROJECT_META_FILE,
  PROJECT_DIRS,
  emptyProjectFile,
  type ProjectFile,
  type ProjectType,
  type Entry,
  type EntryCategory
} from '@xianyunnong/schema';
import { app } from 'electron';

/** 工程投影：渲染层持有的只读视图 */
export interface ProjectProjection {
  rootPath: string;
  meta: ProjectFile;
}

function normalizeRel(p: string): string {
  return p.replace(/\\/g, '/');
}

async function readMetaFile(rootPath: string): Promise<ProjectFile> {
  const raw = await fs.readFile(join(rootPath, PROJECT_META_FILE), 'utf-8');
  return JSON.parse(raw) as ProjectFile;
}

export async function writeMeta(rootPath: string, meta: ProjectFile): Promise<void> {
  const target = join(rootPath, PROJECT_META_FILE);
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf-8');
  await fs.rename(tmp, target);
}

export async function createProject(
  parentDir: string,
  name: string,
  projectType: ProjectType
): Promise<ProjectProjection> {
  const rootPath = join(parentDir, name);
  await fs.mkdir(rootPath, { recursive: true });
  for (const dir of PROJECT_DIRS) {
    await fs.mkdir(join(rootPath, dir), { recursive: true });
  }
  const meta = emptyProjectFile(name, projectType);
  await writeMeta(rootPath, meta);
  await registerRecent({ rootPath, meta });
  return { rootPath, meta };
}

export async function openProject(rootPath: string): Promise<ProjectProjection> {
  const stat = await fs.stat(rootPath).catch(() => null);
  if (!stat?.isDirectory()) throw new Error(`工程目录不存在: ${rootPath}`);
  const meta = await readMetaFile(rootPath);
  await registerRecent({ rootPath, meta });
  return { rootPath, meta };
}

/** 分类 → 条目列表（按 fileTreeOrder 排序，未登记条目按原顺序排最后） */
export function entriesOf(meta: ProjectFile, category: EntryCategory): Entry[] {
  const list = ((meta[category] as Entry[]) ?? []).slice();
  const order = meta.fileTreeOrder[category] ?? [];
  const rank = new Map(order.map((p, i) => [p, i]));
  list.sort((a, b) => (rank.get(a.relativePath) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.relativePath) ?? Number.MAX_SAFE_INTEGER));
  return list;
}

/** 拖拽排序：按渲染层提交的顺序重排分类内条目并持久化 */
export async function reorderEntries(
  proj: ProjectProjection,
  category: EntryCategory,
  orderedPaths: string[]
): Promise<void> {
  const list = proj.meta.fileTreeOrder[category] ?? [];
  const kept = orderedPaths.filter((p) => list.includes(p));
  const rest = list.filter((p) => !kept.includes(p));
  proj.meta.fileTreeOrder[category] = [...kept, ...rest];
  await writeMeta(proj.rootPath, proj.meta);
}

/** 新建条目：写 md 文件 + 登记元数据 */
export async function createEntry(
  proj: ProjectProjection,
  category: EntryCategory,
  title: string
): Promise<Entry> {
  const { rootPath, meta } = proj;
  const dir = category === 'assets' ? 'assets' : category;
  await fs.mkdir(join(rootPath, dir), { recursive: true });
  const safeName = title.replace(/[\\/:*?"<>|]/g, '_') || '未命名';
  let relativePath = `${dir}/${safeName}.md`;
  let n = 1;
  while (meta.fileMeta[relativePath] !== undefined) {
    relativePath = `${dir}/${safeName}-${n++}.md`;
  }
  const now = Date.now();
  const entry: Entry = {
    id: `${category}-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    relativePath,
    createdAt: now,
    updatedAt: now,
    ...(category === 'chapters' ? { status: 'synopsis' as const } : {})
  };
  const filePath = join(rootPath, relativePath);
  await fs.mkdir(dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `# ${title}\n`, 'utf-8');
  meta.fileMeta[relativePath] = { createdAt: now, updatedAt: now };
  (meta[category] as Entry[]).push(entry);
  (meta.fileTreeOrder[category] ??= []).push(relativePath);
  await writeMeta(rootPath, meta);
  return entry;
}

export async function deleteEntry(proj: ProjectProjection, relativePath: string): Promise<void> {
  const filePath = join(proj.rootPath, relativePath);
  await fs.rm(filePath, { force: true });
  // 从元数据中移除
  const norm = relativePath.replace(/\\/g, '/');
  delete proj.meta.fileMeta[norm];
  for (const key of ['chapters', 'outline', 'roles', 'objects', 'rules', 'inspirations', 'materials', 'records', 'assets'] as const) {
    const list = proj.meta[key] as Array<{ relativePath: string }> | undefined;
    if (Array.isArray(list)) {
      const idx = list.findIndex((e) => e.relativePath === norm);
      if (idx >= 0) list.splice(idx, 1);
    }
  }
  for (const [cat, paths] of Object.entries(proj.meta.fileTreeOrder)) {
    const idx = paths.indexOf(norm);
    if (idx >= 0) paths.splice(idx, 1);
  }
  await writeMeta(proj.rootPath, proj.meta);
}

export async function renameEntry(
  proj: ProjectProjection,
  oldPath: string,
  newTitle: string
): Promise<string> {
  const norm = oldPath.replace(/\\/g, '/');
  const dir = norm.split('/').slice(0, -1).join('/');
  const ext = norm.split('.').pop();
  const safeTitle = newTitle.replace(/[\\/:*?"<>|]/g, '_');
  const newPath = `${dir}/${safeTitle}.${ext}`;
  await fs.rename(join(proj.rootPath, norm), join(proj.rootPath, newPath));
  // 更新元数据
  const fm = proj.meta.fileMeta[norm];
  if (fm) {
    proj.meta.fileMeta[newPath] = fm;
    delete proj.meta.fileMeta[norm];
  }
  for (const key of ['chapters', 'outline', 'roles', 'objects', 'rules', 'inspirations', 'materials', 'records', 'assets'] as const) {
    const list = proj.meta[key] as Array<{ relativePath: string; title: string }> | undefined;
    if (Array.isArray(list)) {
      const entry = list.find((e) => e.relativePath === norm);
      if (entry) {
        entry.relativePath = newPath;
        entry.title = newTitle;
      }
    }
  }
  for (const [cat, paths] of Object.entries(proj.meta.fileTreeOrder)) {
    const idx = paths.indexOf(norm);
    if (idx >= 0) paths[idx] = newPath;
  }
  await writeMeta(proj.rootPath, proj.meta);
  return newPath;
}

export async function readEntryFile(proj: ProjectProjection, relativePath: string): Promise<string> {
  const { guardEntryPath } = await import('./path-guard');
  const filePath = guardEntryPath(proj.rootPath, relativePath);
  return fs.readFile(filePath, 'utf-8');
}

export async function writeEntryFile(
  proj: ProjectProjection,
  relativePath: string,
  content: string
): Promise<void> {
  const { guardEntryPath } = await import('./path-guard');
  const filePath = guardEntryPath(proj.rootPath, relativePath);
  await fs.mkdir(dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, content, 'utf-8');
  const now = Date.now();
  const fm = proj.meta.fileMeta[normalizeRel(relativePath)];
  if (fm) fm.updatedAt = now;
  await writeMeta(proj.rootPath, proj.meta);
  // 自动版本快照（失败静默——版本管理不阻塞写作）
  const { snapshotProject } = await import('../versioning/service');
  await snapshotProject(proj.rootPath, `编辑 ${relativePath}`).catch(() => {});
  // 索引保鲜：标记索引过期，下次检索/对话自动重建
  await import('../knowledge/index')
    .then(({ markIndexStale }) => markIndexStale(proj.rootPath))
    .catch(() => {});
}

// ---- 最近工程登记（%APPDATA%/xianyunnong/projects.json）----

interface Registry {
  projects: Array<{
    id: string;
    name: string;
    path: string;
    projectType: ProjectType;
    createdAt: number;
    lastOpenedAt: number;
  }>;
}

async function registryPath(): Promise<string> {
  const dir = join(app.getPath('userData'));
  await fs.mkdir(dir, { recursive: true });
  return join(dir, 'projects.json');
}

async function readRegistry(): Promise<Registry> {
  try {
    return JSON.parse(await fs.readFile(await registryPath(), 'utf-8')) as Registry;
  } catch {
    return { projects: [] };
  }
}

async function registerRecent(p: { rootPath: string; meta: ProjectFile }): Promise<void> {
  const file = await registryPath();
  const reg = await readRegistry();
  const now = Date.now();
  const existing = reg.projects.find((x) => x.path === p.rootPath);
  if (existing) {
    existing.lastOpenedAt = now;
    existing.name = p.meta.name;
  } else {
    reg.projects.push({
      id: String(now),
      name: p.meta.name,
      path: p.rootPath,
      projectType: p.meta.projectType,
      createdAt: now,
      lastOpenedAt: now
    });
  }
  reg.projects.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  await fs.writeFile(file, JSON.stringify(reg, null, 2), 'utf-8');
}

export async function listRecentProjects(): Promise<Registry['projects']> {
  return (await readRegistry()).projects;
}

export async function removeRecentProject(path: string): Promise<void> {
  const file = await registryPath();
  const reg = await readRegistry();
  reg.projects = reg.projects.filter((x) => x.path !== path);
  await fs.writeFile(file, JSON.stringify(reg, null, 2), 'utf-8');
}
