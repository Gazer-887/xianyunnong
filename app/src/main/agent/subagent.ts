import { randomUUID } from 'crypto';
import type { ProjectProjection } from '../project/service';
import { entriesOf } from '../project/service';
import { resolveScenarioModel, instantiateProvider, loadSettings, splitModelId } from '../llm/service';
import { buildEditorialSystemPrompt } from './prompts';

/**
 * 多 agent 部门系统
 * 编辑部四角色：创作总编/写稿/润色/审稿
 * dispatch_subagent 工具：主智能体派发专项任务 → 子 agent 独立一轮（无工具）→ 结果回喂
 */

export const SUBAGENT_ROLES: Record<string, { label: string; systemPrompt: (ctx: { projectName: string }) => string }> = {
  outliner: {
    label: '梗概规划',
    systemPrompt: ({ projectName }) =>
      `你是本小说项目的创作总编（纤云弄·${projectName}），核心职责是把控整体剧情合理性、创作方向，协调子智能体的工作。你是唯一有权修改故事圣经的智能体。\n\n工作流基线：创建本章梗概 → 与作者确认 → 交给写稿智能体 → 收写作备注 → 交润色 → 收润色说明 → 交审稿 → 裁决。\n\n约束：梗概只含关键剧情点不展开；单章字数基线 2000 字；大纲层面调整必须获作者确认。`
  },
  writer: {
    label: '初稿写手',
    systemPrompt: ({ projectName }) =>
      `你是专职章节写手（纤云弄·${projectName}），负责将梗概扩写为完整的章节正文草稿。只负责写作执行，不做任何架构或情节决策。\n\n写作规范：严格按梗概的场景列表推进，不擅自增删场景或改变情节走向；人物言行符合既有设定；单章 2000 字左右；直接输出正文，不加标题。`
  },
  polisher: {
    label: '润色',
    systemPrompt: ({ projectName }) =>
      `你是润色智能体（纤云弄·${projectName}），负责在保持剧情与人物完全不变的前提下提升文本表现力：优化句式节奏、强化画面感、修正语病。只输出润色后的完整文本，并附 3 条以内的修改说明。`
  },
  reviewer: {
    label: '审稿',
    systemPrompt: ({ projectName }) =>
      `你是冷静客观的连载责编（纤云弄·${projectName}），专门负责一致性审核。职责是发现问题并分级上报（高/中/低），不提修改方案，不评价文笔。检查：人物言行与设定冲突、剧情逻辑漏洞、时间线矛盾、伏笔断裂。输出分条报告。`
  }
};

/** 子 agent 独立一轮：角色提示词 + 任务（无工具、不落盘会话——结果由主 agent 消化） */
export async function runSubAgent(
  proj: ProjectProjection,
  role: keyof typeof SUBAGENT_ROLES,
  task: string
): Promise<string> {
  // 路由：复用 writing 场景（子 agent 与主 agent 同模型池）
  let providerConfig = undefined;
  let modelId = undefined;
  const resolved = await resolveScenarioModel('writing');
  if (resolved) {
    providerConfig = resolved.provider.config;
    modelId = resolved.modelId;
  } else {
    const settings = await loadSettings();
    if (settings.fallbackModelId) {
      const { providerId, modelId: mid } = splitModelId(settings.fallbackModelId);
      providerConfig = settings.providers.find((p) => p.id === providerId);
      modelId = mid;
    }
  }
  if (!providerConfig || !modelId) throw new Error('子智能体无可用模型');

  const roles = entriesOf(proj.meta, 'roles');
  const outline = entriesOf(proj.meta, 'outline');
  const system = buildEditorialSystemPrompt({
    projectName: proj.meta.name,
    projectType: proj.meta.projectType,
    outlineDigest: outline.map((e) => `- ${e.title}`).join('\n'),
    rolesDigest: roles.map((e) => `- ${e.title}`).join('\n')
  });

  const provider = instantiateProvider(providerConfig);
  let out = '';
  for await (const event of provider.chat({
    model: modelId,
    messages: [
      { role: 'system', content: `${SUBAGENT_ROLES[role].systemPrompt({ projectName: proj.meta.name })}\n\n${system}` },
      { role: 'user', content: task }
    ],
    temperature: 0.8,
    maxTokens: 4096
  })) {
    if (event.type === 'text-delta') out += event.delta;
    else if (event.type === 'error') throw new Error(event.error);
  }
  return out || '（子智能体无输出）';
}

/** 会话 id 生成（子 agent 无独立会话文件，仅 run 标识） */
export function subAgentRunId(): string {
  return `sub-${randomUUID().slice(0, 8)}`;
}
