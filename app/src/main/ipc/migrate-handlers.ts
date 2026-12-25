import { ipcMain, dialog, BrowserWindow } from 'electron';
import { migrateFromSillyTavern, migrateFromVault } from '../migrate/service';

export function registerMigrateIpc(): void {
  /** 统一入口：source = 'st' | 'vault' */
  /** 直连版（无 dialog）：自动化测试与拖拽导入用 */
  ipcMain.handle('migrate:run-direct', async (_e, source: string, srcPath: string, parentDir: string, name?: string) => {
    switch (source) {
      case 'st': {
        const { proj, stats } = await migrateFromSillyTavern(srcPath, parentDir, name);
        return { ok: true, project: proj, stats };
      }
      case 'vault': {
        const { proj, stats } = await migrateFromVault(srcPath, parentDir, name);
        return { ok: true, project: proj, stats };
      }
      default:
        return { canceled: true };
    }
  });

  ipcMain.handle('migrate:run', async (e, source: string) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const titles: Record<string, string> = {
      st: '选择 SillyTavern 导出包目录',
      vault: '选择 Obsidian vault（工程源）目录'
    };
    const picked = await dialog.showOpenDialog(win!, {
      title: titles[source] ?? '选择来源目录',
      properties: ['openDirectory']
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    const src = picked.filePaths[0];

    const parentPick = await dialog.showOpenDialog(win!, {
      title: '选择新工程的创建位置',
      properties: ['openDirectory', 'createDirectory']
    });
    if (parentPick.canceled || parentPick.filePaths.length === 0) return { canceled: true };
    const parentDir = parentPick.filePaths[0];

    switch (source) {
      case 'st': {
        const { proj, stats } = await migrateFromSillyTavern(src, parentDir);
        return { ok: true, project: proj, stats };
      }
      case 'vault': {
        const { proj, stats } = await migrateFromVault(src, parentDir);
        return { ok: true, project: proj, stats };
      }
      default:
        return { canceled: true };
    }
  });
}
