import { ipcMain, dialog, BrowserWindow } from 'electron';
import { exportDocx, exportTxt } from '../export/service';
import { getActiveProject } from './handlers';

export function registerExportIpc(): void {
  ipcMain.handle('export:run', async (e, format: 'docx' | 'txt') => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    const win = BrowserWindow.fromWebContents(e.sender);
    const result = await dialog.showSaveDialog(win!, {
      title: '导出工程',
      defaultPath: `${proj.meta.name}.${format}`,
      filters:
        format === 'docx'
          ? [{ name: 'Word 文档', extensions: ['docx'] }]
          : [{ name: '纯文本', extensions: ['txt'] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const r = format === 'docx' ? await exportDocx(proj, result.filePath) : await exportTxt(proj, result.filePath);
    return { ok: true, path: result.filePath, chars: r.chars };
  });

  /** 直连版（自动化测试用） */
  ipcMain.handle('export:run-direct', async (_e, format: 'docx' | 'txt', targetPath: string) => {
    const proj = getActiveProject();
    if (!proj) throw new Error('没有已打开的工程');
    const r = format === 'docx' ? await exportDocx(proj, targetPath) : await exportTxt(proj, targetPath);
    return { ok: true, path: targetPath, chars: r.chars };
  });
}
