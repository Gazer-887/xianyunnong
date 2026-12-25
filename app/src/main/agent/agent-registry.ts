import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';

/**
 * 智能体管理（自定义智能体注册表）
 * 存储在 %APPDATA%/xianyunnong/agents.json
 * 每个智能体 = { id, name, description, systemPrompt, skills[], enabled, isBuiltin }
 */

export interface AgentDef {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  /** 关联的技能名列表 */
  skills: string[];
  enabled: boolean;
  isBuiltin: boolean;
  /** 角色类型：editorial(编辑部) / secretary(秘书部) / custom(自定义) */
  department: 'editorial' | 'secretary' | 'custom';
}

const BUILTIN_AGENTS: AgentDef[] = [
  {
    id: 'agent-main',
    name: '主智能体',
    description: '通用创作智能体，处理所有写作相关任务',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'editorial'
  },
  {
    id: 'agent-outliner',
    name: '创作总编',
    description: '把控剧情方向，协调子智能体，唯一可修改故事圣经',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'editorial'
  },
  {
    id: 'agent-writer',
    name: '初稿写手',
    description: '专职章节正文写作，按梗概扩写',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'editorial'
  },
  {
    id: 'agent-polisher',
    name: '润色',
    description: '提升文本表现力，保持剧情不变',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'editorial'
  },
  {
    id: 'agent-reviewer',
    name: '审稿',
    description: '一致性审核，发现问题分级上报',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'editorial'
  },
  {
    id: 'agent-secretary',
    name: '秘书部·云绒',
    description: '软件使用指引、版本管理、工程找回',
    systemPrompt: '',
    skills: [],
    enabled: true,
    isBuiltin: true,
    department: 'secretary'
  }
];

function agentsPath(): string {
  return join(app.getPath('userData'), 'agents.json');
}

export async function listAgents(): Promise<AgentDef[]> {
  try {
    const custom = JSON.parse(await fs.readFile(agentsPath(), 'utf-8')) as { agents?: AgentDef[] };
    // 同 id 自定义条目覆盖内置定义（支持编辑内置智能体的技能关联等字段）
    const customAgents = (custom.agents ?? []).map((a) => ({ ...a, isBuiltin: false }));
    const byId = new Map(BUILTIN_AGENTS.map((a) => [a.id, a]));
    for (const a of customAgents) byId.set(a.id, { ...byId.get(a.id), ...a, isBuiltin: false });
    return [...byId.values()];
  } catch {
    return [...BUILTIN_AGENTS];
  }
}

export async function saveAgent(agent: AgentDef): Promise<void> {
  const reg = await loadCustom();
  const idx = reg.findIndex((a) => a.id === agent.id);
  if (idx >= 0) reg[idx] = agent;
  else reg.push(agent);
  await fs.writeFile(agentsPath(), JSON.stringify({ agents: reg }, null, 2), 'utf-8');
}

export async function deleteAgent(id: string): Promise<void> {
  const reg = await loadCustom();
  await fs.writeFile(agentsPath(), JSON.stringify({ agents: reg.filter((a) => a.id !== id) }, null, 2), 'utf-8');
}

export async function toggleAgent(id: string, enabled: boolean): Promise<void> {
  // 内置智能体的开关也持久化
  const overrides = JSON.parse(await fs.readFile(agentsPath(), 'utf-8').catch(() => '{}')) as { toggles?: Record<string, boolean> };
  overrides.toggles = { ...overrides.toggles, [id]: enabled };
  await fs.writeFile(agentsPath(), JSON.stringify(overrides, null, 2), 'utf-8');
}

async function loadCustom(): Promise<AgentDef[]> {
  try {
    const raw = JSON.parse(await fs.readFile(agentsPath(), 'utf-8')) as { agents?: AgentDef[] };
    return (raw.agents ?? []).filter((a) => !a.isBuiltin);
  } catch {
    return [];
  }
}

/** 获取智能体的启用状态（含内置覆盖） */
export async function getAgentEnabled(id: string): Promise<boolean> {
  try {
    const raw = JSON.parse(await fs.readFile(agentsPath(), 'utf-8')) as { toggles?: Record<string, boolean> };
    return raw.toggles?.[id] ?? true;
  } catch {
    return true;
  }
}
