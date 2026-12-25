import { ipcMain, BrowserWindow } from 'electron';
import { buildIndex, semanticSearch, loadIndex } from '../knowledge/index';
import { generateSmartContext, ensureSmartContextEntry, readSmartContext } from '../agent/smart-context';
import { getActiveProject } from './handlers';

export function registerKnowledgeIpc(): void {
  ipcMain.handle('knowledge:build-index', async () => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    return buildIndex(proj);
  });

  ipcMain.handle('knowledge:status', async () => {
    const proj = getActiveProject();
    if (!proj) return null;
    const idx = await loadIndex(proj.rootPath);
    if (!idx) return { exists: false };
    return {
      exists: true,
      chunks: idx.chunks.length,
      embedded: idx.dim > 0,
      model: idx.model,
      createdAt: idx.createdAt
    };
  });

  ipcMain.handle('knowledge:search', async (_e, query: string) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    return semanticSearch(proj, query, 10);
  });

  /** Smart Context：确保容器 / 提炼生成 / 读取 */
  ipcMain.handle('smartcontext:ensure', async () => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    return ensureSmartContextEntry(proj);
  });

  ipcMain.handle('smartcontext:generate', async (e) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    const win = BrowserWindow.fromWebContents(e.sender);
    return generateSmartContext(proj, (delta) => {
      if (win && !win.isDestroyed()) win.webContents.send('smartcontext:delta', delta);
    });
  });

  ipcMain.handle('smartcontext:read', async () => {
    const proj = getActiveProject();
    if (!proj) return '';
    return readSmartContext(proj);
  });
}
