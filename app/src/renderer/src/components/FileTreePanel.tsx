import { useEffect, useState } from 'react';
import {
  MoreOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  ReadOutlined,
  PartitionOutlined,
  TeamOutlined,
  DatabaseOutlined,
  FileProtectOutlined,
  BulbOutlined,
  InboxOutlined,
  ProfileOutlined,
  ExportOutlined,
  DownOutlined,
  RightOutlined
} from '@ant-design/icons';
import { Tooltip, Empty, App as AntApp, Dropdown, Input, Modal, Typography } from 'antd';
import type { ProjectProjection, Entry } from '../../../preload/index.d';
import { useT } from '../language';

interface Props {
  project: ProjectProjection | null;
  onProjectChange: (p: ProjectProjection | null) => void;
  activeNav: string;
}

const CATEGORY_KEYS = [
  { key: 'chapters', labelKey: 'common.chapters', icon: <ReadOutlined /> },
  { key: 'outline', labelKey: 'common.outline', icon: <PartitionOutlined /> },
  { key: 'roles', labelKey: 'common.roles', icon: <TeamOutlined /> },
  { key: 'objects', labelKey: 'common.objects', icon: <DatabaseOutlined /> },
  { key: 'rules', labelKey: 'common.rules', icon: <FileProtectOutlined /> },
  { key: 'inspirations', labelKey: 'common.inspirations', icon: <BulbOutlined /> },
  { key: 'materials', labelKey: 'common.materials', icon: <InboxOutlined /> },
  { key: 'records', labelKey: 'common.records', icon: <ProfileOutlined /> }
] as const;

