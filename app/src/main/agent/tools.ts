import { promises as fs } from 'fs';
import { join, dirname } from 'path';
import { createTwoFilesPatch } from 'diff';
import type { ProjectProjection } from '../project/service';
import { entriesOf } from '../project/service';
import { searchInternet, readProjectImage } from './web-tools';
import { SUBAGENT_ROLES, runSubAgent } from './subagent';
import { semanticSearch } from '../knowledge/index';
import { searchVaults, readVaultNote } from '../knowledge/vault-mount';
import { callMcpToolByName } from './mcp-client';
import { generateImage } from './image-gen';
import { generateVideo } from './video-gen';
import { resolveScenarioModel } from '../llm/service';
import { instantiateProvider } from '../llm/service';

/**
 * agent 工具集
 * write 类操作必须过人审闸门（Map+Promise 模式）
 */

export interface ToolDefLite {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export const AGENT_TOOLS: ToolDefLite[] = [
  {
    name: 'remember',
    description:
      '记住关于作者的长期信息（称呼/昵称、写作偏好、题材口味、长期计划、重要背景）。当作者透露这类信息时主动调用；不要记录一次性琐事。所有场景（含纯净对话与秘书部）可用。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要记住的一条信息，一句话，如「作者喜欢第一人称叙事」' }
      },
      required: ['text']
    }
  },
  {
    name: 'write_file',
    description:
      '写入或新建工程内的 md 文件（章节/大纲/角色/设定/规则/灵感/素材/记录）。写入前会向作者展示完整 diff 并等待批准。新文件用相对路径如 chapters/第一章.md，分类目录必须在既定八目录内。',
    parameters: {
      type: 'object',
      properties: {
        relativePath: { type: 'string', description: '相对工程根的路径，如 chapters/第十章.md' },
        content: { type: 'string', description: '完整的文件内容（Markdown）' }
      },
      required: ['relativePath', 'content']
    }
  },
  {
    name: 'read_file',
    description: '读取工程内文件的完整内容（md 明文）。',
    parameters: {
      type: 'object',
      properties: {
        relativePath: { type: 'string', description: '相对工程根的路径' }
      },
      required: ['relativePath']
    }
  },
  {
    name: 'list_entries',
    description: '列出工程某个分类下的全部条目（标题与路径），了解工程结构时使用。',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['chapters', 'outline', 'roles', 'objects', 'rules', 'inspirations', 'materials', 'records']
        }
      },
      required: ['category']
    }
  },
  {
    name: 'search_internet',
    description: '联网搜索资料（设定考据、素材查证等）。返回标题、链接与摘要列表。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词' }
      },
      required: ['query']
    }
  },
  {
    name: 'analyze_image',
    description: '分析工程 assets/ 下的图片（立绘、参考图），返回内容描述。',
    parameters: {
      type: 'object',
      properties: {
        relativePath: { type: 'string', description: '图片相对路径（须在 assets/ 下）' },
        question: { type: 'string', description: '想了解的问题' }
      },
      required: ['relativePath', 'question']
    }
  },
  {
    name: 'semantic_search',
    description:
      '语义检索工程内容：用自然语言描述要找的东西（如「主角第一次见到反派时说了什么」），返回最相关的文件片段与位置。长篇写作前查证前文细节时使用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '自然语言描述' }
      },
      required: ['query']
    }
  },
  {
    name: 'search_vault',
    description:
      '在原位挂载的 Obsidian vault 中检索笔记（只读，不复制）。查资料、找灵感、核实设定来源时使用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索关键词或自然语言描述' }
      },
      required: ['query']
    }
  },
  {
    name: 'read_vault_note',
    description: '读取原位挂载 vault 中的一篇笔记全文（需先用 search_vault 拿到路径）。',
    parameters: {
      type: 'object',
      properties: {
        vault: { type: 'string', description: 'vault 名称' },
        relativePath: { type: 'string', description: '笔记相对路径' }
      },
      required: ['vault', 'relativePath']
    }
  },
  {
    name: 'generate_image',
    description: '生成插图（角色立绘/场景概念图）。图片自动存入工程 assets/images/ 并登记。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '画面描述（越具体越好）' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'generate_video',
    description: '生成短视频（场景概念/氛围片段）。耗时较长（数分钟），图片自动存入 assets/videos/。',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: '画面与运镜描述（建议英文，越具体越好）' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'handoff_to_department',
    description:
      '把当前任务移交到另一个部门（编辑部↔秘书部）。当你判断该问题超出本部门职责时使用：秘书部负责软件使用、版本记录、工程管理与找回；编辑部负责正文创作、续写、改写、审稿。移交后用户会切到目标部门继续。',
    parameters: {
      type: 'object',
      properties: {
        department: { type: 'string', enum: ['editorial', 'secretary'] },
        reason: { type: 'string', description: '为什么移交（给用户看的一句话）' },
        brief: { type: 'string', description: '给目标部门的任务简报（含必要上下文）' }
      },
      required: ['department', 'reason', 'brief']
    }
  },
  {
    name: 'dispatch_subagent',
    description:
      '把专项任务派发给编辑部子智能体独立完成并取回结果。可选角色：outliner（梗概规划）、writer（初稿写手）、polisher（润色）、reviewer（审稿）。',
    parameters: {
      type: 'object',
      properties: {
        role: { type: 'string', enum: ['outliner', 'writer', 'polisher', 'reviewer'] },
        task: { type: 'string', description: '交给子智能体的完整任务描述（含必要上下文）' }
      },
      required: ['role', 'task']
    }
  }
];

