import { promises as fs } from 'fs';
import { join } from 'path';
import type { ProjectProjection } from '../project/service';
import { entriesOf } from '../project/service';
import { writeMetaFile } from '../project/persist';
import { resolveScenarioModel } from '../llm/service';

/**
 * Smart Context：全局压缩知识提炼
 *
 * 机制：record 带 isSmartContext + smartContextPrompt → 提炼结果写入该 md → 写作时注入
 * 纤云弄实现：同一数据形态（开放格式），提炼走 smartContext/summary 场景模型，
 * 与 RAG 构成双通道注入：SC 管全局压缩知识，RAG 管精确定位片段
 */

export const DEFAULT_SC_PROCESS_PROMPT = `请把本作品的长期记忆整理成一份便于续写时参考的上下文，包含以下四块内容：

1. 文风与基调：叙述视角、语言习惯、节奏与情绪氛围；
2. 人物档案：主要人物的性格、目标、说话习惯、过往经历与彼此关系，标注其在故事进程中的成长与转变；
3. 世界设定：故事类型、时代与地点、需要始终遵守的核心规则；
4. 剧情进展：主线与支线的推进情况、已发生的重要事件与尚未回收的伏笔，按章节顺序梳理。

写作要求：信息尽量覆盖完整，表述精炼直白，方便后续写作时直接引用。`;

/** 确保工程有一个智能上下文容器（records/ 下） */
export async function ensureSmartContextEntry(proj: ProjectProjection): Promise<{ relativePath: string; prompt: string }> {
  const records = proj.meta.records as Array<{
    title: string;
    relativePath: string;
    isSmartContext?: boolean;
    smartContextPrompt?: string;
  }>;
  const existing = records.find((r) => r.isSmartContext);
  if (existing) {
    return { relativePath: existing.relativePath, prompt: existing.smartContextPrompt ?? DEFAULT_SC_PROCESS_PROMPT };
  }
  const rel = 'records/智能上下文-综合提炼小说信息.md';
  const now = Date.now();
  await fs.mkdir(join(proj.rootPath, 'records'), { recursive: true });
  await fs.writeFile(join(proj.rootPath, rel), '', 'utf-8');
  records.push({
    id: `sc-${now}`,
    title: '智能上下文-综合提炼小说信息',
    relativePath: rel,
    isSmartContext: true,
    smartContextPrompt: DEFAULT_SC_PROCESS_PROMPT
  } as never);
  proj.meta.fileMeta[rel] = { createdAt: now, updatedAt: now };
  (proj.meta.fileTreeOrder['records'] ??= []).push(rel);
  await writeMetaFile(proj.rootPath, proj.meta);
  return { relativePath: rel, prompt: DEFAULT_SC_PROCESS_PROMPT };
}

/** 执行提炼：读全工程 → 场景模型按 prompt 提炼 → 写回容器 md */
export async function generateSmartContext(
  proj: ProjectProjection,
  onDelta?: (delta: string) => void
): Promise<{ relativePath: string; chars: number }> {
  const { relativePath, prompt } = await ensureSmartContextEntry(proj);

  // 收集工程内容（章节全文 + 大纲/角色/设定摘要）
  const gather = async (category: 'chapters' | 'outline' | 'roles' | 'objects' | 'rules', limit: number) => {
    const list = entriesOf(proj.meta, category);
    const parts: string[] = [];
    let budget = limit;
    for (const e of list) {
      if (budget <= 0) break;
      const text = await fs.readFile(join(proj.rootPath, e.relativePath), 'utf-8').catch(() => '');
      const slice = text.slice(0, budget);
      budget -= slice.length;
      parts.push(`### ${e.title}\n${slice}`);
    }
    return parts.join('\n\n');
  };

  const chapters = await gather('chapters', 60_000);
  const outline = await gather('outline', 10_000);
  const roles = await gather('roles', 10_000);
  const objects = await gather('objects', 10_000);
  const rules = await gather('rules', 4_000);

  const resolved = await resolveScenarioModel('smartContext');
  if (!resolved) throw new Error('未配置智能上下文场景模型');

  let result = '';
  for await (const event of resolved.provider.chat({
    model: resolved.modelId,
    messages: [
      {
        role: 'system',
        content: `你是小说创作的知识提炼助手。按给定要求对项目内容做综合提炼，输出 Markdown 格式的智能上下文文档。\n\n提炼要求：\n${prompt}`
      },
      {
        role: 'user',
        content: [
          `项目：${proj.meta.name}`,
          rules && `## 规则\n${rules}`,
          outline && `## 大纲\n${outline}`,
          roles && `## 角色\n${roles}`,
          objects && `## 设定\n${objects}`,
          chapters && `## 章节正文\n${chapters}`
        ]
          .filter(Boolean)
          .join('\n\n')
      }
    ],
    temperature: resolved.scenarioConfig?.temperature ?? 0.3,
    maxTokens: 4096
  })) {
    if (event.type === 'text-delta') {
      result += event.delta;
      onDelta?.(event.delta);
    } else if (event.type === 'error') {
      throw new Error(event.error);
    }
  }

  if (!result.trim()) throw new Error('提炼结果为空');
  await fs.writeFile(join(proj.rootPath, relativePath), `# 智能上下文\n\n${result}`, 'utf-8');
  const fm = proj.meta.fileMeta[relativePath];
  if (fm) fm.updatedAt = Date.now();
  await writeMetaFile(proj.rootPath, proj.meta);
  return { relativePath, chars: result.length };
}

/** 读取当前智能上下文内容（供 agent 上下文注入） */
export async function readSmartContext(proj: ProjectProjection): Promise<string> {
  const records = proj.meta.records as Array<{ relativePath: string; isSmartContext?: boolean }>;
  const sc = records.find((r) => r.isSmartContext);
  if (!sc) return '';
  const text = await fs.readFile(join(proj.rootPath, sc.relativePath), 'utf-8').catch(() => '');
  return text.trim() ? text.slice(0, 8000) : '';
}
