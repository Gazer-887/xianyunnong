import { promises as fs } from 'fs';
import { join } from 'path';
import type { ChatMessage } from '../llm/types';

/**
 * 会话存储：工程根/.xianyunnong/sessions/{sessionId}.json
 * 隐藏目录形态——Obsidian 等外部工具不碍眼，仍属「目录即工程」
 */

export interface SessionFile {
  id: string;
  title: string;
  /** department: 编辑部主会话；secretary: 秘书部 */
  department: 'editorial' | 'secretary';
  messages: StoredMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface StoredMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  model?: string;
  usage?: { promptTokens: number; completionTokens: number };
  timestamp: number;
  /** 被中止/出错时标注 */
  truncated?: boolean;
}

function sessionsDir(projectRoot: string): string {
  return join(projectRoot, '.xianyunnong', 'sessions');
}

export async function listSessions(projectRoot: string): Promise<SessionFile[]> {
  const dir = sessionsDir(projectRoot);
  try {
    const files = await fs.readdir(dir);
    const sessions: SessionFile[] = [];
    for (const f of files.filter((x) => x.endsWith('.json'))) {
      try {
        sessions.push(JSON.parse(await fs.readFile(join(dir, f), 'utf-8')));
      } catch {
        /* 跳过损坏会话文件 */
      }
    }
    return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function loadSession(projectRoot: string, sessionId: string): Promise<SessionFile | null> {
  try {
    return JSON.parse(await fs.readFile(join(sessionsDir(projectRoot), `${sessionId}.json`), 'utf-8'));
  } catch {
    return null;
  }
}

export async function saveSession(projectRoot: string, session: SessionFile): Promise<void> {
  const dir = sessionsDir(projectRoot);
  await fs.mkdir(dir, { recursive: true });
  session.updatedAt = Date.now();
  const target = join(dir, `${session.id}.json`);
  const tmp = target + '.tmp';
  // 原子写：写一半崩溃不会让会话文件损坏导致"会话消失"
  await fs.writeFile(tmp, JSON.stringify(session, null, 2), 'utf-8');
  await fs.rename(tmp, target);
}

export async function deleteSession(projectRoot: string, sessionId: string): Promise<void> {
  await fs.rm(join(sessionsDir(projectRoot), `${sessionId}.json`), { force: true });
}

/** 会话标题编辑 */
export async function renameSession(projectRoot: string, sessionId: string, title: string): Promise<boolean> {
  const s = await loadSession(projectRoot, sessionId);
  if (!s) return false;
  s.title = title.trim() || s.title;
  await saveSession(projectRoot, s);
  return true;
}

/** 历史消息 → LLM 消息（只保留 role/content，tool 循环后续扩展） */
export function toChatMessages(session: SessionFile, systemPrompt: string): ChatMessage[] {
  const history: ChatMessage[] = session.messages.map((m) => ({
    role: m.role,
    content: m.content
  }));
  return [{ role: 'system', content: systemPrompt }, ...history];
}