/** 审批请求（发给渲染层的卡片数据） */
export interface ApprovalRequest {
  approvalId: string;
  tool: string;
  summary: string;
  /** write_file 专用：行级 diff 预览 */
  diffPreview?: string;
  targetPath?: string;
}

export type ApprovalGate = (req: Omit<ApprovalRequest, 'approvalId'>) => Promise<boolean>;

/** 部门移交回调（主 agent → 秘书部/编辑部切换） */
export type HandoffHandler = (to: 'editorial' | 'secretary', reason: string, brief: string) => void;

const ALLOWED_DIRS = ['chapters', 'outline', 'roles', 'objects', 'rules', 'inspirations', 'materials', 'records'];

function guardPath(relativePath: string): string {
  const norm = relativePath.replace(/\\/g, '/');
  const top = norm.split('/')[0];
  if (!ALLOWED_DIRS.includes(top) || norm.includes('..')) {
    throw new Error(`路径越界：只允许写入工程八目录内的 md 文件（收到 ${relativePath}）`);
  }
  if (!norm.endsWith('.md')) throw new Error('只允许写 .md 文件');
  return norm;
}

async function buildDiffPreview(
  proj: ProjectProjection,
  relativePath: string,
  content: string
): Promise<string> {
  let old = '';
  try {
    old = await fs.readFile(join(proj.rootPath, relativePath), 'utf-8');
  } catch {
    /* 新文件 */
  }
  return createTwoFilesPatch('当前', '拟写入', old, content, relativePath, 'markdown').slice(0, 8000);
}

