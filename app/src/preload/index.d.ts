export interface ProjectProjection {
  rootPath: string;
  meta: {
    schemaVersion: number;
    name: string;
    projectType: 'novel' | 'script';
    chapters: Entry[];
    outline: Entry[];
    roles: Entry[];
    objects: Entry[];
    rules: Entry[];
    inspirations: Entry[];
    materials: Entry[];
    records: Entry[];
    assets: Entry[];
  };
}

export interface Entry {
  id: string;
  title: string;
  relativePath: string;
  createdAt: number;
  updatedAt: number;
  summary?: string;
  status?: 'draft' | 'synopsis';
  isSmartContext?: boolean;
  smartContextPrompt?: string;
}

export interface RecentProject {
  id: string;
  name: string;
  path: string;
  projectType: 'novel' | 'script';
  createdAt: number;
  lastOpenedAt: number;
}

export interface XianApi {
  project: {
    openDialog: () => Promise<ProjectProjection | null>;
    createDialog: () => Promise<{ parentDir: string } | null>;
    create: (
      parentDir: string,
      name: string,
      projectType: 'novel' | 'script',
      templateId?: string
    ) => Promise<ProjectProjection>;
    templates: () => Promise<Array<{ id: string; kind: string; lang: string; label: string }>>;
    openPath: (rootPath: string) => Promise<ProjectProjection>;
    recent: () => Promise<RecentProject[]>;
    removeRecent: (path: string) => Promise<void>;
    createEntry: (category: string, title: string) => Promise<Entry>;
    entries: (category: string) => Promise<Entry[]>;
    readFile: (relativePath: string) => Promise<string>;
    writeFile: (relativePath: string, content: string) => Promise<boolean>;
    fileVersions: (
      relativePath: string
    ) => Promise<Array<{ oid: string; commitMessage: string; timestamp: number }>>;
    deleteEntry: (relativePath: string) => Promise<boolean>;
    renameEntry: (relativePath: string, newTitle: string) => Promise<string>;
    reorder: (category: string, orderedPaths: string[]) => Promise<boolean>;
    saveGroups: (groups: Record<string, string[]>) => Promise<boolean>;
    restoreVersion: (relativePath: string, oid: string) => Promise<{ ok: boolean; message: string }>;
  };
  agent: {
    sessions: () => Promise<Array<Record<string, unknown>>>;
    sessionGet: (id: string) => Promise<Record<string, unknown> | null>;
    sessionDelete: (id: string) => Promise<boolean>;
    sessionRename: (id: string, title: string) => Promise<boolean>;
    run: (req: {
      sessionId?: string;
      department: 'editorial' | 'secretary';
      message: string;
      scenario?: string;
      agentRole?: string;
      pureChat?: boolean;
      skills?: string[];
    }) => Promise<{ runId: string; sessionId: string }>;
    abort: (runId: string) => Promise<boolean>;
    respondApproval: (approvalId: string, approved: boolean) => Promise<boolean>;
    runOnEvent: (
      runId: string,
      listener: (event: Record<string, unknown>) => void
    ) => () => void;
  };
  media: {
    generateImage: (prompt: string) => Promise<boolean>;
    speak: (text: string, opts?: { voice?: string; rate?: number }) => Promise<boolean>;
    stopSpeak: () => Promise<boolean>;
    voices: () => Promise<string[]>;
    transcribe: (audio: ArrayBuffer, mimeType: string) => Promise<{ text: string; provider: string; model: string }>;
    generateVideo: (prompt: string) => Promise<boolean>;
    onVideoProgress: (listener: (p: { status: string; sec: number; jobId?: string }) => void) => () => void;
    jobs: () => Promise<
      Array<{
        id: string;
        kind: 'image' | 'video' | 'audio';
        prompt: string;
        status: 'running' | 'done' | 'failed';
        error?: string;
        resultPath?: string;
        createdAt: number;
        updatedAt: number;
      }>
    >;
    retryJob: (jobId: string) => Promise<boolean>;
    onJobsChanged: (listener: (jobs: unknown[]) => void) => () => void;
  };
  options: {
    load: () => Promise<Record<string, boolean>>;
    save: (opts: Record<string, boolean>) => Promise<boolean>;
  };
  summary: {
    generate: (relativePath: string) => Promise<{ summary: string; chars: number }>;
    onDelta: (listener: (d: string) => void) => () => void;
  };
  vault: {
    list: () => Promise<Array<{ path: string; name: string; enabled: boolean }>>;
    add: () => Promise<{ path: string; name: string; enabled: boolean } | null>;
    addDirect: (path: string, name?: string) => Promise<{ path: string; name: string; enabled: boolean } | null>;
    remove: (path: string) => Promise<boolean>;
    index: () => Promise<Array<{ name: string; files: number; chunks: number }>>;
    search: (query: string) => Promise<Array<{ vault: string; relativePath: string; score: number; snippet: string }>>;
  };
  mcp: {
    list: () => Promise<
      Array<{ name: string; command: string; args?: string[]; env?: Record<string, string>; enabled?: boolean }>
    >;
    save: (servers: unknown[]) => Promise<boolean>;
    status: () => Promise<Array<{ name: string; enabled: boolean; connected: boolean; tools: number }>>;
    reconnect: () => Promise<Array<{ name: string; enabled: boolean; connected: boolean; tools: number }>>;
    tools: () => Promise<Array<{ name: string; description: string; server: string; tool: string }>>;
  };
  skills: {
    list: () => Promise<Array<{ id: string; name: string; relativePath: string; content: string; trigger?: string; enabled: boolean }>>;
    create: (name: string, content: string, trigger?: string) => Promise<unknown>;
    update: (name: string, content: string, trigger?: string, enabled?: boolean) => Promise<boolean>;
    delete: (name: string) => Promise<boolean>;
    toggle: (name: string, enabled: boolean) => Promise<boolean>;
    memoryList: () => Promise<Array<{ id: string; text: string; createdAt: number }>>;
    memoryAdd: (text: string) => Promise<{ id: string; text: string; createdAt: number }>;
    memoryDelete: (id: string) => Promise<boolean>;
    builtinList: () => Promise<Array<{ name: string; size: number; description: string }>>;
    builtinInstall: (name: string) => Promise<{ ok: boolean; message: string }>;
  };
  agents: {
    list: () => Promise<Array<{ id: string; name: string; description: string; systemPrompt: string; skills: string[]; enabled: boolean; isBuiltin: boolean; department: string }>>;
    save: (agent: Record<string, unknown>) => Promise<boolean>;
    delete: (id: string) => Promise<boolean>;
    toggle: (id: string, enabled: boolean) => Promise<boolean>;
  };
  solutions: {
    list: () => Promise<Array<{ id: string; name: string; description: string; agents: string[]; skills: string[]; createdAt: number }>>;
    save: (sol: Record<string, unknown>) => Promise<boolean>;
    delete: (id: string) => Promise<boolean>;
  };
  app: {
    openPureChat: (role?: string) => Promise<boolean>;
    setDirty: (dirty: boolean) => void;
    confirmClose: () => void;
    requestClose: () => void;
    onCloseRequested: (listener: () => void) => () => void;
  };
  export: {
    run: (format: 'docx' | 'txt') => Promise<{ canceled?: boolean; ok?: boolean; path?: string; chars?: number }>;
    runDirect: (
      format: 'docx' | 'txt',
      targetPath: string
    ) => Promise<{ ok: boolean; path: string; chars: number }>;
  };
  knowledge: {
    buildIndex: () => Promise<{ chunks: number; embedded: boolean; model: string }>;
    status: () => Promise<
      | null
      | { exists: false }
      | { exists: true; chunks: number; embedded: boolean; model: string; createdAt: number }
    >;
    search: (query: string) => Promise<{
      hits: Array<{
        relativePath: string;
        title: string;
        category: string;
        line: number;
        score: number;
        snippet: string;
      }>;
      mode: 'vector' | 'keyword';
    }>;
    scEnsure: () => Promise<{ relativePath: string; prompt: string }>;
    scGenerate: () => Promise<{ relativePath: string; chars: number }>;
    scRead: () => Promise<string>;
    scOnDelta: (listener: (delta: string) => void) => () => void;
  };
  migrate: {
    run: (source: 'st' | 'vault') => Promise<{
      canceled?: boolean;
      ok?: boolean;
      project?: ProjectProjection;
      stats?: Record<string, number>;
    }>;
    runDirect: (
      source: 'st' | 'vault',
      srcPath: string,
      parentDir: string,
      name?: string
    ) => Promise<{ ok?: boolean; project?: ProjectProjection; stats?: Record<string, number> }>;
  };
  llm: {
    settingsGet: () => Promise<{ settings: LLMSettings; presets: ProviderPreset[] }>;
    settingsSave: (settings: LLMSettings) => Promise<boolean>;
    testConnection: (config: ProviderConfigLite) => Promise<{ ok: boolean; message: string; latencyMs: number }>;
    listModels: (
      config: ProviderConfigLite
    ) => Promise<{ ok: true; models: Array<{ id: string; label?: string }> } | { ok: false; error: string }>;
    chatStart: (req: ChatRequestLite, providerConfig: ProviderConfigLite) => Promise<{ chatId: string }>;
    chatAbort: (chatId: string) => Promise<boolean>;
    chatOnEvent: (chatId: string, listener: (event: unknown) => void) => () => void;
    resolveScenario: (
      scenario: string
    ) => Promise<{ modelId: string; scenarioConfig: unknown; providerConfig: ProviderConfigLite } | null>;
  };
}

export interface LLMSettings {
  providers: ProviderConfigLite[];
  imageGen?: { providerId?: string; model: string; size?: string };
  stt?: { providerId?: string; model?: string };
  videoGen?: { providerId?: string; model: string; seconds?: string; size?: string; aspectRatio?: string };
  embedding?: { providerId?: string; model?: string };
  scenarios: Record<string, { defaultModelId?: string; temperature?: number; reasoningEffort?: string }>;
  fallbackModelId?: string;
  secretaryName?: string;
}

export interface ProviderConfigLite {
  id: string;
  name: string;
  protocol: 'openai-compat' | 'anthropic' | 'mock';
  baseURL: string;
  apiKey: string;
  extraHeaders?: Record<string, string>;
  modelsCache?: Array<{ id: string; label?: string }>;
}

export interface ProviderPreset {
  name: string;
  protocol: string;
  baseURL: string;
}

export interface ChatRequestLite {
  model: string;
  messages: Array<{ role: string; content: unknown }>;
  temperature?: number;
  reasoningEffort?: string;
  maxTokens?: number;
}

declare global {
  interface Window {
    api: XianApi;
  }
}
