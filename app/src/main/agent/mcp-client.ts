import { spawn, type ChildProcess } from 'child_process';
import { promises as fs } from 'fs';
import { join } from 'path';
import { app } from 'electron';

/**
 * MCP 客户端（挂任意 MCP server）
 *
 * 最小可靠实现：stdio 传输 + JSON-RPC 2.0
 * - initialize → tools/list → tools/call 三步标准流程
 * - 配置存 %APPDATA%/xianyunnong/mcp.json（command/args/env）
 * - 工具名统一加前缀 mcp__<server>__<tool> 注入 agent 工具集
 */

interface McpServerConfig {
  name: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
  enabled?: boolean;
}

interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

class McpConnection {
  private proc: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private buffer = '';
  tools: McpTool[] = [];
  initialized = false;

  constructor(public config: McpServerConfig) {}

  async start(): Promise<void> {
    if (this.proc) return;
    this.proc = spawn(this.config.command, this.config.args ?? [], {
      env: { ...process.env, ...(this.config.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    this.proc.stdout!.setEncoding('utf-8');
    this.proc.stdout!.on('data', (chunk: string) => this.onData(chunk));
    // 关键：必须监听 error，否则命令不存在时未捕获异常会崩掉主进程
    this.proc.on('error', (err) => {
      this.proc = null;
      this.initialized = false;
      for (const [, p] of this.pending) p.reject(new Error(`MCP 进程启动失败：${err.message}`));
      this.pending.clear();
    });
    this.proc.on('exit', () => {
      this.proc = null;
      this.initialized = false;
      for (const [, p] of this.pending) p.reject(new Error('MCP 进程已退出'));
      this.pending.clear();
    });

    await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'xianyunnong', version: '0.1.0' }
    });
    this.notify('notifications/initialized', {});
    const listed = (await this.request('tools/list', {})) as { tools?: McpTool[] };
    this.tools = listed.tools ?? [];
    this.initialized = true;
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    // MCP stdio 使用行分隔 JSON（Content-Length 头在部分实现中也存在，这里兼容两者）
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line || line.startsWith('Content-Length')) continue;
      try {
        const msg = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } };
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(msg.error.message ?? 'MCP 错误')) : p.resolve(msg.result);
        }
      } catch {
        /* 非 JSON 行忽略 */
      }
    }
  }

  private send(payload: unknown): void {
    this.proc?.stdin?.write(JSON.stringify(payload) + '\n');
  }

  request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ jsonrpc: '2.0', id, method, params });
      setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(`MCP ${method} 超时`));
      }, 30_000);
    });
  }

  notify(method: string, params: unknown): void {
    this.send({ jsonrpc: '2.0', method, params });
  }

  async callTool(name: string, args: unknown): Promise<string> {
    const r = (await this.request('tools/call', { name, arguments: args })) as {
      content?: Array<{ type: string; text?: string }>;
      isError?: boolean;
    };
    const text = (r.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n');
    return r.isError ? `MCP 工具错误：${text}` : text || '（无文本输出）';
  }

  stop(): void {
    this.proc?.kill();
    this.proc = null;
  }
}

const connections = new Map<string, McpConnection>();

function configPath(): string {
  return join(app.getPath('userData'), 'mcp.json');
}

export async function loadMcpConfigs(): Promise<McpServerConfig[]> {
  try {
    const raw = JSON.parse(await fs.readFile(configPath(), 'utf-8')) as { servers?: McpServerConfig[] };
    return raw.servers ?? [];
  } catch {
    return [];
  }
}

export async function saveMcpConfigs(servers: McpServerConfig[]): Promise<void> {
  await fs.writeFile(configPath(), JSON.stringify({ servers }, null, 2), 'utf-8');
}

/** 连接状态（供 UI 展示） */
export async function mcpStatus(): Promise<
  Array<{ name: string; enabled: boolean; connected: boolean; tools: number; error?: string }>
> {
  const configs = await loadMcpConfigs();
  const out = [];
  for (const c of configs) {
    const conn = connections.get(c.name);
    out.push({
      name: c.name,
      enabled: c.enabled !== false,
      connected: !!conn?.initialized,
      tools: conn?.tools.length ?? 0
    });
  }
  return out;
}

/** 建立全部启用的连接（幂等） */
export async function connectAllMcp(): Promise<void> {
  const configs = await loadMcpConfigs();
  for (const c of configs) {
    if (c.enabled === false || connections.get(c.name)?.initialized) continue;
    const conn = new McpConnection(c);
    try {
      await conn.start();
      connections.set(c.name, conn);
    } catch {
      /* 单个 server 失败不影响其它 */
    }
  }
}

/** 工具名规范化（MCP 工具名只允许 [a-zA-Z0-9_]）→ 原始 server/tool 的映射 */
const toolNameMap = new Map<string, { server: string; tool: string }>();

/** 汇总所有 MCP 工具为 agent 工具定义（带前缀避免冲突） */
export async function mcpToolDefs(): Promise<
  Array<{ name: string; description: string; parameters: Record<string, unknown>; server: string; tool: string }>
> {
  await connectAllMcp();
  const defs = [];
  for (const [server, conn] of connections) {
    for (const t of conn.tools) {
      const safeName = `mcp__${server}__${t.name}`.replace(/[^a-zA-Z0-9_]/g, '_');
      toolNameMap.set(safeName, { server, tool: t.name });
      defs.push({
        name: safeName,
        description: `[MCP:${server}] ${t.description ?? t.name}`,
        parameters: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
        server,
        tool: t.name
      });
    }
  }
  return defs;
}

/** 调用 MCP 工具（按规范化工具名解析原始 server/tool） */
export async function callMcpToolByName(safeName: string, args: unknown): Promise<string> {
  const mapped = toolNameMap.get(safeName);
  if (!mapped) throw new Error(`未注册的 MCP 工具：${safeName}`);
  const conn = connections.get(mapped.server);
  if (!conn?.initialized) throw new Error(`MCP server「${mapped.server}」未连接`);
  return conn.callTool(mapped.tool, args);
}

/** 调用 MCP 工具（原始 server/tool 名） */
export async function callMcpTool(server: string, tool: string, args: unknown): Promise<string> {
  const conn = connections.get(server);
  if (!conn?.initialized) throw new Error(`MCP server「${server}」未连接`);
  return conn.callTool(tool, args);
}

export function disconnectAllMcp(): void {
  for (const [, c] of connections) c.stop();
  connections.clear();
}
