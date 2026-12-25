import { ipcMain } from 'electron';
import {
  listVaults,
  saveVaults,
  indexAllVaults,
  searchVaults,
  vaultLabel,
  type VaultMount
} from '../knowledge/vault-mount';
import { dialog, BrowserWindow } from 'electron';

export function registerVaultIpc(): void {
  ipcMain.handle('vault:list', async () => listVaults());

  ipcMain.handle('vault:add', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const picked = await dialog.showOpenDialog(win!, {
      title: '选择要挂载的 Obsidian vault 目录',
      properties: ['openDirectory']
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    const path = picked.filePaths[0];
    const vaults = await listVaults();
    if (vaults.some((v) => v.path === path)) return null;
    const mount: VaultMount = { path, name: vaultLabel(path), enabled: true };
    await saveVaults([...vaults, mount]);
    // 立即建索引（后台）
    void indexAllVaults();
    return mount;
  });

  /** 直连挂载（无 dialog；自动化与拖拽导入用） */
  ipcMain.handle('vault:add-direct', async (_e, path: string, name?: string) => {
    const vaults = await listVaults();
    if (vaults.some((v) => v.path === path)) return vaults.find((v) => v.path === path) ?? null;
    const mount: VaultMount = { path, name: name ?? vaultLabel(path), enabled: true };
    await saveVaults([...vaults, mount]);
    void indexAllVaults();
    return mount;
  });

  ipcMain.handle('vault:remove', async (_e, path: string) => {
    const vaults = await listVaults();
    await saveVaults(vaults.filter((v) => v.path !== path));
    return true;
  });

  ipcMain.handle('vault:index', async () => indexAllVaults());

  ipcMain.handle('vault:search', async (_e, query: string) => searchVaults(query, 10));
}
