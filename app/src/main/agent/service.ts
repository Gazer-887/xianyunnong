import { randomUUID } from 'crypto';
import { join } from 'path';
import { app } from 'electron';
import type { SessionFile, StoredMessage } from './session-store';
import { saveSession, toChatMessages } from './session-store';
import { buildEditorialSystemPrompt, buildSecretarySystemPrompt } from './prompts';
import { AGENT_TOOLS, createToolExecutor, type ApprovalGate, type HandoffHandler } from './tools';
import { SUBAGENT_ROLES } from './subagent';
import { mcpToolDefs } from './mcp-client';
import { compactIfNeeded } from './compact';
import { buildRagContext } from '../knowledge/index';
import { searchVaults } from '../knowledge/vault-mount';
import { readSmartContext } from './smart-context';
import { loadWritingOptions } from './writing-options';
import type { ProjectProjection } from '../project/service';
import { entriesOf } from '../project/service';
import { resolveScenarioModel, splitModelId, loadSettings, instantiateProvider } from '../llm/service';
import type { ChatMessage, ProviderConfig, ScenarioConfig, ToolCall } from '../llm/types';

const MAX_CONTEXT_CHARS = 24_000;

function digest(entries: Array<{ title: string; summary?: string }>, perItem = 120): string {
  return entries
    .slice(0, 24)
    .map((e) => `- ${e.title}${e.summary ? `：${e.summary.slice(0, perItem)}` : ''}`)
    .join('\n');
}

