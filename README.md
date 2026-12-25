# 纤云弄（xianyunnong）

本地优先的 AI 小说写作工作台，基于 Electron + React + TypeScript 构建的 Windows 桌面应用。

## 特性

- **目录即工程**：每个小说工程就是一个普通文件夹，章节、大纲、角色、设定等全部是可读的 Markdown 文件，元数据保存在 `xianyunnong.json`，Obsidian 等外部工具可直接打开。
- **AI 对话写作**：编辑部（主智能体 / 创作总编 / 初稿写手 / 润色 / 审稿）与秘书部多角色协作；写入文件前先弹审批卡，带 diff 预览，确认后才落盘。
- **自定义模型接入**：支持 OpenAI 兼容与 Anthropic 双协议，内置常见厂商预设，可填任意 baseURL / Key；写作、修改、摘要、智能上下文四个场景可分别指定模型与温度。
- **知识库**：本地语义检索 + RAG 上下文注入、全文问答、智能上下文提炼；配置 Embedding 模型后启用向量排序，未配置时以关键词模式降级；可挂载 Obsidian vault 作为只读知识源。
- **写作体验**：MDX 富文本编辑器、版本历史与回滚、保存状态与未保存保护、冲突检测、写作选项开关、技能与方案系统、键盘快捷键。
- **本地模板库**：基础工程与分析工程两套模板，覆盖六种界面语言。
- **一键建工程**：从 SillyTavern 导出包或 Obsidian vault 导入生成新工程（读取复制，不动原件）。
- **其他**：docx / TXT 导出、图片 / 视频生成、语音输入（STT）与朗读（TTS）、MCP 工具接入、通知中心、媒体任务台、六语言界面（简体中文 / 繁體中文 / English / 日本語 / Deutsch / Español）。
- **纯本地**：无账号体系、无云端同步、无遥测；API Key 仅保存在本机。

## 技术栈

Electron 35 · React 19 · TypeScript 5 · Vite 6 · electron-vite · Ant Design 6 · MDXEditor · isomorphic-git

## 目录结构

```
.
├── app/                  # Electron 应用
│   ├── src/main/         # 主进程：工程、LLM、agent、知识库、MCP、迁移、版本管理等
│   ├── src/preload/      # 预加载桥接
│   ├── src/renderer/     # 渲染层（React）
│   └── resources/        # 内置模板与技能
├── packages/schema/      # 工程格式 Schema（@xianyunnong/schema）
├── assets/brand/         # 应用图标
└── docs/                 # 使用说明书
```

## 开发与构建

要求：Node.js 20+ 与 npm。

```bash
cd app
npm install
npm run dev        # 启动开发模式
npm run typecheck  # 类型检查
npm run build      # 构建
npm run dist       # 打包 Windows 安装包（NSIS）
```

## 数据存储

- 工程：用户自选目录（Markdown + `xianyunnong.json`）
- 设置与密钥：`%APPDATA%\纤云弄\settings.json`（仅本机）
- 会话历史：工程内 `.xianyunnong\sessions\`
- 版本快照：工程内 `.git`（本机 Git，无远端）

## 使用说明

详见 [docs/纤云弄使用说明书.md](docs/纤云弄使用说明书.md)。

## 许可证

[MIT](LICENSE)
