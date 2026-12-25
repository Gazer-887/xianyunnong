import { resolve, sep, isAbsolute } from 'path';

/**
 * 工程内路径守卫（IPC 层与 agent 层共用）
 * 规则：解析后必须仍在工程根内；禁止绝对路径与 `..` 逃逸
 */
export function resolveInsideProject(rootPath: string, relativePath: string): string {
  if (isAbsolute(relativePath)) throw new Error(`不允许绝对路径：${relativePath}`);
  const root = resolve(rootPath);
  const target = resolve(root, relativePath);
  if (target !== root && !target.startsWith(root + sep)) {
    throw new Error(`路径越界：${relativePath}`);
  }
  return target;
}

/** 工程内 md 条目路径守卫（八目录白名单） */
const ALLOWED_DIRS = [
  'chapters',
  'outline',
  'roles',
  'objects',
  'rules',
  'inspirations',
  'materials',
  'records',
  'assets'
];

export function guardEntryPath(rootPath: string, relativePath: string): string {
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.includes('..')) throw new Error(`路径越界：${relativePath}`);
  const top = norm.split('/')[0];
  if (!ALLOWED_DIRS.includes(top)) {
    throw new Error(`只允许访问工程分类目录（${ALLOWED_DIRS.join('/')}）：${relativePath}`);
  }
  return resolveInsideProject(rootPath, norm);
}
