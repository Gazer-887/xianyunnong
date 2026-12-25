import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';
import { randomUUID } from 'crypto';

/**
 * 助手长期记忆：跨工程、跨会话记住关于作者的信息
 * （称呼、写作偏好、长期计划）。存 %APPDATA%/纤云弄/memory.json。
 */

export interface MemoryEntry {
  id: string;
  text: string;
  createdAt: number;
}

const MAX_MEMORIES = 200;
const CONTEXT_CHAR_LIMIT = 2000;

function memoryPath(): string {
  return join(app.getPath('userData'), 'memory.json');
}

export async function listMemories(): Promise<MemoryEntry[]> {
  try {
    const raw = await fs.readFile(memoryPath(), 'utf-8');
    const list = JSON.parse(raw) as MemoryEntry[];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function saveMemories(list: MemoryEntry[]): Promise<void> {
  const tmp = memoryPath() + '.tmp';
  await fs.writeFile(tmp, JSON.stringify(list, null, 2), 'utf-8');
  await fs.rename(tmp, memoryPath());
}

export async function addMemory(text: string): Promise<MemoryEntry> {
  const clean = text.trim().slice(0, 300);
  if (!clean) throw new Error('记忆内容为空');
  const list = await listMemories();
  // 去重：完全相同文本不重复记录
  if (list.some((m) => m.text === clean)) {
    return list.find((m) => m.text === clean)!;
  }
  const entry: MemoryEntry = { id: `mem-${Date.now()}-${randomUUID().slice(0, 6)}`, text: clean, createdAt: Date.now() };
  list.unshift(entry);
  await saveMemories(list.slice(0, MAX_MEMORIES));
  return entry;
}

export async function deleteMemory(id: string): Promise<boolean> {
  const list = await listMemories();
  const next = list.filter((m) => m.id !== id);
  if (next.length === list.length) return false;
  await saveMemories(next);
  return true;
}

/** 对话注入：拼接记忆为「关于作者的记忆」文本（超限截断，空返回空串） */
export async function memoriesAsContext(): Promise<string> {
  const list = await listMemories();
  if (list.length === 0) return '';
  const lines: string[] = [];
  let total = 0;
  for (const m of list) {
    const line = `- ${m.text}`;
    if (total + line.length > CONTEXT_CHAR_LIMIT) {
      lines.push('-（更早的记忆已省略）');
      break;
    }
    lines.push(line);
    total += line.length;
  }
  return lines.join('\n');
}