/** 第二列：工程文件树面板（八分类全可展开，条目可点击编辑） */
export default function FileTreePanel({ project, onProjectChange, activeNav }: Props) {
  const { message } = AntApp.useApp();
  const { t } = useT();
  const [entries, setEntries] = useState<Record<string, Entry[]>>({});
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({ chapters: true });
  const [creatingIn, setCreatingIn] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');

  const loadAll = async () => {
    if (!project) return;
    const result: Record<string, Entry[]> = {};
    for (const c of CATEGORY_KEYS) {
      result[c.key] = await window.api.project.entries(c.key);
    }
    setEntries(result);
    setGroups((project.meta as unknown as { fileGroups?: Record<string, string[]> }).fileGroups ?? {});
  };

  useEffect(() => {
    void loadAll();
    // AI 落盘后自动刷新文件树（AgentPanel write_file 工具触发）
    const refresh = () => { void loadAll(); };
    window.addEventListener('tree-refresh', refresh);
    return () => window.removeEventListener('tree-refresh', refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project]);

  const createEntry = async (category: string, title: string) => {
    if (!project || !title.trim()) return;
    const entry = await window.api.project.createEntry(category, title.trim());
    message.success(`已创建：${entry.relativePath}`);
    await loadAll();
    setExpanded((e) => ({ ...e, [category]: true }));
    window.dispatchEvent(new CustomEvent('open-entry', { detail: entry }));
  };

  const [renaming, setRenaming] = useState<{ path: string; title: string } | null>(null);
  // 文件分组：chips 快捷跳转/过滤 + 右键归组（meta.fileGroups 持久化）
  const [groups, setGroups] = useState<Record<string, string[]>>({});
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [groupModal, setGroupModal] = useState<{ path: string | null } | null>(null);
  const [groupInput, setGroupInput] = useState('');

  const saveGroups = async (next: Record<string, string[]>) => {
    setGroups(next);
    await window.api.project.saveGroups(next).catch(() => {});
  };
  const addEntryToGroup = async (rel: string, groupName: string) => {
    const name = groupName.trim();
    if (!name) return;
    await saveGroups({ ...groups, [name]: [...new Set([...(groups[name] ?? []), rel])] });
    setActiveGroup(name);
    message.success(`已加入分组「${name}」`);
  };
  const removeGroup = async (name: string) => {
    const next = { ...groups };
    delete next[name];
    await saveGroups(next);
    if (activeGroup === name) setActiveGroup(null);
  };
  const handleDelete = async (rel: string) => {
    await window.api.project.deleteEntry(rel);
    message.success('已删除');
    await loadAll();
  };
  const handleRename = async (rel: string, newTitle: string) => {
    const newPath = await window.api.project.renameEntry(rel, newTitle);
    message.success(`已重命名为：${newTitle}`);
    await loadAll();
  };
  const handleCreate = async () => {
    if (!project) return;
    const firstOpen = CATEGORY_KEYS.find((c) => expanded[c.key])?.key ?? 'chapters';
    setCreatingIn(firstOpen);
    setNewTitle('');
  };

  if (activeNav !== 'files') {
    return (
      <aside
        style={{
          width: 230,
          background: '#fff',
          borderRight: '1px solid #efe9f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#a09aac',
          fontSize: 13,
          padding: 20,
          textAlign: 'center'
        }}
      >
        {activeNav === 'search' && '全局搜索请使用「知识」页的语义检索'}
        {activeNav === 'skills' && '技能面板（后续版本）'}
        {activeNav === 'agents' && '智能体配置（右侧对话面板可切换角色）'}
      <Modal
      title="重命名"
      open={!!renaming}
      onCancel={() => setRenaming(null)}
      onOk={async () => {
        if (!renaming || !renaming.title.trim()) return;
        await handleRename(renaming.path, renaming.title.trim());
        setRenaming(null);
      }}
    >
      <Input
        placeholder="新名称"
        value={renaming?.title}
        onChange={(e) => renaming && setRenaming({ ...renaming, title: e.target.value })}
        onPressEnter={async () => {
          if (renaming && renaming.title.trim()) {
            await handleRename(renaming.path, renaming.title.trim());
            setRenaming(null);
          }
        }}
        autoFocus
      />
    </Modal>
    </aside>
    );
  }

  return (
    <aside
      style={{
        width: 230,
        background: '#fff',
        borderRight: '1px solid #efe9f0',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      {project ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 12px 10px' }}>
            <span
              style={{
                fontSize: 11,
                color: '#d6609c',
                background: '#fce7f0',
                borderRadius: 6,
                padding: '2px 6px'
              }}
            >
              {project.meta.projectType === 'novel' ? '小说' : '剧本'}
            </span>
            <strong style={{ fontSize: 15, flex: 1 }} title={project.rootPath}>
              {project.meta.name}
            </strong>
            <MoreOutlined style={{ color: '#a09aac' }} />
          </div>
          <div
            style={{
              display: 'flex',
              gap: 10,
              padding: '4px 14px 10px',
              borderBottom: '1px solid #f3eff4',
              color: '#6b5f72'
            }}
          >
            <Tooltip title="新建条目">
              <FileAddOutlined onClick={handleCreate} style={{ cursor: 'pointer' }} />
            </Tooltip>
            <Tooltip title="打开其他工程">
              <FolderOpenOutlined
                onClick={async () => {
                  const p = await window.api.project.openDialog();
                  if (p) onProjectChange(p);
                }}
                style={{ cursor: 'pointer' }}
              />
            </Tooltip>
            <Dropdown
              menu={{
                items: [
                  { key: 'txt', label: '导出 TXT' },
                  { key: 'docx', label: '导出 Word（docx）' }
                ],
                onClick: async ({ key }) => {
                  const r = await window.api.export.run(key as 'docx' | 'txt');
                  if (r.ok) message.success(`已导出：${r.path}（${r.chars} 字）`);
                }
              }}
            >
              <Tooltip title="导出工程">
                <ExportOutlined style={{ cursor: 'pointer' }} />
              </Tooltip>
            </Dropdown>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '6px 12px', borderBottom: '1px solid #f3eff4' }}>
            <span
              onClick={() => setActiveGroup(null)}
              style={{
                fontSize: 11, padding: '2px 8px', borderRadius: 10, cursor: 'pointer',
                background: activeGroup === null ? '#fce7f0' : '#f7f4f8',
                color: activeGroup === null ? '#d6609c' : '#6b5f72'
              }}
            >
              全部
            </span>
            {Object.keys(groups).map((g) => (
              <span key={g} style={{ display: 'inline-flex', alignItems: 'center' }}>
                <span
                  onClick={() => setActiveGroup(activeGroup === g ? null : g)}
                  style={{
                    fontSize: 11, padding: '2px 8px', borderRadius: 10, cursor: 'pointer',
                    background: activeGroup === g ? '#f3ecfa' : '#f7f4f8',
                    color: activeGroup === g ? '#9b6bcb' : '#6b5f72'
                  }}
                  title="点击仅显示该分组"
                >
                  {g}
                </span>
                <span onClick={() => void removeGroup(g)} style={{ fontSize: 9, color: '#ccbfce', marginLeft: 2, cursor: 'pointer' }}>✕</span>
              </span>
            ))}
            <span onClick={() => { setGroupInput(''); setGroupModal({ path: null }); }} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, cursor: 'pointer', color: '#9b6bcb', background: '#f3ecfa' }}>
              ＋ 分组
            </span>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '8px 6px' }}>
            {CATEGORY_KEYS.map((c) => {
              const groupPaths = activeGroup ? groups[activeGroup] ?? [] : null;
              const list = groupPaths
                ? (entries[c.key] ?? []).filter((e) => groupPaths.includes(e.relativePath))
                : entries[c.key] ?? [];
              const isOpen = expanded[c.key] ?? false;
              return (
                <div key={c.key}>
                  <div
                    onClick={() => setExpanded((e) => ({ ...e, [c.key]: !isOpen }))}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '7px 10px',
                      borderRadius: 8,
                      color: list.length > 0 ? '#333' : '#b7acbd',
                      cursor: 'pointer',
                      fontSize: 13,
                      background: isOpen ? '#faf5f8' : 'transparent'
                    }}
                  >
                    <span style={{ fontSize: 10, color: '#a09aac' }}>
                      {list.length > 0 ? isOpen ? <DownOutlined /> : <RightOutlined /> : null}
                    </span>
                    {c.icon}
                    <span style={{ flex: 1 }}>{t(c.labelKey, c.labelKey.split('.')[1])}</span>
                    <span style={{ fontSize: 11, color: list.length > 0 ? '#d6609c' : '#ccbfce' }}>
                      {list.length}
                    </span>
                  </div>
                  {isOpen &&
                    list.map((e) => (
                      <Dropdown
                        key={e.id}
                        trigger={['contextMenu']}
                        menu={{
                          items: [
                            { key: 'rename', label: '重命名' },
                            { key: 'group', label: '加入分组…' },
                            { key: 'delete', label: '删除', danger: true }
                          ],
                          onClick: async ({ key, domEvent }) => {
                            domEvent.stopPropagation();
                            if (key === 'delete') {
                              Modal.confirm({
                                title: '确认删除',
                                content: `确定删除「${e.title}」？此操作不可撤销。`,
                                okText: '删除', okButtonProps: { danger: true },
                                onOk: () => handleDelete(e.relativePath)
                              });
                            } else if (key === 'rename') {
                              setRenaming({ path: e.relativePath, title: e.title });
                            } else if (key === 'group') {
                              setGroupInput('');
                              setGroupModal({ path: e.relativePath });
                            }
                          }
                        }}
                      >
                      <div
                        draggable
                        onDragStart={(de) => { de.dataTransfer.setData('text/plain', e.relativePath); }}
                        onDragOver={(de) => de.preventDefault()}
                        onDrop={async (de) => {
                          de.preventDefault();
                          const from = de.dataTransfer.getData('text/plain');
                          if (!from || from === e.relativePath) return;
                          const cur = (entries[c.key] ?? []).map((x) => x.relativePath);
                          const fi = cur.indexOf(from);
                          const ti = cur.indexOf(e.relativePath);
                          if (fi < 0 || ti < 0) return;
                          const next = cur.slice();
                          next.splice(fi, 1);
                          next.splice(ti, 0, from);
                          await window.api.project.reorder(c.key, next);
                          await loadAll();
                          message.success('排序已保存');
                        }}
                        style={{
                          padding: '5px 10px 5px 40px',
                          fontSize: 13,
                          color: openFile === e.relativePath ? '#d6609c' : '#6b5f72',
                          borderRadius: 6,
                          cursor: 'pointer',
                          background: openFile === e.relativePath ? '#fdf0f5' : 'transparent',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                        title={e.relativePath}
                        onClick={() => {
                          setOpenFile(e.relativePath);
                          window.dispatchEvent(
                            new CustomEvent('open-entry', { detail: { ...e, category: c.key } })
                          );
                        }}
                      >
                        {e.title}
                      </div>
                      </Dropdown>
                    ))}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="尚未打开工程" style={{ marginTop: 40 }} />
        </div>
      )}

      <Modal
        title={`新建条目 · ${CATEGORY_KEYS.find((c) => c.key === creatingIn) ? t(CATEGORY_KEYS.find((c) => c.key === creatingIn)!.labelKey, '章节') : t('common.chapters', '章节')}`}
        open={!!creatingIn}
        onCancel={() => setCreatingIn(null)}
        onOk={async () => {
          if (creatingIn) await createEntry(creatingIn, newTitle);
          setCreatingIn(null);
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {CATEGORY_KEYS.map((c) => (
              <a
                key={c.key}
                onClick={() => setCreatingIn(c.key)}
                style={{
                  fontSize: 12,
                  padding: '2px 8px',
                  borderRadius: 10,
                  background: creatingIn === c.key ? '#fce7f0' : '#f7f4f8',
                  color: creatingIn === c.key ? '#d6609c' : '#6b5f72'
                }}
              >
                {t(c.labelKey, c.labelKey.split('.')[1])}
              </a>
            ))}
          </div>
          <Input
            placeholder='标题'
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onPressEnter={async () => {
              if (creatingIn) await createEntry(creatingIn, newTitle);
              setCreatingIn(null);
            }}
            autoFocus
          />
          {newTitle && /[\\/:*?"<>|]/.test(newTitle) && (
            <Typography.Text type='danger' style={{ fontSize: 12 }}>
              {'⚠ 标题包含特殊字符（\\ / : * ? " < > |），将自动替换为下划线'}
            </Typography.Text>
          )}
        </div>
      </Modal>

      <Modal
        title={groupModal?.path ? '加入分组' : '新建分组'}
        open={!!groupModal}
        onCancel={() => setGroupModal(null)}
        onOk={async () => {
          if (!groupModal) return;
          const name = groupInput.trim();
          if (!name) return;
          if (groupModal.path) await addEntryToGroup(groupModal.path, name);
          else await saveGroups({ ...groups, [name]: groups[name] ?? [] });
          setActiveGroup(name);
          setGroupModal(null);
        }}
      >
        <Input
          placeholder={groupModal?.path ? '分组名（已存在则直接加入）' : '分组名'}
          value={groupInput}
          onChange={(e) => setGroupInput(e.target.value)}
          onPressEnter={async () => {
            if (!groupModal || !groupInput.trim()) return;
            const name = groupInput.trim();
            if (groupModal.path) await addEntryToGroup(groupModal.path, name);
            else await saveGroups({ ...groups, [name]: groups[name] ?? [] });
            setActiveGroup(name);
            setGroupModal(null);
          }}
          autoFocus
        />
        {Object.keys(groups).length > 0 && groupModal?.path && (
          <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {Object.keys(groups).map((g) => (
              <span key={g} onClick={() => { void addEntryToGroup(groupModal.path!, g); setGroupModal(null); }} style={{ fontSize: 12, padding: '2px 10px', borderRadius: 10, cursor: 'pointer', background: '#f3ecfa', color: '#9b6bcb' }}>
                {g}
              </span>
            ))}
          </div>
        )}
      </Modal>
    </aside>
  );
}