/** 工具执行器：approvalGate 注入审批闸（write 类走闸，read 类直接执行） */
export function createToolExecutor(
  proj: ProjectProjection,
  approvalGate: ApprovalGate,
  handoff?: HandoffHandler
) {
  return async function executeTool(name: string, argsJson: string): Promise<string> {
    let args: Record<string, string>;
    try {
      args = JSON.parse(argsJson);
    } catch {
      return '错误：工具参数不是合法 JSON';
    }
    try {
      switch (name) {
        case 'remember': {
          const { addMemory } = await import('./memory');
          const entry = await addMemory(String(args.text ?? ''));
          return `已记住：${entry.text}`;
        }
        case 'write_file': {
          const rel = guardPath(String(args.relativePath ?? ''));
          const content = String(args.content ?? '');
          const diffPreview = await buildDiffPreview(proj, rel, content);
          const isNew = !(proj.meta.fileMeta[rel] ?? null) && !(await fs.access(join(proj.rootPath, rel)).then(() => true).catch(() => false));
          const approved = await approvalGate({
            tool: 'write_file',
            summary: `${isNew ? '新建' : '修改'} ${rel}（${content.length} 字）`,
            diffPreview,
            targetPath: rel
          });
          if (!approved) return '作者拒绝了本次写入。请询问作者希望如何调整，不要重复尝试相同内容。';
          const filePath = join(proj.rootPath, rel);
          await fs.mkdir(dirname(filePath), { recursive: true });
          await fs.writeFile(filePath, content, 'utf-8');
          // 元数据登记（新文件入册对应分类；旧文件刷新时间戳）
          const now = Date.now();
          if (!proj.meta.fileMeta[rel]) {
            const category = rel.split('/')[0] as keyof typeof proj.meta;
            proj.meta.fileMeta[rel] = { createdAt: now, updatedAt: now };
            const list = proj.meta[category];
            if (Array.isArray(list)) {
              (list as Array<{ id: string; title: string; relativePath: string }>).push({
                id: `agent-${now}-${Math.random().toString(36).slice(2, 8)}`,
                title: rel.split('/').pop()!.replace(/\.md$/, ''),
                relativePath: rel
              });
              (proj.meta.fileTreeOrder[category as string] ??= []).push(rel);
            }
          } else {
            proj.meta.fileMeta[rel].updatedAt = now;
          }
          const { writeMetaFile } = await import('../project/persist');
          await writeMetaFile(proj.rootPath, proj.meta);
          // 与手动保存同链路：版本快照 + 索引保鲜
          await import('../versioning/service')
            .then(({ snapshotProject }) => snapshotProject(proj.rootPath, `AI 写入 ${rel}`))
            .catch(() => {});
          await import('../knowledge/index')
            .then(({ markIndexStale }) => markIndexStale(proj.rootPath))
            .catch(() => {});
          return `写入成功：${rel}（${content.length} 字）`;
        }
        case 'read_file': {
          const rel = guardPath(String(args.relativePath ?? ''));
          return await fs.readFile(join(proj.rootPath, rel), 'utf-8');
        }
        case 'list_entries': {
          const category = String(args.category) as 'chapters';
          const list = entriesOf(proj.meta, category);
          return list.length
            ? list.map((e) => `- ${e.title}（${e.relativePath}）`).join('\n')
            : '（该分类暂无条目）';
        }
        case 'search_internet': {
          const results = await searchInternet(String(args.query ?? ''));
          return results.length
            ? results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`).join('\n')
            : '（未搜到结果）';
        }
        case 'analyze_image': {
          const rel = String(args.relativePath ?? '');
          const question = String(args.question ?? '');
          const dataUrl = await readProjectImage(proj.rootPath, rel);
          // 真实 vision 调用（writing 场景模型）
          const resolved = await resolveScenarioModel('writing');
          if (!resolved) return '错误：未配置模型，无法分析图片';
          const provider = instantiateProvider(resolved.provider.config);
          let out = '';
          for await (const event of provider.chat({
            model: resolved.modelId,
            maxTokens: 1500,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'image_url', image_url: { url: dataUrl } },
                  { type: 'text', text: question || '描述这张图片的内容，并指出其中可用作小说素材的视觉要素。' }
                ]
              }
            ]
          })) {
            if (event.type === 'text-delta') out += event.delta;
            else if (event.type === 'error') return `图片分析失败：${event.error}`;
          }
          return out || '（模型未返回描述）';
        }
        case 'semantic_search': {
          const { hits, mode } = await semanticSearch(proj, String(args.query ?? ''), 8);
          if (hits.length === 0) return '（索引为空或未检索到相关内容——请先在知识库面板重建索引）';
          return [
            `检索模式：${mode === 'vector' ? '语义向量' : '关键词降级'}`,
            ...hits.map(
              (h, i) =>
                `${i + 1}. 【${h.category}】${h.title}（${h.relativePath}:${h.line}，相关度 ${h.score.toFixed(3)}）\n   ${h.snippet}`
            )
          ].join('\n');
        }
        case 'search_vault': {
          const hits = await searchVaults(String(args.query ?? ''), 8);
          if (hits.length === 0) return '（未挂载 vault 或未检索到相关内容——请在设置中挂载 Obsidian vault 并建立索引）';
          return hits
            .map(
              (h, i) =>
                `${i + 1}. 【${h.vault}】${h.relativePath}（相关度 ${h.score.toFixed(3)}）\n   ${h.snippet}`
            )
            .join('\n');
        }
        case 'read_vault_note': {
          return await readVaultNote(String(args.vault ?? ''), String(args.relativePath ?? ''));
        }
        case 'generate_image': {
          const r = await generateImage(proj, String(args.prompt ?? ''));
          return `图片已生成：${r.relativePath}（${Math.round(r.bytes / 1024)}KB）`;
        }
        case 'generate_video': {
          const r = await generateVideo(proj, String(args.prompt ?? ''));
          return `视频已生成：${r.relativePath}（${Math.round(r.bytes / 1024 / 1024 * 10) / 10}MB）`;
        }
        case 'handoff_to_department': {
          const to = String(args.department) as 'editorial' | 'secretary';
          const reason = String(args.reason ?? '');
          const brief = String(args.brief ?? '');
          if (!handoff) return '错误：当前会话不支持部门移交';
          handoff(to, reason, brief);
          return `已移交到${to === 'editorial' ? '编辑部' : '秘书部'}。原因：${reason}\n任务简报：${brief}\n（用户已切换到目标部门，你本轮可以简短收尾）`;
        }
        case 'dispatch_subagent': {
          const role = String(args.role ?? 'writer') as keyof typeof SUBAGENT_ROLES;
          const task = String(args.task ?? '');
          if (!SUBAGENT_ROLES[role]) return `错误：未知角色 ${role}`;
          return await runSubAgent(proj, role, task);
        }
        default:
          // MCP 工具（名称形如 mcp__server__tool，经规范化映射回原始名）
          if (name.startsWith('mcp__')) {
            try {
              return await callMcpToolByName(name, args);
            } catch (err) {
              return `MCP 调用失败：${err instanceof Error ? err.message : String(err)}`;
            }
          }
          return `错误：未知工具 ${name}`;
      }
    } catch (err) {
      return `工具执行错误：${err instanceof Error ? err.message : String(err)}`;
    }
  };
}
