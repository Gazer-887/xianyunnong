import { useEffect, useState } from 'react';
import {
  Modal,
  List,
  Button,
  Input,
  Select,
  Form,
  Space,
  Tag,
  Typography,
  Popconfirm,
  App as AntApp,
  Divider
} from 'antd';
import { PlusOutlined, ApiOutlined, ReloadOutlined, DeleteOutlined, ExperimentOutlined } from '@ant-design/icons';
import { List as AntList } from 'antd';
import type { LLMSettings, ProviderConfigLite, ProviderPreset } from '../../../preload/index.d';

const SCENARIOS = [
  { key: 'writing', label: '写作' },
  { key: 'modification', label: '修改' },
  { key: 'summary', label: '摘要' },
  { key: 'smartContext', label: '智能上下文' }
];

/** 设置面板：自定义模型接入（双协议 + 预设 + 自定义 + 场景路由） */
export default function LLMSettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [settings, setSettings] = useState<LLMSettings | null>(null);
  const [presets, setPresets] = useState<ProviderPreset[]>([]);
  const [editing, setEditing] = useState<ProviderConfigLite | null>(null);
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [mcpServers, setMcpServers] = useState<
    Array<{ name: string; command: string; args?: string[]; enabled?: boolean }>
  >([]);
  const [mcpStatus, setMcpStatus] = useState<
    Array<{ name: string; connected: boolean; tools: number }>
  >([]);
  const [newMcp, setNewMcp] = useState({ name: '', command: '', args: '' });
  const [vaults, setVaults] = useState<Array<{ path: string; name: string; enabled: boolean }>>([]);
  const [vaultBusy, setVaultBusy] = useState(false);

  useEffect(() => {
    if (open) {
      window.api.llm.settingsGet().then(({ settings: s, presets: p }) => {
        setSettings(s);
        setPresets(p);
      });
      window.api.mcp.list().then(setMcpServers).catch(() => {});
      window.api.mcp.status().then(setMcpStatus).catch(() => {});
      window.api.vault.list().then(setVaults).catch(() => {});
    }
  }, [open]);

  const persist = async (next: LLMSettings) => {
    setSettings(next);
    await window.api.llm.settingsSave(next);
  };

  const allModelOptions = () =>
    (settings?.providers ?? []).flatMap((p) =>
      (p.modelsCache ?? []).map((m) => ({ value: `${p.id}:${m.id}`, label: `${p.name} / ${m.label ?? m.id}` }))
    );

  return (
    <Modal
      title="设置 · 模型接入"
      open={open}
      onCancel={onClose}
      width={860}
      footer={null}
      styles={{ body: { maxHeight: '72vh', overflowY: 'auto' } }}
    >
      {!settings ? null : (
        <>
          {/* 快捷键面板 */}
          <Typography.Title level={5} style={{ marginTop: 8 }}>键盘快捷键</Typography.Title>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 24px', fontSize: 12, color: '#6b5f72', marginBottom: 12 }}>
            <div><Typography.Text keyboard>Ctrl+K</Typography.Text> 辅助创作面板</div>
            <div><Typography.Text keyboard>Ctrl+S</Typography.Text> 保存当前章节</div>
            <div><Typography.Text keyboard>Enter</Typography.Text> 对话框发送</div>
            <div><Typography.Text keyboard>Shift+Enter</Typography.Text> 对话框换行</div>
          </div>
          {/* 个性化 · 秘书名称 + 长期记忆 */}
          <Typography.Title level={5} style={{ marginTop: 8 }}>个性化</Typography.Title>
          <div style={{ marginBottom: 16, padding: '10px 14px', background: '#fef8fb', border: '1px solid #f0cee0', borderRadius: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: 13, color: '#6b5f72', minWidth: 76 }}>秘书名称</span>
              <Input
                size="small"
                style={{ width: 200 }}
                placeholder="默认：云绒"
                value={settings?.secretaryName ?? ''}
                maxLength={12}
                onChange={(e) => persist({ ...settings, secretaryName: e.target.value } as LLMSettings)}
              />
              <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                秘书部的称呼与自我介绍将使用此名字
              </Typography.Text>
            </div>
            <div style={{ fontSize: 13, color: '#6b5f72', marginBottom: 6 }}>长期记忆 <Typography.Text type="secondary" style={{ fontSize: 11 }}>（对话中 AI 自动记住你的偏好与称呼，跨工程生效）</Typography.Text></div>
            <MemoryList />
          </div>
          <Typography.Title level={5}>模型服务（自定义 API · key 仅存本地）</Typography.Title>
          <List
            size="small"
            dataSource={settings.providers}
            locale={{ emptyText: '尚未添加模型服务——点下方按钮，选择预设或自定义端点' }}
            renderItem={(p) => (
              <List.Item
                actions={[
                  <Button
                    key="edit"
                    size="small"
                    onClick={() => setEditing({ ...p, extraHeaders: p.extraHeaders ?? {} })}
                  >
                    编辑
                  </Button>,
                  <Popconfirm
                    key="del"
                    title="删除该模型服务？"
                    onConfirm={() =>
                      persist({
                        ...settings,
                        providers: settings.providers.filter((x) => x.id !== p.id)
                      })
                    }
                  >
                    <Button key="del" size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                ]}
              >
                <List.Item.Meta
                  title={
                    <Space>
                      {p.name}
                      <Tag>{p.protocol === 'anthropic' ? 'Anthropic' : p.protocol === 'mock' ? 'Mock' : 'OpenAI 兼容'}</Tag>
                      {(p.modelsCache?.length ?? 0) > 0 && <Tag color="magenta">{p.modelsCache!.length} 模型</Tag>}
                    </Space>
                  }
                  description={p.baseURL || '(未填 baseURL)'}
                />
              </List.Item>
            )}
          />
          <Space style={{ marginTop: 8 }}>
            <Button
              icon={<PlusOutlined />}
              onClick={() => {
                const id = 'prov-' + Date.now().toString(36);
                setEditing({ id, name: '新模型服务', protocol: 'openai-compat', baseURL: '', apiKey: '' });
              }}
            >
              添加模型服务
            </Button>
            <Button
              icon={<ExperimentOutlined />}
              onClick={() =>
                persist({
                  ...settings,
                  providers: [
                    ...settings.providers,
                    {
                      id: 'mock-' + Date.now().toString(36),
                      name: 'Mock（无 key 测试）',
                      protocol: 'mock',
                      baseURL: '',
                      apiKey: ''
                    }
                  ]
                })
              }
            >
              添加 Mock（测试）
            </Button>
          </Space>

          <Divider />
          <Typography.Title level={5}>场景化模型路由</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            四个场景可各自指定模型、温度与推理档位。
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {SCENARIOS.map((s) => {
              const sc = settings.scenarios[s.key] ?? {};
              return (
                <Card key={s.key} size="small" title={s.label}>
                  <Form layout="vertical" size="small">
                    <Form.Item label="默认模型" style={{ marginBottom: 6 }}>
                      <Select
                        allowClear
                        showSearch
                        placeholder="选择模型"
                        options={allModelOptions()}
                        value={sc.defaultModelId}
                        onChange={(v) =>
                          persist({
                            ...settings,
                            scenarios: {
                              ...settings.scenarios,
                              [s.key]: { ...sc, defaultModelId: v }
                            }
                          })
                        }
                      />
                    </Form.Item>
                    <Space>
                      <InputNumber
                        placeholder="温度 0~2"
                        min={0}
                        max={2}
                        step={0.1}
                        value={sc.temperature}
                        onChange={(v) =>
                          persist({
                            ...settings,
                            scenarios: {
                              ...settings.scenarios,
                              [s.key]: { ...sc, temperature: v ?? undefined }
                            }
                          })
                        }
                        style={{ width: 120 }}
                      />
                      <Select
                        placeholder="推理档位"
                        allowClear
                        style={{ width: 130 }}
                        value={sc.reasoningEffort}
                        onChange={(v) =>
                          persist({
                            ...settings,
                            scenarios: {
                              ...settings.scenarios,
                              [s.key]: { ...sc, reasoningEffort: v }
                            }
                          })
                        }
                        options={['minimal', 'low', 'medium', 'high'].map((x) => ({ value: x, label: x }))}
                      />
                    </Space>
                  </Form>
                </Card>
              );
            })}
          </div>
          <Divider />
          <Typography.Title level={5}>向量检索 Embedding（RAG 语义模式）</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            配置后语义检索走向量余弦；未配置则自动降级为关键词匹配（零成本可用）。
          </p>
          <Space wrap>
            <Select
              allowClear
              placeholder="服务商"
              style={{ minWidth: 180 }}
              value={settings.embedding?.providerId}
              onChange={(v) => persist({ ...settings, embedding: { ...(settings.embedding ?? {}), providerId: v } })}
              options={settings.providers.map((p) => ({ value: p.id, label: p.name }))}
            />
            <Input
              placeholder="embedding 模型（如 embedding-3）"
              style={{ width: 240 }}
              value={settings.embedding?.model}
              onChange={(e) => persist({ ...settings, embedding: { ...(settings.embedding ?? {}), model: e.target.value } })}
            />
          </Space>
          <Divider />
          <Typography.Title level={5}>图片生成</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            需服务商支持 /images/generations（OpenAI DALL·E / 火山方舟 Seedream / 通义万相等）。
          </p>
          <Space wrap>
            <Select
              allowClear
              placeholder="服务商"
              style={{ minWidth: 180 }}
              value={settings.imageGen?.providerId}
              onChange={(v) => persist({ ...settings, imageGen: { ...(settings.imageGen ?? { model: '' }), providerId: v } })}
              options={settings.providers.map((p) => ({ value: p.id, label: p.name }))}
            />
            <Input
              placeholder="生图模型（如 dall-e-3 / doubao-seedream）"
              style={{ width: 260 }}
              value={settings.imageGen?.model}
              onChange={(e) => persist({ ...settings, imageGen: { ...(settings.imageGen ?? {}), model: e.target.value } })}
            />
          </Space>
          <Divider />
          <Typography.Title level={5}>语音输入 STT</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            录音后调用 /audio/transcriptions 转写（OpenAI Whisper / 智谱 / 百炼等）。纯本地合规，不走浏览器联网语音服务。
          </p>
          <Space wrap>
            <Select
              allowClear
              placeholder="服务商"
              style={{ minWidth: 180 }}
              value={settings.stt?.providerId}
              onChange={(v) => persist({ ...settings, stt: { ...(settings.stt ?? {}), providerId: v } })}
              options={settings.providers.map((p) => ({ value: p.id, label: p.name }))}
            />
            <Input
              placeholder="转写模型（如 whisper-1）"
              style={{ width: 220 }}
              value={settings.stt?.model}
              onChange={(e) => persist({ ...settings, stt: { ...(settings.stt ?? {}), model: e.target.value } })}
            />
          </Space>
          <Divider />
          <Typography.Title level={5}>MCP 服务（挂任意 server）</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            以 stdio 方式连接 MCP server，其工具自动注册进智能体（名称前缀 mcp__server__tool）。
          </p>
          <List
            size="small"
            dataSource={mcpServers}
            locale={{ emptyText: '尚未配置 MCP server' }}
            renderItem={(s) => {
              const st = mcpStatus.find((x) => x.name === s.name);
              return (
                <List.Item
                  actions={[
                    <Button
                      key="del"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={async () => {
                        const next = mcpServers.filter((x) => x.name !== s.name);
                        setMcpServers(next);
                        await window.api.mcp.save(next);
                        setMcpStatus(await window.api.mcp.status());
                      }}
                    />
                  ]}
                >
                  <List.Item.Meta
                    title={
                      <Space>
                        {s.name}
                        <Tag color={st?.connected ? 'green' : 'default'}>
                          {st?.connected ? `已连接 · ${st.tools} 工具` : '未连接'}
                        </Tag>
                      </Space>
                    }
                    description={
                      <span style={{ fontSize: 12 }}>
                        {s.command} {(s.args ?? []).join(' ')}
                      </span>
                    }
                  />
                </List.Item>
              );
            }}
          />
          <Space style={{ marginTop: 8 }} wrap>
            <Input
              size="small"
              placeholder="名称"
              style={{ width: 110 }}
              value={newMcp.name}
              onChange={(e) => setNewMcp({ ...newMcp, name: e.target.value })}
            />
            <Input
              size="small"
              placeholder="命令（如 npx）"
              style={{ width: 130 }}
              value={newMcp.command}
              onChange={(e) => setNewMcp({ ...newMcp, command: e.target.value })}
            />
            <Input
              size="small"
              placeholder="参数（空格分隔）"
              style={{ width: 260 }}
              value={newMcp.args}
              onChange={(e) => setNewMcp({ ...newMcp, args: e.target.value })}
            />
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={async () => {
                if (!newMcp.name || !newMcp.command) return;
                const next = [
                  ...mcpServers,
                  {
                    name: newMcp.name,
                    command: newMcp.command,
                    args: newMcp.args.split(/\s+/).filter(Boolean),
                    enabled: true
                  }
                ];
                setMcpServers(next);
                await window.api.mcp.save(next);
                setMcpStatus(await window.api.mcp.status());
                setNewMcp({ name: '', command: '', args: '' });
                message.success('已添加并尝试连接');
              }}
            >
              添加
            </Button>
            <Button
              size="small"
              icon={<ReloadOutlined />}
              onClick={async () => {
                setMcpStatus(await window.api.mcp.reconnect());
                message.success('已重连');
              }}
            >
              重连
            </Button>
          </Space>
          <Divider />
          <Typography.Title level={5}>Obsidian vault 挂载（原位只读检索）</Typography.Title>
          <p style={{ color: '#8e8296', fontSize: 12, marginTop: 0 }}>
            挂载后智能体可检索 vault 内笔记作为写作参考——不复制、不修改 vault（索引存应用数据目录）。
          </p>
          <List
            size="small"
            dataSource={vaults}
            locale={{ emptyText: '尚未挂载 vault' }}
            renderItem={(v) => (
              <List.Item
                actions={[
                  <Button
                    key="del"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={async () => {
                      await window.api.vault.remove(v.path);
                      setVaults(await window.api.vault.list());
                    }}
                  />
                ]}
              >
                <List.Item.Meta
                  title={<Space>{v.name}</Space>}
                  description={<span style={{ fontSize: 12 }}>{v.path}</span>}
                />
              </List.Item>
            )}
          />
          <Space style={{ marginTop: 8 }}>
            <Button
              size="small"
              icon={<PlusOutlined />}
              onClick={async () => {
                const m = await window.api.vault.add();
                if (m) {
                  setVaults(await window.api.vault.list());
                  message.success(`已挂载 ${m.name}，正在建索引…`);
                }
              }}
            >
              挂载 vault
            </Button>
            <Button
              size="small"
              loading={vaultBusy}
              icon={<ReloadOutlined />}
              onClick={async () => {
                setVaultBusy(true);
                const r = await window.api.vault.index();
                setVaultBusy(false);
                message.success(
                  r.length ? r.map((x) => `${x.name}: ${x.files} 篇/${x.chunks} 片段`).join('，') : '无已挂载 vault'
                );
              }}
            >
              重建 vault 索引
            </Button>
          </Space>
          <Divider />
          <Form layout="inline">
            <Form.Item label="全局兜底模型">
              <Select
                allowClear
                showSearch
                style={{ minWidth: 280 }}
                placeholder="场景未配置时使用"
                options={allModelOptions()}
                value={settings.fallbackModelId}
                onChange={(v) => persist({ ...settings, fallbackModelId: v })}
              />
            </Form.Item>
          </Form>
        </>
      )}

      {/* Provider 编辑弹窗 */}
      <Modal
        title="模型服务编辑"
        open={!!editing}
        onCancel={() => setEditing(null)}
        onOk={async () => {
          if (!editing || !settings) return;
          const exists = settings.providers.some((p) => p.id === editing.id);
          await persist({
            ...settings,
            providers: exists
              ? settings.providers.map((p) => (p.id === editing.id ? editing : p))
              : [...settings.providers, editing]
          });
          setEditing(null);
          message.success('已保存');
        }}
        width={560}
      >
        {editing && (
          <Form layout="vertical">
            <Form.Item label="快速预设">
              <Select
                placeholder="选择预设自动填入 baseURL"
                options={presets.map((p) => ({ value: p.name, label: p.name }))}
                onChange={(name) => {
                  const preset = presets.find((p) => p.name === name);
                  if (preset)
                    setEditing({
                      ...editing,
                      name: preset.name,
                      protocol: preset.protocol as ProviderConfigLite['protocol'],
                      baseURL: preset.baseURL
                    });
                }}
              />
            </Form.Item>
            <Form.Item label="名称" required>
              <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Form.Item>
            <Form.Item label="协议">
              <Select
                value={editing.protocol}
                onChange={(v) => setEditing({ ...editing, protocol: v })}
                options={[
                  { value: 'openai-compat', label: 'OpenAI 兼容（覆盖绝大多数厂商）' },
                  { value: 'anthropic', label: 'Anthropic 官方协议' }
                ]}
              />
            </Form.Item>
            <Form.Item label="Base URL" required={editing.protocol !== 'anthropic'}>
              <Input
                placeholder="https://…/v1"
                value={editing.baseURL}
                onChange={(e) => setEditing({ ...editing, baseURL: e.target.value })}
              />
            </Form.Item>
            <Form.Item
              label="API Key（仅存本地，不上传）"
              required={editing.protocol !== 'mock'}
            >
              <Input.Password
                placeholder="sk-…"
                value={editing.apiKey}
                onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
                autoComplete="new-password"
              />
            </Form.Item>
            <Space style={{ marginBottom: 12 }}>
              <Button
                icon={<ApiOutlined />}
                loading={testing}
                onClick={async () => {
                  setTesting(true);
                  const r = await window.api.llm.testConnection(editing);
                  setTesting(false);
                  r.ok
                    ? message.success(`${r.message}（${r.latencyMs}ms）`)
                    : message.error(`连接失败：${r.message}`);
                }}
              >
                测试连接
              </Button>
              <Button
                icon={<ReloadOutlined />}
                loading={loadingModels}
                onClick={async () => {
                  setLoadingModels(true);
                  const r = await window.api.llm.listModels(editing);
                  setLoadingModels(false);
                  if (r.ok) {
                    setEditing({ ...editing, modelsCache: r.models });
                    message.success(`拉取到 ${r.models.length} 个模型`);
                  } else {
                    message.error(`拉取失败：${r.error}`);
                  }
                }}
              >
                拉取模型列表
              </Button>
            </Space>
            {(editing.modelsCache?.length ?? 0) > 0 && (
              <div style={{ maxHeight: 160, overflowY: 'auto', fontSize: 12, color: '#6b5f72' }}>
                {editing.modelsCache!.map((m) => (
                  <div key={m.id}>{m.label ?? m.id}</div>
                ))}
              </div>
            )}
          </Form>
        )}
      </Modal>
    </Modal>
  );
}

