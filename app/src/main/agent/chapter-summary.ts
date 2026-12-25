import { promises as fs } from 'fs';
import { join } from 'path';
import type { ProjectProjection } from '../project/service';
import { writeMetaFile } from '../project/persist';
import { resolveScenarioModel } from '../llm/service';

/**
 * 章节摘要生成
 * 走 summary 场景模型；结果写入章节条目 summary 字段 + 可选 records/ 归档
 */
export async function generateChapterSummary(
  proj: ProjectProjection,
  relativePath: string,
  onDelta?: (d: string) => void
): Promise<{ summary: string; chars: number }> {
  const text = await fs.readFile(join(proj.rootPath, relativePath), 'utf-8').catch(() => '');
  if (!text.trim()) throw new Error('章节内容为空，无法生成摘要');

  const resolved = await resolveScenarioModel('summary');
  if (!resolved) throw new Error('未配置摘要场景模型');

  let out = '';
  for await (const event of resolved.provider.chat({
    model: resolved.modelId,
    messages: [
      {
        role: 'system',
        content:
          '你是小说章节摘要助手。为给定章节写一段 150 字以内的摘要，覆盖：本章关键事件、人物状态变化、推进的主线/伏笔。语言简洁客观，不加评价。'
      },
      { role: 'user', content: text.slice(0, 40_000) }
    ],
    temperature: resolved.scenarioConfig?.temperature ?? 0.2,
    maxTokens: 800
  })) {
    if (event.type === 'text-delta') {
      out += event.delta;
      onDelta?.(event.delta);
    } else if (event.type === 'error') {
      throw new Error(event.error);
    }
  }
  const summary = out.trim();
  if (!summary) throw new Error('摘要生成结果为空');

  // 写入章节条目的 summary 字段
  const chapters = proj.meta.chapters as Array<{ relativePath: string; summary?: string }>;
  const entry = chapters.find((c) => c.relativePath === relativePath);
  if (entry) {
    entry.summary = summary;
    await writeMetaFile(proj.rootPath, proj.meta);
  }
  return { summary, chars: summary.length };
}