/** 上下文组装：工程元数据 → 系统提示词摘要区（Smart Context 接入后增强） */
export async function assembleContext(
  proj: ProjectProjection,
  department: 'editorial' | 'secretary'
): Promise<string> {
  if (department === 'secretary') {
    const { secretaryName } = await loadSettings();
    return buildSecretarySystemPrompt({ projectName: proj.meta.name, secretaryName });
  }
  // md 内容摘要：读每个分类前几条正文的开头
  const headOf = async (relativePath: string, len = 200): Promise<string> => {
    try {
      const { readEntryFile } = await import('../project/service');
      const c = await readEntryFile(proj, relativePath);
      return c.replace(/^#.*$/m, '').trim().slice(0, len);
    } catch {
      return '';
    }
  };
  const wo = await loadWritingOptions();
  const outline = wo.injectOutline ? entriesOf(proj.meta, 'outline') : [];
  const roles = wo.injectRoles ? entriesOf(proj.meta, 'roles') : [];
  const rules = wo.injectRules ? entriesOf(proj.meta, 'rules') : [];
  const chapters = wo.injectRecentChapters ? [...entriesOf(proj.meta, 'chapters')].slice(-3) : [];

  const outlineDigest = digest(outline) + (outline.length ? '\n' : '');
  const rolesDigest =
    digest(roles) +
    (roles.length
      ? '\n' + (await Promise.all(roles.slice(0, 4).map((r) => headOf(r.relativePath, 150)))).filter(Boolean).join('\n')
      : '');
  const rulesDigest =
    digest(rules) +
    (rules.length
      ? '\n' + (await Promise.all(rules.slice(0, 4).map((r) => headOf(r.relativePath, 200)))).filter(Boolean).join('\n')
      : '');
  const recentChapters = chapters.length
    ? (
        await Promise.all(
          chapters.map(async (c) => `【${c.title}】${await headOf(c.relativePath, 300)}`)
        )
      ).join('\n\n')
    : '';

  const base = buildEditorialSystemPrompt({
    projectName: proj.meta.name,
    projectType: proj.meta.projectType,
    outlineDigest: outlineDigest.slice(0, MAX_CONTEXT_CHARS / 4),
    rolesDigest: rolesDigest.slice(0, MAX_CONTEXT_CHARS / 4),
    rulesDigest: rulesDigest.slice(0, MAX_CONTEXT_CHARS / 4),
    recentChapters: recentChapters.slice(0, MAX_CONTEXT_CHARS / 2)
  });
  // 智能插入/智能修改开关：关闭时约束 AI 只给建议不落盘
  const behavior: string[] = [];
  if (!wo.smartInsert) behavior.push('当前「智能插入」已关闭：不要直接写入新文件或追加内容，只给出建议文本。');
  if (!wo.smartModify) behavior.push('当前「智能修改」已关闭：不要修改已有章节内容，只给出修改建议与理由。');
  return behavior.length > 0 ? `${base}\n\n## 行为约束（写作选项）\n${behavior.join('\n')}` : base;
}

export interface AgentRunRequest {
  sessionId: string;
  department: 'editorial' | 'secretary';
  message: string;
  /** 覆盖场景路由（默认 writing；secretary 用 fallback） */
  scenario?: 'writing' | 'modification' | 'summary' | 'smartContext';
  /** 编辑部内角色切换（缺省=主智能体；outliner/writer/polisher/reviewer 直接以该角色对话） */
  agentRole?: string;
  /** 纯净对话：跳过工程上下文注入 */
  pureChat?: boolean;
  /** 激活方案的技能名列表（应用即注入本轮对话） */
  skills?: string[];
}

export interface AgentRunDeps {
  getActiveProject: () => ProjectProjection | null;
  loadSession: (root: string, id: string) => Promise<SessionFile | null>;
}

export interface AgentRunHooks {
  /** 流事件 + 审批请求都从这里出去 */
  onEvent: (event: unknown) => void;
  signal: AbortSignal;
  /** write 类工具的人审闸（IPC 层实现：渲染层卡片 → 用户决定） */
  approvalGate: ApprovalGate;
  /** 部门移交（主 agent → 另一部门；渲染层据此切 tab 并带入简报） */
  handoff?: HandoffHandler;
}

const MAX_TOOL_ROUNDS = 8;

/** 执行一轮 agent 对话（含工具循环）：路由 → 组装 → 流式 → 审批执行工具 → 持久化 */
export async function runAgentTurn(
  deps: AgentRunDeps,
  req: AgentRunRequest,
  hooks: AgentRunHooks
): Promise<{ sessionId: string; assistantMessageId: string }> {
  const proj = deps.getActiveProject();
  // 纯净对话：无工程也可对话（上下文不带工程，会话存 userData/pure-sessions）
  if (!proj && !req.pureChat) throw new Error('没有已打开的工程');
  const rootPath = proj?.rootPath ?? join(app.getPath('userData'), 'pure-sessions');

  const session =
    (await deps.loadSession(rootPath, req.sessionId)) ??
    ({
      id: req.sessionId,
      title: req.message.slice(0, 24) || '新会话',
      department: req.department,
      messages: [],
      createdAt: Date.now(),
      updatedAt: Date.now()
    } satisfies SessionFile);

  // 1. 路由：secretary 走 fallback，编辑部按场景
  // scenario 语义：默认 writing（新写）；改写/润色类请求走 modification
  const effectiveScenario =
    req.scenario ??
    (req.agentRole === 'polisher' || req.agentRole === 'reviewer' || /改写|润色|重写|修改这段|精修/.test(req.message)
      ? 'modification'
      : 'writing');
  let providerConfig: ProviderConfig | undefined;
  let modelId: string | undefined;
  let scenarioConfig: ScenarioConfig | undefined;
  if (req.department === 'editorial') {
    const resolved = await resolveScenarioModel(effectiveScenario);
    if (resolved) {
      providerConfig = resolved.provider.config;
      modelId = resolved.modelId;
      scenarioConfig = resolved.scenarioConfig;
    }
  }
  if (!providerConfig || !modelId) {
    const settings = await loadSettings();
    if (settings.fallbackModelId) {
      const { providerId, modelId: mid } = splitModelId(settings.fallbackModelId);
      const cfg = settings.providers.find((p) => p.id === providerId);
      if (cfg) {
        providerConfig = cfg;
        modelId = mid;
      }
    }
  }
  if (!providerConfig || !modelId) {
    throw new Error('尚未配置模型——请在设置中添加模型服务并选择默认模型');
  }

  // 2. 上下文压缩判定（压缩重建后再组装本轮）
  await compactIfNeeded(rootPath, session);

  // 3. 用户消息落库
  const userMsg: StoredMessage = {
    id: randomUUID(),
    role: 'user',
    content: req.message,
    timestamp: Date.now()
  };
  session.messages.push(userMsg);

  // 3. 组装上下文（角色切换：直接以该子角色对话）
  let systemPrompt: string;
  if (req.pureChat) {
    systemPrompt =
      '你是「纤云弄」的智能写作助手，当前处于纯净对话模式（未打开任何工程）。' +
      '请直接、自然地回答用户的问题；若涉及写作构思、技巧或灵感，给出专业建议。' +
      '本模式下没有文件读写工具，不要尝试访问工程内容。';
  } else if (req.agentRole && SUBAGENT_ROLES[req.agentRole]) {
    systemPrompt = `${SUBAGENT_ROLES[req.agentRole].systemPrompt({ projectName: proj!.meta.name })}`;
  } else {
    systemPrompt = await assembleContext(proj!, req.department);
    if (req.department === 'editorial' && !req.pureChat) {
      // Smart Context 全局知识注入（双通道之一）
      const sc = await readSmartContext(proj!).catch(() => '');
      if (sc) systemPrompt += `\n\n## 智能上下文（项目全局提炼）\n${sc}\n`;
      // RAG 精确定位注入（双通道之二）
      const rag = await buildRagContext(proj!, req.message, 6).catch(() => '');
      if (rag) systemPrompt += `\n\n${rag}\n`;
      // vault 原位检索注入（挂载的 Obsidian 笔记，只读引用）
      const vaultHits = await searchVaults(req.message, 4).catch(() => []);
      if (vaultHits.length > 0) {
        systemPrompt +=
          `\n\n## 相关 vault 笔记（原位引用）\n` +
          vaultHits
            .map((h, i) => `${i + 1}. 【${h.vault}】${h.relativePath}\n   ${h.snippet}`)
            .join('\n') +
          '\n';
      }
    }
  }
  // 技能注入：激活方案显式指定优先，其次按 agentRole 取注册表关联技能
  if (!req.pureChat) {
    let skillNames = req.skills ?? [];
    if (skillNames.length === 0 && req.agentRole) {
      const { listAgents } = await import('./agent-registry');
      const agent = await listAgents().then((l) => l.find((a) => a.id === `agent-${req.agentRole}`));
      skillNames = agent?.skills ?? [];
    }
    if (skillNames.length > 0 && proj) {
      const { collectSkillsByNames } = await import('./skills');
      const skillBlock = await collectSkillsByNames(proj, skillNames).catch(() => '');
      if (skillBlock) systemPrompt += `\n\n## 已启用技能（必须遵循）\n${skillBlock}\n`;
    }
  }
  // 长期记忆注入：所有模式（含纯净对话）——助手对作者的跨会话认知
  {
    const { memoriesAsContext } = await import('./memory');
    const memCtx = await memoriesAsContext().catch(() => '');
    if (memCtx) {
      systemPrompt +=
        `\n\n## 关于作者的记忆（长期有效，跨会话跨工程）\n${memCtx}\n` +
        `（以上是既往记住的作者信息；当作者透露新的称呼、偏好或长期计划时，调用 remember 工具补充。）\n`;
    } else {
      systemPrompt +=
        `\n\n（提示：当作者透露称呼、写作偏好、长期计划等值得长期记住的信息时，调用 remember 工具记住。）\n`;
    }
  }
  const provider = instantiateProvider(providerConfig);
  const assistantMsg: StoredMessage = {
    id: randomUUID(),
    role: 'assistant',
    content: '',
    model: modelId,
    timestamp: Date.now()
  };
  // 先组装历史（此时 assistant 空消息尚未入 session，避免空 content 进请求体导致 Anthropic 400）
  const chatMessages: ChatMessage[] = toChatMessages(session, systemPrompt).filter(
    (m) => !(m.role === 'assistant' && typeof m.content === 'string' && m.content.trim() === '')
  );
  session.messages.push(assistantMsg);
  const executeTool = createToolExecutor(proj!, hooks.approvalGate, hooks.handoff);
  const pendingCalls: ToolCall[] = [];
  let lastSentLength = 0;
  // MCP 工具动态注入（挂任意 server，工具名 mcp__<server>__<tool>）
  const mcpTools = await mcpToolDefs().catch(() => []);
  const toolDefs = [
    ...AGENT_TOOLS,
    ...mcpTools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }))
  ];

  try {
    // 4. 工具循环（最多 MAX_TOOL_ROUNDS 轮防失控）
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      let finish: 'stop' | 'tool_calls' | 'length' | 'error' = 'stop';
      for await (const event of provider.chat({
        model: modelId,
        messages: chatMessages,
        // 工具可用性：编辑部全量（工程内）；秘书部与纯净对话仅记忆工具（remember 不依赖工程）
        tools:
          req.department === 'editorial' && !req.pureChat
            ? toolDefs
            : req.department === 'secretary' || req.pureChat
              ? [{ name: 'remember', description: AGENT_TOOLS.find((t) => t.name === 'remember')!.description, parameters: AGENT_TOOLS.find((t) => t.name === 'remember')!.parameters }]
              : undefined,
        temperature: scenarioConfig?.temperature,
        reasoningEffort: scenarioConfig?.reasoningEffort,
        // 推理型模型（如 agnes）会先输出 reasoning_content，需留足预算给正文
        maxTokens: 8192,
        signal: hooks.signal
      })) {
        hooks.onEvent(event);
        if (event.type === 'text-delta') assistantMsg.content += event.delta;
        else if (event.type === 'reasoning-delta') {
          assistantMsg.reasoning = (assistantMsg.reasoning ?? '') + event.delta;
        } else if (event.type === 'tool-call') pendingCalls.push(event.call);
        else if (event.type === 'done') finish = event.finishReason;
        else if (event.type === 'error') assistantMsg.truncated = true;
      }
      if (finish !== 'tool_calls' || pendingCalls.length === 0) break;

      // 5. 记录 assistant 的 tool_calls 消息 → 逐个审批执行 → 结果回喂
      // 注意：把「本轮新增文本」而非累计全文放进历史，避免多轮工具调用时文本重复膨胀
      const roundText = assistantMsg.content.slice(lastSentLength);
      lastSentLength = assistantMsg.content.length;
      chatMessages.push({ role: 'assistant', content: roundText, toolCalls: [...pendingCalls] });
      for (const call of pendingCalls) {
        const result = await executeTool(call.name, call.arguments);
        hooks.onEvent({ type: 'tool-result', tool: call.name, result: result.slice(0, 200) });
        chatMessages.push({ role: 'tool', toolCallId: call.id, content: result });
      }
      pendingCalls.length = 0;
      assistantMsg.truncated = false;
    }
  } catch (err) {
    assistantMsg.truncated = true;
    assistantMsg.content += `\n\n[中断: ${err instanceof Error ? err.message : String(err)}]`;
    hooks.onEvent({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  } finally {
    await saveSession(rootPath, session);
  }

  return { sessionId: session.id, assistantMessageId: assistantMsg.id };
}
