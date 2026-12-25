import { ipcMain } from 'electron';
import {
  listSkills, createSkill, updateSkill, deleteSkill, toggleSkill,
  listBuiltinSkills, installBuiltinSkill
} from '../agent/skills';
import { listAgents, saveAgent, deleteAgent, toggleAgent } from '../agent/agent-registry';
import { listSolutions, saveSolution, deleteSolution } from '../agent/solutions';
import { getActiveProject } from './handlers';
import { listMemories, addMemory, deleteMemory } from '../agent/memory';

export function registerSkillAgentIpc(): void {
  // ---- 技能 ----
  ipcMain.handle('skills:list', async () => {
    const proj = getActiveProject();
    return proj ? listSkills(proj) : [];
  });
  ipcMain.handle('skills:create', async (_e, name: string, content: string, trigger?: string) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    return createSkill(proj, name, content, trigger);
  });
  ipcMain.handle('skills:update', async (_e, name: string, content: string, trigger?: string, enabled?: boolean) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    await updateSkill(proj, name, content, trigger, enabled);
    return true;
  });
  ipcMain.handle('skills:delete', async (_e, name: string) => {
    const proj = getActiveProject();
    if (proj) await deleteSkill(proj, name);
    return true;
  });
  ipcMain.handle('skills:toggle', async (_e, name: string, enabled: boolean) => {
    const proj = getActiveProject();
    if (proj) await toggleSkill(proj, name, enabled);
    return true;
  });

  // ---- 长期记忆（跨工程跨会话） ----
  ipcMain.handle('memory:list', async () => listMemories());
  ipcMain.handle('memory:add', async (_e, text: string) => addMemory(text));
  ipcMain.handle('memory:delete', async (_e, id: string) => deleteMemory(id));

  // ---- 内置技能库（随包分发，安装到工程） ----
  ipcMain.handle('skills:builtin-list', async () => listBuiltinSkills());
  ipcMain.handle('skills:builtin-install', async (_e, name: string) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    return installBuiltinSkill(name, proj.rootPath);
  });

  // ---- 智能体管理 ----
  ipcMain.handle('agents:list', async () => listAgents());
  ipcMain.handle('agents:save', async (_e, agent: unknown) => {
    await saveAgent(agent as never);
    return true;
  });
  ipcMain.handle('agents:delete', async (_e, id: string) => {
    await deleteAgent(id);
    return true;
  });
  ipcMain.handle('agents:toggle', async (_e, id: string, enabled: boolean) => {
    await toggleAgent(id, enabled);
    return true;
  });

  // ---- 方案 ----
  ipcMain.handle('solutions:list', async () => listSolutions());
  ipcMain.handle('solutions:save', async (_e, sol: unknown) => { await saveSolution(sol as never); return true; });
  ipcMain.handle('solutions:delete', async (_e, id: string) => { await deleteSolution(id); return true; });
}