function Card(props: { key?: string; size?: 'small'; title?: string; children?: React.ReactNode }) {
  return (
    <div
      key={props.key}
      style={{ border: '1px solid #efe9f0', borderRadius: 8, padding: 12, background: '#fbf8fb' }}
    >
      {props.title && <div style={{ fontWeight: 600, marginBottom: 8, fontSize: 13 }}>{props.title}</div>}
      {props.children}
    </div>
  );
}

function InputNumber(props: {
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  value?: number;
  onChange?: (v: number | null) => void;
  style?: React.CSSProperties;
}) {
  return (
    <Input
      placeholder={props.placeholder}
      style={props.style}
      value={props.value ?? ''}
      onChange={(e) => {
        const n = parseFloat(e.target.value);
        props.onChange?.(isNaN(n) ? null : n);
      }}
    />
  );
}


/** 个性化 · 记忆列表（查看/删除；写入走对话中 AI 的 remember 工具） */
function MemoryList() {
  const { message } = AntApp.useApp();
  const [items, setItems] = useState<Array<{ id: string; text: string; createdAt: number }>>([]);
  const load = () => { window.api.skills.memoryList().then(setItems).catch(() => setItems([])); };
  useEffect(() => { load(); }, []);
  return items.length === 0 ? (
    <Typography.Text type='secondary' style={{ fontSize: 12 }}>暂无记忆——对话中告诉 AI「记住我喜欢××」即可。</Typography.Text>
  ) : (
    <AntList
      size='small'
      dataSource={items}
      style={{ maxWidth: 620, background: '#fff', borderRadius: 8 }}
      renderItem={(m) => (
        <AntList.Item
          actions={[
            <Button key='del' size='small' type='text' danger icon={<DeleteOutlined />}
              onClick={async () => { await window.api.skills.memoryDelete(m.id); load(); }} />
          ]}
        >
          <span style={{ fontSize: 12 }}>{m.text}</span>
        </AntList.Item>
      )}
    />
  );
}
