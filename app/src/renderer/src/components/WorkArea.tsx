import { useEffect, useRef, useState } from 'react';
import { Button, Card, Input, Modal, Radio, Empty, Drawer, Timeline, App as AntApp, Select, Switch, Tooltip, Typography } from 'antd';
import { FolderOpenOutlined, FormOutlined, HistoryOutlined, SettingOutlined, FileTextOutlined, FileDoneOutlined, FileSyncOutlined } from '@ant-design/icons';
import type { ProjectProjection, RecentProject } from '../../../preload/index.d';
import TodaySuggestions from './TodaySuggestions';
import MarkdownEditor from './MarkdownEditor';
import Markdown from './Markdown';

interface Props {
  project: ProjectProjection | null;
  onProjectChange: (p: ProjectProjection | null) => void;
}

/** 中间内容区：无工程 → 欢迎页（打开/新建/最近）；有工程 → 简版编辑器 */
export default function WorkArea({ project, onProjectChange }: Props) {
  const [recent, setRecent] = useState<RecentProject[]>([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'novel' | 'script'>('novel');
  const [templates, setTemplates] = useState<Array<{ id: string; label: string }>>([]);
  const [templateId, setTemplateId] = useState<string | undefined>(undefined);
  const [openEntry, setOpenEntry] = useState<{ title: string; relativePath: string } | null>(null);
  const [content, setContent] = useState('');
  const [contentLoading, setContentLoading] = useState(false);
  const [versions, setVersions] = useState<Array<{ oid: string; commitMessage: string; timestamp: number }>>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { message } = AntApp.useApp();
  const [saveStatus, setSaveStatus] = useState<'saved'|'saving'|'unsaved'>('saved');
  // 未保存保护 + 冲突检测
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [conflict, setConflict] = useState<{ disk: string; local: string } | null>(null);
  const pendingEntryRef = useRef<{ title: string; relativePath: string } | null>(null);
  const openEntryRef = useRef<{ title: string; relativePath: string } | null>(null);
  const contentRef = useRef('');
  const baselineRef = useRef('');
  const saveStatusRef = useRef<'saved'|'saving'|'unsaved'>('saved');
  useEffect(() => { saveStatusRef.current = saveStatus; }, [saveStatus]);
  useEffect(() => { openEntryRef.current = openEntry; }, [openEntry]);
  useEffect(() => { contentRef.current = content; }, [content]);
  const [chapterStatus, setChapterStatus] = useState<'draft'|'synopsis'>('synopsis');
  const [showWritingOptions, setShowWritingOptions] = useState(false);
  const [writingOpts, setWritingOpts] = useState<Record<string, boolean>>({});
  const [selectedText, setSelectedText] = useState('');
  // 智能补充
  const [smartFill, setSmartFill] = useState<{ open: boolean; loading: boolean; text: string } | null>(null);

  useEffect(() => {
    window.api.options?.load().then((o: Record<string, boolean>) => setWritingOpts(o)).catch(() => {});
  }, []);

  const toggleOption = async (key: string, v: boolean) => {
    const next = { ...writingOpts, [key]: v };
    setWritingOpts(next);
    await window.api.options?.save(next);
  };

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (saveStatus === 'unsaved' || saveStatus === 'saving') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveStatus]);

  // 未保存保护：脏状态上报主进程（close 拦截依据）
  useEffect(() => {
    window.api.app?.setDirty?.(saveStatus === 'unsaved' || saveStatus === 'saving');
  }, [saveStatus]);

  useEffect(() => {
    window.api.project.recent().then(setRecent).catch(() => setRecent([]));
    window.api.project.templates().then(setTemplates).catch(() => setTemplates([]));
  }, [project]);

  const runMigrate = async (source: 'st' | 'vault') => {
    const r = await window.api.migrate.run(source);
    if (r.ok && r.project) {
      onProjectChange(r.project);
      const statText = r.stats ? Object.entries(r.stats).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join('，') : '';
      console.log('迁移完成：', statText);
    }
  };

  useEffect(() => {
    const loadEntry = async (entry: { title: string; relativePath: string }) => {
      setOpenEntry(entry);
      // 内容加载完成前不挂载编辑器，确保 MDX 首挂载即带正文
      setContentLoading(true);
      try {
        const text = await window.api.project.readFile(entry.relativePath);
        setContent(text);
        baselineRef.current = text; // 冲突检测基线
      } finally {
        setContentLoading(false);
      }
    };
    const handler = async (e: Event) => {
      const entry = (e as CustomEvent).detail as { title: string; relativePath: string };
      // 离开警告：有未保存修改时切换条目先确认
      if (saveStatusRef.current === 'unsaved') {
        pendingEntryRef.current = entry;
        setLeaveConfirmOpen(true);
        return;
      }
      void loadEntry(entry);
    };
    window.addEventListener('open-entry', handler);
    // Ctrl+S（App 快捷键）→ app:save：执行保存（与编辑器 onSave 同一逻辑）
    const saveCurrent = async () => {
      const entry = openEntryRef.current;
      if (!entry) return;
      setSaveStatus('saving');
      try {
        const disk = await window.api.project.readFile(entry.relativePath).catch(() => '');
        const local = contentRef.current;
        if (baselineRef.current && disk !== baselineRef.current && disk !== local) {
          setConflict({ disk, local });
          setSaveStatus('unsaved');
          return;
        }
        await window.api.project.writeFile(entry.relativePath, local);
        baselineRef.current = local;
        setSaveStatus('saved');
      } catch { setSaveStatus('unsaved'); }
    };
    window.addEventListener('app:save', saveCurrent);
    // 保存后关闭（主进程 close 拦截 → 渲染层确认 → 此处落盘）
    const saveClose = async () => {
      if (openEntryRef.current) {
        await saveCurrent();
        if (saveStatusRef.current !== 'saved') return; // 冲突/失败则不关，用户决定
      }
      window.api.app?.confirmClose?.();
    };
    window.addEventListener('app:save-before-close', saveClose);
    return () => {
      window.removeEventListener('open-entry', handler);
      window.removeEventListener('app:save', saveCurrent);
      window.removeEventListener('app:save-before-close', saveClose);
    };
  }, []);

  if (!project) {
    return (
      <main style={{ flex: 1, overflowY: 'auto', padding: '48px 60px' }}>
        {!localStorage.getItem('xian-guide-seen') && (
          <Card size='small' style={{ maxWidth: 560, marginBottom: 20, background: '#fef8fb', borderColor: '#f0cee0' }}>
            <Typography.Text strong style={{ fontSize: 13 }}>👋 欢迎使用纤云弄</Typography.Text>
            <div style={{ fontSize: 12, color: '#8e8296', marginTop: 6, lineHeight: 1.7 }}>
              1. 点「新建工程」创建你的小说工程（或从 SillyTavern / Obsidian 导入）<br/>
              2. 右侧编辑部对话写作，AI 会通过审批 diff 落盘<br/>
              3. 知识页建索引后，AI 自动引用前文与设定<br/>
              4. 设置页配置自定义模型 API（key 仅存本地）
            </div>
            <Button size='small' style={{ marginTop: 8 }}
              onClick={() => { localStorage.setItem('xian-guide-seen', '1'); (window.location.reload)(); }}>
              知道了
            </Button>
          </Card>
        )}
        <h2 style={{ marginBottom: 4 }}>纤云弄</h2>
        <p style={{ color: '#8e8296', marginBottom: 28 }}>本地优先的 AI 小说写作工作台</p>
        <div style={{ display: 'flex', gap: 16, marginBottom: 12 }}>
          <Button type="primary" size="large" icon={<FolderOpenOutlined />} onClick={() => window.api.project.openDialog().then((p) => p && onProjectChange(p))}>
            打开工程
          </Button>
          <Button size="large" icon={<FormOutlined />} onClick={() => setCreating(true)}>
            新建工程
          </Button>
        </div>
        <div style={{ display: 'flex', gap: 12, marginBottom: 36, flexWrap: 'wrap' }}>
          <span style={{ color: '#a09aac', fontSize: 12, alignSelf: 'center' }}>一键建工程：</span>
          <Button size="small" onClick={() => runMigrate('st')}>从 SillyTavern 导出包</Button>
          <Button size="small" onClick={() => runMigrate('vault')}>从 Obsidian vault</Button>
        </div>
        {recent.length > 0 && (
          <>
            <h4 style={{ color: '#6b5f72', marginBottom: 10 }}>最近工程</h4>
            {recent.map((r) => (
              <Card
                key={r.path}
                size="small"
                hoverable
                style={{ maxWidth: 420, marginBottom: 8 }}
                onClick={async () => onProjectChange(await window.api.project.openPath(r.path))}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, color: '#d6609c', background: '#fce7f0', borderRadius: 6, padding: '2px 6px' }}>
                    {r.projectType === 'novel' ? '小说' : '剧本'}
                  </span>
                  <strong style={{ flex: 1 }}>{r.name}</strong>
                  <span style={{ fontSize: 11, color: '#a09aac' }}>
                    {new Date(r.lastOpenedAt).toLocaleString()}
                  </span>
                </div>
              </Card>
            ))}
          </>
        )}
        <Modal
          title="新建工程"
          open={creating}
          onCancel={() => setCreating(false)}
          onOk={async () => {
            if (!newName.trim()) return;
            const loc = await window.api.project.createDialog();
            if (!loc) return;
            const p = await window.api.project.create(loc.parentDir, newName.trim(), newType, templateId);
            setCreating(false);
            setNewName('');
            onProjectChange(p);
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Radio.Group value={newType} onChange={(e) => setNewType(e.target.value)}>
              <Radio.Button value="novel">小说</Radio.Button>
              <Radio.Button value="script">剧本</Radio.Button>
            </Radio.Group>
            <Input
              placeholder="工程名称"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Select
              allowClear
              placeholder="从本地模板创建（可选）"
              value={templateId}
              onChange={setTemplateId}
              options={templates.map((t) => ({ value: t.id, label: t.label }))}
            />
            <p style={{ color: '#a09aac', fontSize: 12, margin: 0 }}>
              将在所选位置创建「{newName || '工程名'}」目录，含章节/大纲/角色/设定/规则/灵感/素材/记录八个 md 明文目录。
            </p>
          </div>
        </Modal>
      </main>
    );
  }

  return (
    <main style={{ flex: 1, overflowY: 'auto', background: '#fbf8fb' }}>
      {openEntry ? (
        <div style={{ padding: '24px 40px', maxWidth: 860, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <h2 style={{ margin: 0, flex: 1 }}>
              {openEntry.title}
              <span style={{ fontSize: 11, marginLeft: 10, color: saveStatus === 'saved' ? '#9b6bcb' : '#d6609c', fontWeight: 400 }}>
                {saveStatus === 'saved' ? '已保存' : saveStatus === 'saving' ? '保存中' : '未保存'}
              </span>
            </h2>
            <Select
              size="small"
              value={chapterStatus}
              onChange={(v) => setChapterStatus(v as 'draft' | 'synopsis')}
              options={[
                { value: 'synopsis', label: '梗概' },
                { value: 'draft', label: '正文' }
              ]}
              style={{ width: 80 }}
            />
            <Button
              size="small"
              onClick={async () => {
                // 智能补充：AI 基于本章生成衔接补充段（不直接落盘，用户决定追加）
                setSmartFill({ open: true, loading: true, text: '' });
                try {
                  const tail = content.replace(/\s/g, '').slice(-300);
                  const { runId } = await window.api.agent.run({
                    department: 'editorial',
                    scenario: 'writing',
                    message: `请为当前章节末尾生成一段 80~150 字的自然衔接补充（承接情节、埋下钩子，不要重复已有内容，只输出补充段本身）。本章结尾片段：…${tail}`
                  });
                  const off = window.api.agent.runOnEvent(runId, (e: Record<string, unknown>) => {
                    if (e.type === 'text-delta') setSmartFill((s) => (s ? { ...s, text: s.text + (e.delta as string) } : s));
                    if (e.type === 'run-done' || e.type === 'run-error') setSmartFill((s) => (s ? { ...s, loading: false } : s));
                  });
                  setTimeout(() => off(), 120000);
                } catch (err) {
                  message.error(String(err));
                  setSmartFill({ open: true, loading: false, text: '' });
                }
              }}
            >
              智能补充
            </Button>
            <Button
              size="small"
              onClick={() => window.api.media.speak(content)}
            >
              朗读
            </Button>
            <Button
              size="small"
              onClick={async () => {
                try {
                  const r = await window.api.summary.generate(openEntry.relativePath);
                  message.success(`摘要已生成（${r.chars} 字）：${r.summary.slice(0, 60)}…`);
                } catch (err) {
                  message.error(String(err));
                }
              }}
            >
              生成摘要
            </Button>
            <Button
              icon={<HistoryOutlined />}
              size="small"
              onClick={async () => {
                setVersions(await window.api.project.fileVersions(openEntry.relativePath));
                setHistoryOpen(true);
              }}
            >
              历史
            </Button>
            <Tooltip title='写作选项'>
              <Button size='small' icon={<SettingOutlined />}
                onClick={() => setShowWritingOptions(!showWritingOptions)} />
            </Tooltip>
            {selectedText.length > 10 && (
              <Button size='small' type='primary' ghost
                onClick={() => {
                  window.dispatchEvent(new CustomEvent('prefill-agent', {
                    detail: `请基于以下选中文本续写（保持风格一致）：\n\n${selectedText.slice(0, 500)}`
                  }));
                }}
              >
                续写选中
              </Button>
            )}
          </div>
          {showWritingOptions && (
            <Card size='small' title='写作选项' style={{ marginBottom: 12, maxWidth: 860 }}
              extra={<Button size='small' onClick={() => setShowWritingOptions(false)}>关闭</Button>}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {([
                  ['injectRules', '规则注入'], ['injectOutline', '大纲注入'],
                  ['injectRoles', '角色注入'], ['injectObjects', '设定注入'],
                  ['injectRecentChapters', '最近章节'], ['injectSmartContext', '智能上下文'],
                  ['injectRag', 'RAG 检索'], ['injectVault', 'Vault 笔记'],
                  ['smartInsert', '智能插入（允许 AI 写入新内容）'], ['smartModify', '智能修改（允许 AI 改章节）']
                ] as Array<[string, string]>).map(([key, label]) => (
                  <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
                    <span style={{ fontSize: 12 }}>{label}</span>
                    <Switch size='small' checked={writingOpts[key] ?? true} onChange={(v) => void toggleOption(key, v)} />
                  </div>
                ))}
              </div>
            </Card>
          )}
          {contentLoading ? (
            <div style={{ padding: 60, textAlign: 'center', color: '#a09aac' }}>加载中…</div>
          ) : (
            <MarkdownEditor
              value={content}
              onChange={(md) => { setContent(md); setSaveStatus('unsaved'); }}
              onSave={async () => {
                if (!openEntry) return;
                setSaveStatus('saving');
                try {
                  // 冲突检测：磁盘内容与打开时基线分叉且非本地内容 → 对比对话框
                  const disk = await window.api.project.readFile(openEntry.relativePath).catch(() => '');
                  if (baselineRef.current && disk !== baselineRef.current && disk !== content) {
                    setConflict({ disk, local: content });
                    setSaveStatus('unsaved');
                    return;
                  }
                  await window.api.project.writeFile(openEntry.relativePath, content);
                  baselineRef.current = content;
                  setSaveStatus('saved');
                  message.success('已保存');
                } catch { setSaveStatus('unsaved'); }
              }}
              saveStatus={saveStatus}
            />
          )}
          <Drawer title={`版本历史 · ${openEntry.title}`} open={historyOpen} onClose={() => setHistoryOpen(false)} width={420}>
            {versions.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史（保存后自动快照）" />
            ) : (
              <Timeline
                items={versions.map((v) => ({
                  children: (
                    <div>
                      <div style={{ fontSize: 13 }}>{v.commitMessage}</div>
                      <div style={{ fontSize: 11, color: '#a09aac', marginBottom: 6 }}>
                        {new Date(v.timestamp).toLocaleString()} · {v.oid.slice(0, 8)}
                      </div>
                      <Button
                        size="small"
                        onClick={async () => {
                          const r = await window.api.project.restoreVersion(openEntry.relativePath, v.oid);
                          r.ok
                            ? (message.success(r.message),
                              setOpenEntry(openEntry),
                              setContent(await window.api.project.readFile(openEntry.relativePath)),
                              setHistoryOpen(false))
                            : message.error(r.message);
                        }}
                      >
                        回滚到此刻
                      </Button>
                    </div>
                  )
                }))}
              />
            )}
          </Drawer>
        </div>
      ) : (
        <div style={{ padding: '40px' }}>
          <TodaySuggestions
            project={project}
            onAction={(action) => {
              const map: Record<string, string> = {
                outline: '帮我搭建这部小说的总纲',
                roles: '帮我设计主角与三个关键配角',
                objects: '帮我建立世界观设定（时代/地点/规则）',
                chapter: '帮我写第一章',
                continue: '继续推进当前章节'
              };
              window.dispatchEvent(new CustomEvent('prefill-agent', { detail: map[action] ?? '' }));
            }}
          />
          <p style={{ color: '#8e8296', textAlign: 'center', marginTop: 40 }}>从左侧文件树选择章节开始创作，或通过右侧智能体对话写作。</p>
        </div>
      )}

      {/* 离开警告：未保存修改时切换条目 */}
      <Modal
        title='有未保存的修改'
        open={leaveConfirmOpen}
        onCancel={() => { setLeaveConfirmOpen(false); pendingEntryRef.current = null; }}
        footer={[
          <Button key='cancel' onClick={() => { setLeaveConfirmOpen(false); pendingEntryRef.current = null; }}>取消</Button>,
          <Button key='discard' onClick={() => {
            setLeaveConfirmOpen(false);
            setSaveStatus('saved');
            const entry = pendingEntryRef.current;
            pendingEntryRef.current = null;
            if (entry) window.dispatchEvent(new CustomEvent('open-entry', { detail: entry }));
          }}>放弃修改</Button>,
          <Button key='save' type='primary' onClick={async () => {
            const entry = pendingEntryRef.current;
            setLeaveConfirmOpen(false);
            pendingEntryRef.current = null;
            if (openEntryRef.current) {
              await window.api.project.writeFile(openEntryRef.current.relativePath, contentRef.current).catch(() => {});
              setSaveStatus('saved');
            }
            if (entry) window.dispatchEvent(new CustomEvent('open-entry', { detail: entry }));
          }}>保存并继续</Button>
        ]}
      >
        <Typography.Text>当前章节的修改尚未保存，切换前要保存吗？</Typography.Text>
      </Modal>

      {/* 冲突对比对话框：磁盘版本与本地编辑分叉 */}
      <Modal
        title='检测到内容冲突'
        open={!!conflict}
        onCancel={() => setConflict(null)}
        width={680}
        footer={[
          <Button key='cancel' onClick={() => setConflict(null)}>取消（继续编辑本地版本）</Button>,
          <Button key='disk' onClick={async () => {
            if (conflict && openEntryRef.current) {
              setContent(conflict.disk);
              baselineRef.current = conflict.disk;
              setSaveStatus('saved');
              message.success('已加载磁盘版本');
            }
            setConflict(null);
          }}>以磁盘为准（放弃我的修改）</Button>,
          <Button key='local' type='primary' onClick={async () => {
            if (conflict && openEntryRef.current) {
              await window.api.project.writeFile(openEntryRef.current.relativePath, conflict.local);
              baselineRef.current = conflict.local;
              setSaveStatus('saved');
              message.success('已用本地版本覆盖磁盘');
            }
            setConflict(null);
          }}>覆盖磁盘（用我的版本）</Button>
        ]}
      >
        <Typography.Text type='warning' style={{ display: 'block', marginBottom: 12 }}>
          该文件在磁盘上已被其他方式修改（如另一窗口或外部编辑器），与当前编辑内容分叉。请选择保留哪个版本。
        </Typography.Text>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Card size='small' title={`磁盘版本（${conflict?.disk.replace(/\s/g, '').length ?? 0} 字）`} style={{ background: '#fbf8fb' }}>
            <Typography.Paragraph style={{ fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>
              {conflict?.disk.slice(0, 400)}
            </Typography.Paragraph>
          </Card>
          <Card size='small' title={`我的版本（${conflict?.local.replace(/\s/g, '').length ?? 0} 字）`} style={{ background: '#fef8fb' }}>
            <Typography.Paragraph style={{ fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 160, overflowY: 'auto' }}>
              {conflict?.local.slice(0, 400)}
            </Typography.Paragraph>
          </Card>
        </div>
      </Modal>
      {/* 智能补充结果卡 */}
      <Modal
        title='智能补充'
        open={!!smartFill?.open}
        onCancel={() => setSmartFill(null)}
        footer={[
          <Button key='discard' onClick={() => setSmartFill(null)}>放弃</Button>,
          <Button key='append' type='primary' disabled={smartFill?.loading || !smartFill?.text.trim()} onClick={() => {
            if (!smartFill?.text.trim() || !openEntry) return;
            setContent((c) => `${c.replace(/\s+$/, '')}\n\n${smartFill.text.trim()}\n`);
            setSaveStatus('unsaved');
            setSmartFill(null);
            message.success('补充段已追加到本章末尾（未保存，Ctrl+S 保存）');
          }}>追加到本章末尾</Button>
        ]}
      >
        {smartFill?.loading && smartFill?.text.length === 0 ? (
          <Typography.Text type='secondary'>AI 正在生成本章衔接补充段…</Typography.Text>
        ) : (
          <div style={{ maxHeight: 300, overflowY: 'auto' }}>
            <Markdown size={14}>{smartFill?.text || '（生成失败或为空）'}</Markdown>
          </div>
        )}
        <Typography.Text type='secondary' style={{ fontSize: 11 }}>
          追加后进入「未保存」状态，可 Ctrl+S 保存或用版本历史回退。
        </Typography.Text>
      </Modal>
    </main>
  );
}
