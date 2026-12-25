import { useEffect, useState } from 'react';
import { Button, List, Input, Empty, App as AntApp, Switch, Modal, Space, Typography, Tag } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, BookOutlined, DownloadOutlined } from '@ant-design/icons';
import { useT } from '../language';

interface Skill {
  id: string; name: string; relativePath: string; content: string; trigger?: string; enabled: boolean;
}

interface BuiltinSkill { name: string; size: number; description: string; }

/** 技能面板（创建/编辑/开关/删除 技能手册；内置技能库安装） */
export default function SkillsPanel({ project }: { project: { rootPath: string; meta: { name: string } } | null }) {
  const { message } = AntApp.useApp();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [editing, setEditing] = useState<{ name: string; content: string; trigger: string; isNew: boolean } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [builtins, setBuiltins] = useState<BuiltinSkill[]>([]);

  const load = async () => {
    if (!project) return;
    setSkills(await window.api.skills.list());
  };
  useEffect(() => {
    void load();
    window.api.skills.builtinList().then(setBuiltins).catch(() => setBuiltins([]));
  }, [project]);

  if (!project) {
    return <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a09aac' }}>打开工程后管理技能</main>;
  }

  return (
    <main style={{ flex: 1, overflowY: 'auto', padding: '32px 48px', background: '#fbf8fb' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <BookOutlined style={{ color: '#d6609c', fontSize: 18 }} />
        <h2 style={{ margin: 0 }}>技能</h2>
        <Button size="small" icon={<PlusOutlined />} onClick={() => setEditing({ name: '', content: '', trigger: '', isNew: true })}>
          新建技能
        </Button>
      </div>
      <p style={{ color: '#8e8296', fontSize: 13, marginBottom: 16, maxWidth: 640 }}>
        技能是你的创作心得与技巧手册。启用后自动注入智能体的系统提示词，影响写作风格与质量。
      </p>

      {builtins.length > 0 && (
        <div style={{ maxWidth: 720, marginBottom: 24, padding: '12px 16px', background: '#fef8fb', border: '1px solid #f0cee0', borderRadius: 10 }}>
          <Typography.Text strong style={{ fontSize: 13, color: '#d6609c' }}>📦 内置技能库（随软件分发）</Typography.Text>
          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {builtins.map((b) => (
              <div key={b.name} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Typography.Text style={{ fontSize: 13, minWidth: 120 }}>{b.name}</Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 12, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.description}</Typography.Text>
                <Button
                  size="small"
                  icon={<DownloadOutlined />}
                  onClick={async () => {
                    try {
                      const r = await window.api.skills.builtinInstall(b.name);
                      r.ok ? message.success(r.message) : message.warning(r.message);
                      await load();
                    } catch (e) { message.error(String(e)); }
                  }}
                >
                  安装到工程
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {skills.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无技能——点「新建技能」创建你的第一本创作手册" style={{ marginTop: 40 }} />
      ) : (
        <List
          dataSource={skills}
          style={{ maxWidth: 720 }}
          renderItem={(s) => (
            <List.Item
              actions={[
                <Switch key="sw" size="small" checked={s.enabled}
                  onChange={async (v) => { await window.api.skills.toggle(s.name, v); await load(); }} />,
                <Button key="edit" size="small" icon={<EditOutlined />}
                  onClick={() => setEditing({ name: s.name, content: s.content.replace(/^<!--.*?-->\n?/gm, ''), trigger: s.trigger ?? '', isNew: false })} />,
                <Button key="del" size="small" danger icon={<DeleteOutlined />}
                  onClick={() => setConfirmDel(s.name)} />
              ]}
            >
              <List.Item.Meta
                title={
                  <Space>
                    <Typography.Text strong={s.enabled} delete={!s.enabled} style={{ fontSize: 14 }}>{s.name}</Typography.Text>
                    {s.trigger && <Tag style={{ fontSize: 11 }}>{s.trigger}</Tag>}
                    <Tag color={s.enabled ? 'magenta' : 'default'} style={{ fontSize: 11 }}>{s.enabled ? '启用' : '停用'}</Tag>
                  </Space>
                }
                description={
                  <span style={{ fontSize: 12, color: '#8e8296' }}>
                    {s.content.replace(/^<!--.*?-->\n?/gm, '').replace(/\n/g, ' ').slice(0, 120)}…
                  </span>
                }
              />
            </List.Item>
          )}
        />
      )}

      <Modal
        title={editing?.isNew ? '新建技能' : '编辑技能'}
        open={!!editing}
        onCancel={() => setEditing(null)}
        width={640}
        onOk={async () => {
          if (!editing || !editing.name.trim()) return;
          if (editing.isNew) await window.api.skills.create(editing.name, editing.content, editing.trigger || undefined);
          else await window.api.skills.update(editing.name, editing.content, editing.trigger || undefined);
          setEditing(null);
          await load();
          message.success('技能已保存');
        }}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Input placeholder="技能名称" value={editing?.name} disabled={!editing?.isNew}
            onChange={(e) => editing && setEditing({ ...editing, name: e.target.value })} />
          <Input placeholder="触发条件（可选，如「写战斗场景时」）" value={editing?.trigger}
            onChange={(e) => editing && setEditing({ ...editing, trigger: e.target.value })} />
          <Input.TextArea rows={10} placeholder="技能内容（指导手册正文）…" value={editing?.content}
            onChange={(e) => editing && setEditing({ ...editing, content: e.target.value })} />
        </Space>
      </Modal>
      <Modal title="确认删除" open={!!confirmDel} onCancel={() => setConfirmDel(null)}
        onOk={async () => { if (confirmDel) { await window.api.skills.delete(confirmDel); setConfirmDel(null); await load(); } }}
        okText="删除" okButtonProps={{ danger: true }}>
        确定删除技能「{confirmDel}」？此操作不可撤销。
      </Modal>
    </main>
  );
}
