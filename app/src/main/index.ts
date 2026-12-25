import { app, BrowserWindow, shell, ipcMain } from 'electron';
import { join } from 'path';import { registerIpcHandlers } from './ipc/handlers';
import { registerLlmIpc } from './ipc/llm-handlers';
import { registerAgentIpc } from './ipc/agent-handlers';
import { registerMigrateIpc } from './ipc/migrate-handlers';
import { registerKnowledgeIpc } from './ipc/knowledge-handlers';
import { registerExportIpc } from './ipc/export-handlers';
import { registerMcpIpc } from './ipc/mcp-handlers';
import { registerSkillAgentIpc } from './ipc/skill-agent-handlers';
import { registerVaultIpc } from './ipc/vault-handlers';
import { registerSummaryIpc } from './ipc/summary-handlers';
import { registerMediaIpc } from './ipc/media-handlers';

function iconPath(): string | undefined {
  // 打包后图标随 extraResources 落在 resources/；dev 下取仓库 assets
  const packaged = join(process.resourcesPath, 'icon.png');
  const dev = join(__dirname, '../../assets/brand/icon.png');
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs') as typeof import('fs');
    if (fs.existsSync(packaged)) return packaged;
    if (fs.existsSync(dev)) return dev;
  } catch {
    /* 忽略 */
  }
  return undefined;
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    title: '纤云弄',
    icon: iconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.on('ready-to-show', () => win.show());

  // 未保存保护：渲染层上报脏状态，脏窗口关闭先让渲染层弹确认
  let appDirty = false;
  let closeConfirmed = false;
  ipcMain.on('app:set-dirty', (_e, v: boolean) => { appDirty = !!v; });
  ipcMain.on('app:confirm-close', () => { closeConfirmed = true; win.close(); });
  // 关闭请求统一入口：标题栏 ✕（close 事件）与渲染层 requestClose 共用同一拦截逻辑
  ipcMain.on('app:request-close', () => {
    if (appDirty) win.webContents.send('app:close-requested');
    else { closeConfirmed = true; win.close(); }
  });
  win.on('close', (e) => {
    if (closeConfirmed || !appDirty) return;
    // 拦截关闭 → 渲染层弹「保存并关闭 / 放弃修改 / 取消」确认框
    e.preventDefault();
    win.webContents.send('app:close-requested');
  });

  // 外链仅允许 http/https，防止 file:// 或自定义协议被外部触发
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  // 阻止渲染层导航离开应用（防钓鱼跳转）
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost')) event.preventDefault();
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
  return win;
}

/** 独立窗口纯净对话（无工程上下文；可指定角色进入角色对话） */
function createPureChatWindow(role?: string): void {
  const pureWin = new BrowserWindow({
    width: 480,
    height: 680,
    title: role ? `纤云弄 · 角色对话` : '纤云弄 · 纯净对话',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    pureWin.loadURL(process.env.ELECTRON_RENDERER_URL + '/#pure');
  } else {
    pureWin.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'pure' });
  }
  // 纯净模式双保险：hash 之外再注入全局标志与角色，确保渲染层识别
  pureWin.webContents.on('did-finish-load', () => {
    const roleExpr = role ? `window.__PURE_ROLE__ = ${JSON.stringify(role)};` : '';
    pureWin.webContents.executeJavaScript(`window.__PURE_CHAT__ = true; ${roleExpr}`).catch(() => {});
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  registerLlmIpc();
  registerAgentIpc();
  registerMigrateIpc();
  registerKnowledgeIpc();
  registerExportIpc();
  registerMcpIpc();
  registerSkillAgentIpc();
  ipcMain.handle('app:open-pure-chat', (_e, role?: string) => { createPureChatWindow(role); return true; });
  registerVaultIpc();
  registerSummaryIpc();
  registerMediaIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
