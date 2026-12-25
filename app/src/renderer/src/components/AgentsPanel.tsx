import { useEffect, useState } from 'react';
import { Button, Card, Input, Empty, App as AntApp, Switch, Tag, Modal, Space, Select, Typography, List } from 'antd';
import { PlusOutlined, EditOutlined, DeleteOutlined, RobotOutlined } from '@ant-design/icons';
import { useT } from '../language';

interface AgentDef {
  id: string; name: string; description: string; systemPrompt: string;
  skills: string[]; enabled: boolean; isBuiltin: boolean; department: string;
}
interface Skill { id: string; name: string; enabled: boolean; }

/** 智能体管理页（智能体 CRUD + 技能关联 + 方案列表） */
export default function AgentsPanel({ project }: { project: { rootPath: string; meta: { name: string } } | null }) {
  const { message } = AntApp.useApp();
  const [agents, setAgents] = useState<AgentDef[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [solutions, setSolutions] = useState<Array<{ id: string; name: string; description: string; agents: string[]; skills: string[] }>>([]);
  const [editing, setEditing] = useState<Partial<AgentDef> | null>(null);
  const [tab, setTab] = useState<'agents' | 'solutions'>('agents');

  const load = async () => {
    const [a, s, sol] = await Promise.all([window.api.agents.list(), window.api.skills.list(), window.api.solutions.list()]);
    setAgents(a);
    setSkills(s);
    setSolutions(sol);
  };
  useEffect(() => { void load(); }, [project]);

  if (!project) {
    return <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a09aac' }}>打开工程后管理智能体与方案</main>;
  }

  const toggle = async (id: string, v: boolean) => {
    await window.api.agents.toggle(id, v);
    await load();
  };

  return (
    <main style={{ flex: 1, overflowY: 'auto', padding: '32px 48px', background: '#fbf8fb' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <RobotOutlined style={{ color: '#d6609c', fontSize: 18 }} />
        <h2 style={{ margin: 0 }}>智能体管理</h2>
        <div style={{ flex: 1 }} />
        <Button size='small' type={tab === 'agents' ? 'primary' : 'default'} onClick={() => setTab('agents')}>智能体</Button>
        <Button size='small' type={tab === 'solutions' ? 'primary' : 'default'} onClick={() => setTab('solutions')}>方案</Button>
      </div>

      {tab === 'agents' && (
        <>
          <Button size='small' icon={<PlusOutlined />} style={{ marginBottom: 12 }}
            onClick={() => setEditing({ id: '', name: '', description: '', systemPrompt: '', skills: [], enabled: true, isBuiltin: false, department: 'custom' })}>
            新建自定义智能体
          </Button>
          {agents.length === 0 ? <Empty description='暂无智能体' /> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
              {agents.map((a) => (
                <Card key={a.id} size='small'
                  extra={
                    <Space>
                      <Switch size='small' checked={a.enabled} onChange={(v) => void toggle(a.id, v)} />
                      {!a.isBuiltin && (
                        <Button size='small' danger icon={<DeleteOutlined />}
                          onClick={async () => { await window.api.agents.delete(a.id); await load(); }} />
                      )}
                    </Space>
                  }
                  title={
                    <Space>
                      <RobotOutlined style={{ color: a.enabled ? '#d6609c' : '#b7acbd' }} />
                      <Typography.Text strong={a.enabled} delete={!a.enabled}>{a.name}</Typography.Text>
                      {a.isBuiltin && <Tag>内置</Tag>}
                      {a.skills.length > 0 && <Tag color='magenta'>{a.skills.length} 技能</Tag>}
                    </Space>
                  }
                  >
                  <div style={{ fontSize: 12, color: '#8e8296' }}>
                    {a.department === 'editorial' ? '编辑部' : a.department === 'secretary' ? '秘书部' : '自定义'}
                    {a.skills.length > 0 && <div>技能：{a.skills.join('、')}</div>}
                  </div>
                  {!a.isBuiltin && (
                    <Button size='small' type='link' icon={<EditOutlined />}
                      onClick={() => setEditing({ ...a })}>编辑</Button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'solutions' && (
        <>
          <p style={{ color: '#8e8296', fontSize: 13 }}>
            方案 = 智能体 + 技能组合的预设快照。在智能体页配置好组合后，可保存为方案以便快速切换。
          </p>
          <Button size='small' icon={<PlusOutlined />} style={{ marginBottom: 12 }}
            onClick={async () => {
              const enabledAgents = agents.filter(a => a.enabled).map(a => a.id);
              const enabledSkills = skills.filter(s => s.enabled).map(s => s.name);
              await window.api.solutions.save({
                id: 'sol-' + Date.now(), name: '方案-' + new Date().toLocaleString(),
                description: '自定义方案', agents: enabledAgents, skills: enabledSkills, createdAt: Date.now()
              });
              await load();
              message.success('方案已保存');
            }}>
            保存当前组合为方案
          </Button>
          {solutions.length === 0 ? <Empty description='暂无方案' /> : (
            <List dataSource={solutions} style={{ maxWidth: 600 }}
              renderItem={(s) => (
                <List.Item actions={[
                  <Button key='apply' size='small' type='primary' ghost
                    onClick={() => {
                      // 应用方案：写入激活状态，编辑部对话注入其智能体与技能
                      const sol = { id: s.id, name: s.name, agents: s.agents, skills: s.skills };
                      localStorage.setItem('xian-active-solution', JSON.stringify(sol));
                      window.dispatchEvent(new CustomEvent('solution-applied', { detail: sol }));
                      message.success(`已应用「${s.name}」——编辑部对话将使用该方案配置`);
                    }}>
                    应用
                  </Button>,
                  <Button key='del' size='small' danger icon={<DeleteOutlined />}
                    onClick={async () => { await window.api.solutions.delete(s.id); await load(); }} />
                ]}>
                  <List.Item.Meta title={s.name} description={`${s.description} | 智能体: ${s.agents.join(',')} | 技能: ${s.skills.join(',') || '无'}`} />
                </List.Item>
              )} />
          )}
        </>
      )}

      {/* 编辑弹窗 */}
      <Modal title={editing?.id ? '编辑智能体' : '新建智能体'} open={!!editing} onCancel={() => setEditing(null)}
        onOk={async () => {
          if (!editing || !editing.name?.trim()) return;
          await window.api.agents.save({ ...editing, id: editing.id || `agent-custom-${Date.now()}` });
          setEditing(null);
          await load();
        }}
        width={560}>
        {editing && (
          <Space direction='vertical' style={{ width: '100%' }} size={12}>
            <Input placeholder='名称' value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <Input placeholder='描述' value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            <Input.TextArea rows={6} placeholder='系统提示词（自定义角色设定）' value={editing.systemPrompt}
              onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value })} />
            <div>
              <Typography.Text type='secondary' style={{ fontSize: 12 }}>关联技能：</Typography.Text>
              <Select mode='multiple' allowClear style={{ width: '100%', marginTop: 4 }} placeholder='选择技能'
                value={editing.skills}
                onChange={(v) => setEditing({ ...editing, skills: v })}
                options={skills.map((s) => ({ value: s.name, label: s.name }))} />
            </div>
          </Space>
        )}
      </Modal>
    </main>
  );
}
