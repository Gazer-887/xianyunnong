import { ipcMain, dialog, BrowserWindow } from 'electron';
import {
  createProject,
  openProject,
  createEntry,
  readEntryFile,
  writeEntryFile,
  listRecentProjects,
  removeRecentProject,
  entriesOf,
  type ProjectProjection
} from '../project/service';
import type { EntryCategory } from '@xianyunnong/schema';
import { listTemplates, applyTemplate } from '../project/templates';

/** 活跃工程会话：每窗口一个（单窗口应用，简化为全局） */
let active: ProjectProjection | null = null;

function requireActive(): ProjectProjection {
  if (!active) throw new Error('没有已打开的工程');
  return active;
}

export function getActiveProject(): ProjectProjection | null {
  return active;
}

export function registerIpcHandlers(): void {
  ipcMain.handle('project:open-dialog', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const result = await dialog.showOpenDialog(win!, {
      title: '打开纤云弄工程',
      properties: ['openDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    active = await openProject(result.filePaths[0]);
    return active;
  });

  ipcMain.handle('project:create-dialog', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const result = await dialog.showOpenDialog(win!, {
      title: '选择新建工程位置',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return { parentDir: result.filePaths[0] };
  });

  ipcMain.handle('project:create', async (_e, parentDir: string, name: string, projectType: 'novel' | 'script', templateId?: string) => {
    active = await createProject(parentDir, name, projectType);
    if (templateId) await applyTemplate(active, templateId);
    return active;
  });

  ipcMain.handle('template:list', async () => listTemplates());

  ipcMain.handle('project:open-path', async (_e, rootPath: string) => {
    active = await openProject(rootPath);
    return active;
  });

  ipcMain.handle('project:recent', async () => listRecentProjects());

  ipcMain.handle('project:remove-recent', async (_e, path: string) => removeRecentProject(path));

  ipcMain.handle('project:create-entry', async (_e, category: EntryCategory, title: string) =>
    createEntry(requireActive(), category, title)
  );

  ipcMain.handle('project:entries', async (_e, category: EntryCategory) =>
    entriesOf(requireActive().meta, category)
  );

  ipcMain.handle('project:reorder', async (_e, category: EntryCategory, orderedPaths: string[]) => {
    const { reorderEntries } = await import('../project/service');
    await reorderEntries(requireActive(), category, orderedPaths);
    return true;
  });

  /** 文件分组持久化（分组名 → relativePath 列表） */
  ipcMain.handle('project:save-groups', async (_e, groups: Record<string, string[]>) => {
    const proj = requireActive();
    proj.meta.fileGroups = groups ?? {};
    const { writeMeta } = await import('../project/service');
    await writeMeta(proj.rootPath, proj.meta);
    return true;
  });

  ipcMain.handle('project:read-file', async (_e, relativePath: string) =>
    readEntryFile(requireActive(), relativePath)
  );

  ipcMain.handle('project:write-file', async (_e, relativePath: string, content: string) => {
    await writeEntryFile(requireActive(), relativePath, content);
    return true;
  });

  ipcMain.handle('project:file-versions', async (_e, relativePath: string) => {
    const { listFileVersions } = await import('../versioning/service');
    return listFileVersions(requireActive().rootPath, relativePath);
  });

  ipcMain.handle('project:delete-entry', async (_e, relativePath: string) => {
    const { deleteEntry } = await import('../project/service');
    await deleteEntry(requireActive(), relativePath);
    return true;
  });

  ipcMain.handle('project:rename-entry', async (_e, relativePath: string, newTitle: string) => {
    const { renameEntry } = await import('../project/service');
    return renameEntry(requireActive(), relativePath, newTitle);
  });

  ipcMain.handle('project:restore-version', async (_e, relativePath: string, oid: string) => {
    const { restoreFileVersion } = await import('../versioning/service');
    const r = await restoreFileVersion(requireActive().rootPath, relativePath, oid);
    return r;
  });
}
