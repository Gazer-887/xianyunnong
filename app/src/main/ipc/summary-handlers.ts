import { ipcMain, BrowserWindow } from 'electron';
import { generateChapterSummary } from '../agent/chapter-summary';
import { getActiveProject } from './handlers';

export function registerSummaryIpc(): void {
  ipcMain.handle('summary:generate', async (e, relativePath: string) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    const win = BrowserWindow.fromWebContents(e.sender);
    return generateChapterSummary(proj, relativePath, (d) => {
      if (win && !win.isDestroyed()) win.webContents.send('summary:delta', d);
    });
  });
}
