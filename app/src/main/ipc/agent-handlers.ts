import { ipcMain, BrowserWindow } from 'electron';
import { randomUUID } from 'crypto';
import {
  listSessions,
  loadSession,
  deleteSession
} from '../agent/session-store';
import { runAgentTurn } from '../agent/service';
import { getActiveProject } from './handlers';

const activeRuns = new Map<string, AbortController>();
/** 待审批闸：approvalId → resolve 决定 */
const pendingApprovals = new Map<string, (approved: boolean) => void>();

export function registerAgentIpc(): void {
  /** 审批响应：渲染层批准/拒绝 → resolve 挂起的工具执行 */
  ipcMain.handle('agent:respond-approval', async (_e, approvalId: string, approved: boolean) => {
    const resolve = pendingApprovals.get(approvalId);
    if (resolve) {
      pendingApprovals.delete(approvalId);
      resolve(approved);
      return true;
    }
    return false;
  });

  ipcMain.handle('agent:sessions', async () => {
    const proj = getActiveProject();
    return proj ? listSessions(proj.rootPath) : [];
  });

  ipcMain.handle('agent:session-get', async (_e, sessionId: string) => {
    const proj = getActiveProject();
    return proj ? loadSession(proj.rootPath, sessionId) : null;
  });

  ipcMain.handle('agent:session-delete', async (_e, sessionId: string) => {
    const proj = getActiveProject();
    if (proj) await deleteSession(proj.rootPath, sessionId);
    return true;
  });

  /** 会话标题编辑 */
  ipcMain.handle('agent:session-rename', async (_e, sessionId: string, title: string) => {
    const proj = getActiveProject();
    if (!proj) return false;
    const { renameSession } = await import('../agent/session-store');
    return renameSession(proj.rootPath, sessionId, title);
  });

  /** 一轮对话：事件经 agent:run-event:{runId} 推送（text-delta/reasoning-delta/usage/done/error） */
  ipcMain.handle('agent:run', async (e, req: { sessionId?: string; department: 'editorial' | 'secretary'; message: string; scenario?: string; agentRole?: string; pureChat?: boolean; skills?: string[] }) => {
    const proj = getActiveProject();
    // 纯净对话无需工程
    if (!proj && !req.pureChat) throw new Error('没有已打开的工程');
    const runId = randomUUID();
    const sessionId = req.sessionId ?? randomUUID();
    const controller = new AbortController();
    activeRuns.set(runId, controller);
    const win = BrowserWindow.fromWebContents(e.sender);
    const send = (event: unknown) => {
      if (win && !win.isDestroyed()) win.webContents.send(`agent:run-event:${runId}`, event);
    };
    send({ type: 'run-started', runId, sessionId });

    /** 人审闸：发 approval-requested 卡片 → 挂 Promise → agent:respond 决定 */
    let approvalSeq = 0;
    const approvalGate = (req: { tool: string; summary: string; diffPreview?: string; targetPath?: string }) =>
      new Promise<boolean>((resolve) => {
        const approvalId = `approval-${runId}-${++approvalSeq}`;
        pendingApprovals.set(approvalId, resolve);
        send({ type: 'approval-requested', approvalId, ...req });
        // 5 分钟无响应视为拒绝（防挂起）
        setTimeout(() => {
          if (pendingApprovals.delete(approvalId)) {
            resolve(false);
            send({ type: 'approval-timeout', approvalId });
          }
        }, 5 * 60 * 1000).unref?.();
      });

    runAgentTurn(
      {
        getActiveProject: () => getActiveProject(),
        loadSession: (root, id) => loadSession(root, id)
      },
      {
        sessionId,
        department: req.department,
        message: req.message,
        scenario: req.scenario as never,
        agentRole: req.agentRole,
        pureChat: req.pureChat,
        skills: req.skills
      },
      {
        onEvent: send,
        signal: controller.signal,
        approvalGate,
        handoff: (to, reason, brief) => {
          send({ type: 'handoff', to, reason, brief });
        }
      }
    )
      .then((r) => send({ type: 'run-done', ...r }))
      .catch((err) =>
        send({ type: 'run-error', error: err instanceof Error ? err.message : String(err) })
      )
      .finally(() => activeRuns.delete(runId));

    return { runId, sessionId };
  });

  ipcMain.handle('agent:abort', async (_e, runId: string) => {
    activeRuns.get(runId)?.abort();
    activeRuns.delete(runId);
    // 中止时清空挂起审批并全部按「拒绝」resolve，避免 run 卡在审批 Promise 上
    for (const [id, resolve] of pendingApprovals) {
      if (id.startsWith(`approval-${runId}-`)) {
        pendingApprovals.delete(id);
        resolve(false);
      }
    }
    return true;
  });
}
