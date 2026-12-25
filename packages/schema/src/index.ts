/**
 * 纤云弄 · 工程格式 Schema（开放格式 v1）
 *
 * 设计原则：
 * - 目录即工程，md 明文可碰（Obsidian 等外部工具直接可用）
 * - 元数据与内容分离：xianyunnong.json 只登记索引，正文全在 md 文件
 * - 分类目录固定：chapters/roles/objects/rules/outline/inspirations/materials/records/assets
 */

export const SCHEMA_VERSION = 1 as const;

export type ProjectType = 'novel' | 'script';

/** 工程条目：一个 md 文件在元数据中的登记 */
export interface Entry {
  id: string;
  title: string;
  /** 相对工程根的路径，正斜杠分隔（跨平台稳定） */
  relativePath: string;
  createdAt: number;
  updatedAt: number;
  /** 梗概/摘要（章节两种状态：正文/梗概） */
  summary?: string;
  /** 章节状态：draft=草稿正文，synopsis=梗概 */
  status?: 'draft' | 'synopsis';
}

/** 智能上下文记录（isSmartContext + smartContextPrompt，提炼结果写回 md） */
export interface RecordEntry extends Entry {
  isSmartContext?: boolean;
  smartContextPrompt?: string;
}

export interface FileMeta {
  createdAt: number;
  updatedAt: number;
}

/** 工程元数据文件（工程根/xianyunnong.json） */
export interface ProjectFile {
  schemaVersion: typeof SCHEMA_VERSION;
  name: string;
  projectType: ProjectType;
  chapters: Entry[];
  outline: Entry[];
  roles: Entry[];
  objects: Entry[];
  rules: Entry[];
  inspirations: Entry[];
  materials: Entry[];
  records: RecordEntry[];
  /** 附件/图片等二进制资源登记 */
  assets: Entry[];
  fileMeta: Record<string, FileMeta>;
  /** 分类 → 有序 relativePath 列表（文件树排序） */
  fileTreeOrder: Record<string, string[]>;
  /** 分组名 → relativePath 列表（文件分组 / 快捷跳转 / 过滤显示） */
  fileGroups: Record<string, string[]>;
}

/** 元数据文件名（新工程） */
export const PROJECT_META_FILE = 'xianyunnong.json';

/** 工程标准目录结构 */
export const PROJECT_DIRS = [
  'chapters',
  'outline',
  'roles',
  'objects',
  'rules',
  'inspirations',
  'materials',
  'records'
] as const;

export type EntryCategory = Exclude<keyof ProjectFile, 'schemaVersion' | 'name' | 'projectType' | 'fileMeta' | 'fileTreeOrder' | 'fileGroups'>;

/** 分类 → 中文显示名（UI 用，i18n 键在渲染层另行组织） */
export const CATEGORY_LABELS: Record<EntryCategory, string> = {
  chapters: '章节',
  outline: '大纲',
  roles: '角色',
  objects: '设定',
  rules: '规则',
  inspirations: '灵感',
  materials: '素材',
  records: '记录',
  assets: '附件'
};

/** 最近工程列表条目（应用级配置存 %APPDATA%/xianyunnong/projects.json） */
export interface RecentProject {
  id: string;
  name: string;
  path: string;
  projectType: ProjectType;
  createdAt: number;
  lastOpenedAt: number;
}

export function emptyProjectFile(name: string, projectType: ProjectType = 'novel'): ProjectFile {
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    projectType,
    chapters: [],
    outline: [],
    roles: [],
    objects: [],
    rules: [],
    inspirations: [],
    materials: [],
    records: [],
    assets: [],
    fileMeta: {},
    fileTreeOrder: {},
    fileGroups: {}
  };
}
