import { useMemo, useState } from 'react';
import { Input, Button, Tag, Space, Empty, Card, Select, App as AntApp, Modal } from 'antd';
import { PlusOutlined, SearchOutlined, TagOutlined } from '@ant-design/icons';
import type { ProjectProjection, Entry } from '../../../preload/index.d';

interface Props {
  project: ProjectProjection | null;
  onProjectChange: (p: ProjectProjection | null) => void;
}

/**
 * 素材灵感面板
 * 卡片 + 标签 + 全文过滤
 * 标签以 frontmatter 形式存于 md（#标签 行），保持明文可碰
 */

const TAG_RE = /(?:^|\s)#([\u4e00-\u9fa5\w-]+)/g;

function extractTags(text: string): string[] {
  const tags = new Set<string>();
  for (const m of text.matchAll(TAG_RE)) tags.add(m[1]);
  return [...tags];
}

export default function MaterialsPanel({ project }: Props) {
  const { message } = AntApp.useApp();
  const [tab, setTab] = useState<'inspirations' | 'materials'>('inspirations');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [contents, setContents] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  // 角色对话
  const [roleChatRole, setRoleChatRole] = useState('outliner');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');

  const load = async (which: 'inspirations' | 'materials') => {
    const list = await window.api.project.entries(which);
    setEntries(list);
    const map: Record<string, string> = {};
    for (const e of list) {
      map[e.relativePath] = await window.api.project.readFile(e.relativePath).catch(() => '');
    }
    setContents(map);
  };

  useMemo(() => {
    if (project) void load(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, tab]);

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    for (const c of Object.values(contents)) for (const t of extractTags(c)) tags.add(t);
    return [...tags].sort();
  }, [contents]);

  const visible = entries.filter((e) => {
    const body = contents[e.relativePath] ?? '';
    if (activeTag && !extractTags(body).includes(activeTag)) return false;
    if (filter && !e.title.includes(filter) && !body.includes(filter)) return false;
    return true;
  });

  if (!project) {
    return <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a09aac' }}>打开工程后管理素材与灵感</main>;
  }

  return (
    <main style={{ flex: 1, overflowY: 'auto', padding: '32px 40px', background: '#fbf8fb' }}>
      {/* 角色对话：选角色开独立窗口（无工程上下文） */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, padding: '10px 14px', background: '#fef8fb', borderRadius: 10, border: '1px solid #f0cee0' }}>
        <span style={{ fontSize: 13, color: '#6b5f72' }}>角色对话</span>
        <Select
          size="small"
          value={roleChatRole}
          onChange={setRoleChatRole}
          options={[
            { value: 'outliner', label: '创作总编' },
            { value: 'writer', label: '初稿写手' },
            { value: 'polisher', label: '润色' },
            { value: 'reviewer', label: '审稿' },
            { value: 'secretary', label: '秘书部·云绒' }
          ]}
          style={{ width: 140 }}
        />
        <Button size="small" type="primary" ghost onClick={() => void window.api.app.openPureChat(roleChatRole)}>
          开始对话（独立窗口）
        </Button>
        <span style={{ fontSize: 11, color: '#a09aac' }}>无工程上下文 · 与该角色直接对话</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>{tab === 'inspirations' ? '灵感' : '素材'}</h2>
        <Select
          size="small"
          value={tab}
          onChange={(v) => setTab(v)}
          options={[
            { value: 'inspirations', label: '灵感卡' },
            { value: 'materials', label: '素材库' }
          ]}
          style={{ width: 110 }}
        />
        <Input
          size="small"
          style={{ width: 260 }}
          prefix={<SearchOutlined />}
          placeholder="过滤标题或内容"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
          新建
        </Button>
        <span style={{ fontSize: 12, color: '#a09aac' }}>
          {visible.length}/{entries.length} 条
        </span>
      </div>

      {allTags.length > 0 && (
        <Space wrap style={{ marginBottom: 16 }}>
          <TagOutlined style={{ color: '#a09aac' }} />
          {allTags.map((t) => (
            <Tag.CheckableTag
              key={t}
              checked={activeTag === t}
              onChange={() => setActiveTag(activeTag === t ? null : t)}
            >
              #{t}
            </Tag.CheckableTag>
          ))}
        </Space>
      )}

      {visible.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无内容——新建一条，内容里用 #标签 自动归类" />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
          {visible.map((e) => {
            const body = contents[e.relativePath] ?? '';
            const tags = extractTags(body);
            return (
              <Card
                key={e.id}
                size="small"
                hoverable
                title={<span style={{ fontSize: 14 }}>{e.title}</span>}
                extra={
                  <span style={{ fontSize: 11, color: '#a09aac' }}>
                    {new Date(e.updatedAt).toLocaleDateString()}
                  </span>
                }
              >
                <div
                  style={{
                    fontSize: 12.5,
                    color: '#6b5f72',
                    lineHeight: 1.7,
                    maxHeight: 120,
                    overflow: 'hidden',
                    whiteSpace: 'pre-wrap'
                  }}
                >
                  {body.replace(/^#.*\n/, '').slice(0, 220) || '（空）'}
                </div>
                {tags.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    {tags.map((t) => (
                      <Tag key={t} style={{ fontSize: 11 }}>
                        #{t}
                      </Tag>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        title={`新建${tab === 'inspirations' ? '灵感卡' : '素材'}`}
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={async () => {
          if (!newTitle.trim()) return;
          const entry = await window.api.project.createEntry(tab, newTitle.trim());
          await window.api.project.writeFile(
            entry.relativePath,
            `# ${newTitle}\n\n${newBody}\n`
          );
          setCreating(false);
          setNewTitle('');
          setNewBody('');
          await load(tab);
          message.success('已创建');
        }}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input placeholder="标题" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          <Input.TextArea
            rows={6}
            placeholder="内容…（用 #标签 自动归类，如 #伏笔 #人物 #场景）"
            value={newBody}
            onChange={(e) => setNewBody(e.target.value)}
          />
        </Space>
      </Modal>
    </main>
  );
}
