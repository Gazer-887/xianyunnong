import { ipcMain } from 'electron';
import {
  loadMcpConfigs,
  saveMcpConfigs,
  mcpStatus,
  connectAllMcp,
  disconnectAllMcp,
  mcpToolDefs
} from '../agent/mcp-client';

export function registerMcpIpc(): void {
  ipcMain.handle('mcp:list', async () => loadMcpConfigs());
  ipcMain.handle('mcp:save', async (_e, servers: unknown[]) => {
    await saveMcpConfigs(servers as never);
    disconnectAllMcp();
    await connectAllMcp();
    return true;
  });
  ipcMain.handle('mcp:status', async () => mcpStatus());
  ipcMain.handle('mcp:reconnect', async () => {
    disconnectAllMcp();
    await connectAllMcp();
    return mcpStatus();
  });
  ipcMain.handle('mcp:tools', async () => mcpToolDefs());
}
