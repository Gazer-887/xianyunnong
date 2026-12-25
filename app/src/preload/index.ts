import { contextBridge, ipcRenderer } from 'electron';

const api = {
  project: {
    openDialog: () => ipcRenderer.invoke('project:open-dialog'),
    createDialog: () => ipcRenderer.invoke('project:create-dialog'),
    create: (parentDir: string, name: string, projectType: 'novel' | 'script', templateId?: string) =>
      ipcRenderer.invoke('project:create', parentDir, name, projectType, templateId),
    templates: () => ipcRenderer.invoke('template:list'),
    openPath: (rootPath: string) => ipcRenderer.invoke('project:open-path', rootPath),
    recent: () => ipcRenderer.invoke('project:recent'),
    removeRecent: (path: string) => ipcRenderer.invoke('project:remove-recent', path),
    createEntry: (category: string, title: string) =>
      ipcRenderer.invoke('project:create-entry', category, title),
    entries: (category: string) => ipcRenderer.invoke('project:entries', category),
    readFile: (relativePath: string) => ipcRenderer.invoke('project:read-file', relativePath),
    writeFile: (relativePath: string, content: string) =>
      ipcRenderer.invoke('project:write-file', relativePath, content),
    fileVersions: (relativePath: string) =>
      ipcRenderer.invoke('project:file-versions', relativePath),
    deleteEntry: (relativePath: string) => ipcRenderer.invoke('project:delete-entry', relativePath),
    renameEntry: (relativePath: string, newTitle: string) => ipcRenderer.invoke('project:rename-entry', relativePath, newTitle),
    reorder: (category: string, orderedPaths: string[]) =>
      ipcRenderer.invoke('project:reorder', category, orderedPaths),
    saveGroups: (groups: Record<string, string[]>) =>
      ipcRenderer.invoke('project:save-groups', groups),
    restoreVersion: (relativePath: string, oid: string) =>
      ipcRenderer.invoke('project:restore-version', relativePath, oid)
  },
  agent: {
    sessions: () => ipcRenderer.invoke('agent:sessions'),
    sessionGet: (id: string) => ipcRenderer.invoke('agent:session-get', id),
    sessionDelete: (id: string) => ipcRenderer.invoke('agent:session-delete', id),
    sessionRename: (id: string, title: string) => ipcRenderer.invoke('agent:session-rename', id, title),
    run: (req: { sessionId?: string; department: string; message: string; scenario?: string }) =>
      ipcRenderer.invoke('agent:run', req),
    abort: (runId: string) => ipcRenderer.invoke('agent:abort', runId),
    respondApproval: (approvalId: string, approved: boolean) =>
      ipcRenderer.invoke('agent:respond-approval', approvalId, approved),
    runOnEvent: (runId: string, listener: (event: Record<string, unknown>) => void) => {
      const chan = `agent:run-event:${runId}`;
      const wrapped = (_e: unknown, event: Record<string, unknown>) => listener(event);
      ipcRenderer.on(chan, wrapped);
      return () => ipcRenderer.removeListener(chan, wrapped);
    }
  },
  media: {
    generateImage: (prompt: string) => ipcRenderer.invoke('media:generate-image', prompt),
    speak: (text: string, opts?: unknown) => ipcRenderer.invoke('media:speak', text, opts),
    stopSpeak: () => ipcRenderer.invoke('media:stop-speak'),
    voices: () => ipcRenderer.invoke('media:voices'),
    transcribe: (audio: ArrayBuffer, mimeType: string) => ipcRenderer.invoke('media:transcribe', audio, mimeType),
    generateVideo: (prompt: string) => ipcRenderer.invoke('media:generate-video', prompt),
    jobs: () => ipcRenderer.invoke('media:jobs'),
    retryJob: (jobId: string) => ipcRenderer.invoke('media:retry', jobId),
    onJobsChanged: (listener: (jobs: unknown[]) => void) => {
      const w = (_e: unknown, jobs: unknown[]) => listener(jobs);
      ipcRenderer.on('media:jobs-changed', w);
      return () => ipcRenderer.removeListener('media:jobs-changed', w);
    },
    onVideoProgress: (listener: (p: { status: string; sec: number }) => void) => {
      const w = (_e: unknown, p: { status: string; sec: number }) => listener(p);
      ipcRenderer.on('media:video-progress', w);
      return () => ipcRenderer.removeListener('media:video-progress', w);
    }
  },
  options: {
    load: () => ipcRenderer.invoke('options:load'),
    save: (opts: unknown) => ipcRenderer.invoke('options:save', opts)
  },
  summary: {
    generate: (relativePath: string) => ipcRenderer.invoke('summary:generate', relativePath),
    onDelta: (listener: (d: string) => void) => {
      const wrapped = (_e: unknown, d: string) => listener(d);
      ipcRenderer.on('summary:delta', wrapped);
      return () => ipcRenderer.removeListener('summary:delta', wrapped);
    }
  },
  vault: {
    list: () => ipcRenderer.invoke('vault:list'),
    add: () => ipcRenderer.invoke('vault:add'),
    addDirect: (path: string, name?: string) => ipcRenderer.invoke('vault:add-direct', path, name),
    remove: (path: string) => ipcRenderer.invoke('vault:remove', path),
    index: () => ipcRenderer.invoke('vault:index'),
    search: (query: string) => ipcRenderer.invoke('vault:search', query)
  },
  mcp: {
    list: () => ipcRenderer.invoke('mcp:list'),
    save: (servers: unknown[]) => ipcRenderer.invoke('mcp:save', servers),
    status: () => ipcRenderer.invoke('mcp:status'),
    reconnect: () => ipcRenderer.invoke('mcp:reconnect'),
    tools: () => ipcRenderer.invoke('mcp:tools')
  },
  skills: {
    list: () => ipcRenderer.invoke('skills:list'),
    create: (name: string, content: string, trigger?: string) => ipcRenderer.invoke('skills:create', name, content, trigger),
    update: (name: string, content: string, trigger?: string, enabled?: boolean) => ipcRenderer.invoke('skills:update', name, content, trigger, enabled),
    delete: (name: string) => ipcRenderer.invoke('skills:delete', name),
    toggle: (name: string, enabled: boolean) => ipcRenderer.invoke('skills:toggle', name, enabled)
  ,
    memoryList: () => ipcRenderer.invoke('memory:list'),
    memoryAdd: (text: string) => ipcRenderer.invoke('memory:add', text),
    memoryDelete: (id: string) => ipcRenderer.invoke('memory:delete', id),
    builtinList: () => ipcRenderer.invoke('skills:builtin-list'),
    builtinInstall: (name: string) => ipcRenderer.invoke('skills:builtin-install', name),},
  agents: {
    list: () => ipcRenderer.invoke('agents:list'),
    save: (agent: Record<string, unknown>) => ipcRenderer.invoke('agents:save', agent),
    delete: (id: string) => ipcRenderer.invoke('agents:delete', id),
    toggle: (id: string, enabled: boolean) => ipcRenderer.invoke('agents:toggle', id, enabled)
  },
  solutions: {
    list: () => ipcRenderer.invoke('solutions:list'),
    save: (sol: unknown) => ipcRenderer.invoke('solutions:save', sol),
    delete: (id: string) => ipcRenderer.invoke('solutions:delete', id)
  },
  app: {
    openPureChat: (role?: string) => ipcRenderer.invoke('app:open-pure-chat', role),
    /** 未保存保护：渲染层上报脏状态 + 确认关闭 */
    setDirty: (dirty: boolean) => ipcRenderer.send('app:set-dirty', dirty),
    confirmClose: () => ipcRenderer.send('app:confirm-close'),
    requestClose: () => ipcRenderer.send('app:request-close'),
    onCloseRequested: (listener: () => void) => {
      const w = () => listener();
      ipcRenderer.on('app:close-requested', w);
      return () => ipcRenderer.removeListener('app:close-requested', w);
    }
  },
  export: {
    run: (format: 'docx' | 'txt') => ipcRenderer.invoke('export:run', format),
    runDirect: (format: 'docx' | 'txt', targetPath: string) =>
      ipcRenderer.invoke('export:run-direct', format, targetPath)
  },
  knowledge: {
    buildIndex: () => ipcRenderer.invoke('knowledge:build-index'),
    status: () => ipcRenderer.invoke('knowledge:status'),
    search: (query: string) => ipcRenderer.invoke('knowledge:search', query),
    scEnsure: () => ipcRenderer.invoke('smartcontext:ensure'),
    scGenerate: () => ipcRenderer.invoke('smartcontext:generate'),
    scRead: () => ipcRenderer.invoke('smartcontext:read'),
    scOnDelta: (listener: (delta: string) => void) => {
      const wrapped = (_e: unknown, delta: string) => listener(delta);
      ipcRenderer.on('smartcontext:delta', wrapped);
      return () => ipcRenderer.removeListener('smartcontext:delta', wrapped);
    }
  },
  migrate: {
    run: (source: string) => ipcRenderer.invoke('migrate:run', source),
    runDirect: (source: string, srcPath: string, parentDir: string, name?: string) =>
      ipcRenderer.invoke('migrate:run-direct', source, srcPath, parentDir, name)
  },
  llm: {
    settingsGet: () => ipcRenderer.invoke('llm:settings-get'),
    settingsSave: (settings: unknown) => ipcRenderer.invoke('llm:settings-save', settings),
    testConnection: (config: unknown) => ipcRenderer.invoke('llm:test-connection', config),
    listModels: (config: unknown) => ipcRenderer.invoke('llm:list-models', config),
    chatStart: (req: unknown, providerConfig: unknown) =>
      ipcRenderer.invoke('llm:chat-start', req, providerConfig),
    chatAbort: (chatId: string) => ipcRenderer.invoke('llm:chat-abort', chatId),
    chatOnEvent: (chatId: string, listener: (event: unknown) => void) => {
      const chan = `llm:chat-event:${chatId}`;
      const wrapped = (_e: unknown, event: unknown) => listener(event);
      ipcRenderer.on(chan, wrapped);
      return () => ipcRenderer.removeListener(chan, wrapped);
    },
    resolveScenario: (scenario: string) => ipcRenderer.invoke('llm:resolve-scenario', scenario)
  }
};

contextBridge.exposeInMainWorld('api', api);

export type XianApi = typeof api;
