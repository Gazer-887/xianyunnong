import type { SessionFile } from './session-store';
import { saveSession } from './session-store';
import { resolveScenarioModel } from '../llm/service';

/**
 * 上下文压缩续接
 * 阈值：soft=78%×ctx / hard=86%，summary/summaryResponse 双消息，明文归档三件套
 * 纤云弄简化版：字符数阈值触发，summary 场景模型压缩，原文 md 归档（Obsidian 可读）
 */

const SOFT_LIMIT_CHARS = 48_000;
const MIN_MESSAGES = 10;

/** 判定 + 执行压缩；返回是否发生了压缩 */
export async function compactIfNeeded(
  projectRoot: string,
  session: SessionFile
): Promise<boolean> {
  const totalChars = session.messages.reduce((n, m) => n + m.content.length, 0);
  if (totalChars < SOFT_LIMIT_CHARS || session.messages.length < MIN_MESSAGES) return false;

  // 保留最近 6 条，其余压缩
  const keepCount = 6;
  const toArchive = session.messages.slice(0, session.messages.length - keepCount);
  const kept = session.messages.slice(-keepCount);
  if (toArchive.length < 2) return false;

  const transcript = toArchive
    .map((m) => `${m.role === 'user' ? '作者' : '智能体'}：${m.content}`)
    .join('\n\n');

  let summaryText = '';
  try {
    const resolved = await resolveScenarioModel('summary');
    if (resolved) {
      for await (const event of resolved.provider.chat({
        model: resolved.modelId,
        messages: [
          {
            role: 'system',
            content:
              '你是创作会话的摘要助手。把作者与智能体的对话压缩为续接摘要：保留已达成的决定、写作方向、涉及的角色与剧情点、未完成事项。语言简洁，300 字以内。'
          },
          { role: 'user', content: transcript.slice(0, 80_000) }
        ],
        temperature: resolved.scenarioConfig?.temperature ?? 0.3
      })) {
        if (event.type === 'text-delta') summaryText += event.delta;
      }
    }
  } catch {
    /* 摘要失败则退化为截断式摘要 */
  }
  if (!summaryText.trim()) {
    summaryText = transcript.slice(-3000);
  }

  // 原文归档（明文 md）
  const archiveDir = `${projectRoot}/.xianyunnong/sessions/archive`;
  const { promises: fs } = await import('fs');
  const { join } = await import('path');
  await fs.mkdir(archiveDir, { recursive: true });
  const archiveName = `${session.id}-${Date.now()}.md`;
  await fs.writeFile(
    join(archiveDir, archiveName),
    `# 会话归档 · ${session.title}\n\n> 压缩时间：${new Date().toLocaleString()}｜原文条数：${toArchive.length}\n\n${transcript}`,
    'utf-8'
  );

  // 重建消息：摘要 assistant 消息（续接标记）+ 保留尾部
  const summaryMsg = {
    id: `summary-${Date.now()}`,
    role: 'assistant' as const,
    content: `[会话压缩] 以下是此前对话的续接摘要（原文已归档至 .xianyunnong/sessions/archive/${archiveName}）：\n\n${summaryText}`,
    timestamp: Date.now()
  };
  session.messages = [summaryMsg, ...kept];
  await saveSession(projectRoot, session);
  return true;
}
