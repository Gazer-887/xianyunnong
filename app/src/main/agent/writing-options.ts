import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';

/**
 * 写作选项（上下文注入开关）
 * 存储在 %APPDATA%/xianyunnong/writing-options.json
 */

export interface WritingOptions {
  /** 注入规则（rules/）到系统提示词 */
  injectRules: boolean;
  /** 注入大纲（outline/） */
  injectOutline: boolean;
  /** 注入角色（roles/） */
  injectRoles: boolean;
  /** 注入设定（objects/） */
  injectObjects: boolean;
  /** 注入最近章节节选 */
  injectRecentChapters: boolean;
  /** 注入 Smart Context */
  injectSmartContext: boolean;
  /** 注入 RAG 检索结果 */
  injectRag: boolean;
  /** 注入 vault 笔记 */
  injectVault: boolean;
  /** 智能插入：允许 AI 直接把续写内容写入文件（关=仅给建议） */
  smartInsert: boolean;
  /** 智能修改：允许 AI 直接修改章节内容（关=仅给修改建议） */
  smartModify: boolean;
}

export const DEFAULT_WRITING_OPTIONS: WritingOptions = {
  injectRules: true,
  injectOutline: true,
  injectRoles: true,
  injectObjects: true,
  injectRecentChapters: true,
  injectSmartContext: true,
  injectRag: true,
  injectVault: true,
  smartInsert: true,
  smartModify: true
};

function optionsPath(): string {
  return join(app.getPath('userData'), 'writing-options.json');
}

export async function loadWritingOptions(): Promise<WritingOptions> {
  try {
    const raw = JSON.parse(await fs.readFile(optionsPath(), 'utf-8')) as Partial<WritingOptions>;
    return { ...DEFAULT_WRITING_OPTIONS, ...raw };
  } catch {
    return { ...DEFAULT_WRITING_OPTIONS };
  }
}

export async function saveWritingOptions(options: WritingOptions): Promise<void> {
  await fs.writeFile(optionsPath(), JSON.stringify(options, null, 2), 'utf-8');
}
