import { useCallback, useEffect, useRef, useState } from 'react';
import { Tabs, Input, Tag, Space, Tooltip, Button, App as AntApp, Collapse, Select, Drawer, Card, Empty, Switch, Modal } from 'antd';
import { HistoryOutlined, CloseOutlined, ArrowUpOutlined, StopOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import type { RecentProject } from '../../../preload/index.d';
import { useT } from '../language';
import ChatComposer from './ChatComposer';
import Markdown from './Markdown';

interface Props {
  project: { rootPath: string; meta: { name: string; projectType: string } } | null;
  /** 纯净对话窗口：无工程上下文仍可对话 */
  pure?: boolean;
}

interface ChatMsg {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  reasoning?: string;
  model?: string;
  streaming?: boolean;
  toolName?: string;
}

interface RunState {
  runId: string;
  sessionId: string;
  off: () => void;
}

interface PendingApproval {
  approvalId: string;
  tool: string;
  summary: string;
  diffPreview?: string;
  targetPath?: string;
}


/** 右侧 agent 对话面板：流式对话 + 上下文组装 + 会话持久化 */
export default function AgentPanel({ project, pure = false }: Props) {
  const { message } = AntApp.useApp();
  const { t } = useT();
  const [dept, setDept] = useState<'editorial' | 'secretary'>('editorial');
  const [agentRole, setAgentRole] = useState<string>('');
  const [pureSwitch, setPureSwitch] = useState(false);
  const pureMode = pure || pureSwitch;
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [modelLabel, setModelLabel] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [sessionDrawer, setSessionDrawer] = useState(false);
  const [sessionList, setSessionList] = useState<Array<{ id: string; title: string; updatedAt: number }>>([]);
  // 会话重命名
  const [renamingSession, setRenamingSession] = useState<{ id: string; title: string } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  // 激活方案：对话请求注入方案技能 + 智能体（AgentsPanel「应用」写入）
  const [activeSolution, setActiveSolution] = useState<{ id: string; name: string; agents: string[]; skills: string[] } | null>(() => {
    try { return JSON.parse(localStorage.getItem('xian-active-solution') || 'null'); } catch { return null; }
  });

  useEffect(() => {
    const h = (e: Event) => {
      const sol = ((e as CustomEvent).detail ?? null) as { id: string; name: string; agents: string[]; skills: string[] } | null;
      setActiveSolution(sol);
      if (sol) localStorage.setItem('xian-active-solution', JSON.stringify(sol));
      else localStorage.removeItem('xian-active-solution');
    };
    window.addEventListener('solution-applied', h);
    return () => window.removeEventListener('solution-applied', h);
  }, []);

  // 角色对话：pure 窗口注入角色则自动切换到该角色
  useEffect(() => {
    if (!pure) return;
    let tries = 0;
    const t = setInterval(() => {
      const role = (window as unknown as { __PURE_ROLE__?: string }).__PURE_ROLE__;
      if (role) { setAgentRole(role === 'main' ? '' : role); clearInterval(t); }
      if (++tries > 12) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [pure]);

  // 个性化 · 秘书名称（设置中可自定义，默认云绒）
  const [secretaryName, setSecretaryName] = useState('');
  useEffect(() => {
    window.api.llm.settingsGet().then(({ settings }) => setSecretaryName(settings?.secretaryName ?? '')).catch(() => {});
  }, []);
  const runRef = useRef<RunState | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 场景路由状态显示
  useEffect(() => {
    window.api.llm.resolveScenario('writing').then((r) => {
      setModelLabel(r ? `${r.providerConfig.name} / ${r.modelId}` : null);
    });
  }, [project]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [msgs]);

  // 今日创作建议卡的动作 → 填充输入框（不自动发送，用户可编辑）
  useEffect(() => {
    const handler = (e: Event) => {
      const text = String((e as CustomEvent).detail ?? '');
      if (text) setInput(text);
    };
    window.addEventListener('prefill-agent', handler);
    return () => window.removeEventListener('prefill-agent', handler);
  }, []);

  const sendText = useCallback(async (text: string) => {
    if ((!project && !pureMode) || !text.trim() || busy) return;
    setBusy(true);
    const userMsg: ChatMsg = { id: 'u' + Date.now(), role: 'user', content: text };
    const assistantMsg: ChatMsg = {
      id: 'a' + Date.now(),
      role: 'assistant',
      content: '',
      streaming: true,
      model: modelLabel ?? undefined
    };
    setMsgs((m) => [...m, userMsg, assistantMsg]);

    const patchAssistant = (patch: Partial<ChatMsg>) =>
      setMsgs((m) => m.map((x) => (x.id === assistantMsg.id ? { ...x, ...patch, content: patch.content !== undefined ? patch.content : x.content } : x)));

    let content = '';
    try {
      // 方案注入：方案的 agent 与技能优先于手动选择
      const solRole = activeSolution?.agents?.[0]?.replace(/^agent-/, '');
      const effectiveRole = dept === 'editorial' ? (solRole ?? (agentRole || undefined)) : undefined;
      const { runId, sessionId } = await window.api.agent.run({
        sessionId: sessionIdRef.current ?? undefined,
        department: dept,
        message: text,
        agentRole: effectiveRole,
        pureChat: pureMode,
        skills: activeSolution?.skills ?? undefined
      });
      sessionIdRef.current = sessionId;
      const off = window.api.agent.runOnEvent(runId, (raw: Record<string, unknown>) => {
        const t = raw.type as string;
        if (t === 'text-delta') {
          content += raw.delta as string;
          patchAssistant({ content });
        } else if (t === 'approval-requested') {
          setPending(raw as unknown as PendingApproval);
        } else if (t === 'tool-result') {
          // 工具调用按时间线穿插进消息流（跟随触发位置，不再堆底）
          setMsgs((m) => [...m, { id: 'tool-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), role: 'tool', content: String(raw.result), toolName: String(raw.tool) }]);
          // AI 落盘后通知文件树刷新
          if (raw.tool === 'write_file') window.dispatchEvent(new CustomEvent('tree-refresh'));
        } else if (t === 'handoff') {
          const to = raw.to as 'editorial' | 'secretary';
          setDept(to);
          setAgentRole('');
          setInput(String(raw.brief ?? ''));
          message.info(
            `已移交到${to === 'editorial' ? '编辑部' : '秘书部'}：${String(raw.reason ?? '')}`
          );
        } else if (t === 'done') {
          patchAssistant({ streaming: false });
        } else if (t === 'run-error') {
          patchAssistant({ content: content + `\n\n[错误: ${raw.error}]`, streaming: false });
          message.error(String(raw.error));
        } else if (t === 'run-done') {
          patchAssistant({ streaming: false });
        }
      });
      runRef.current = { runId, sessionId, off };
    } catch (err) {
      patchAssistant({
        content: `[启动失败: ${err instanceof Error ? err.message : String(err)}]`,
        streaming: false
      });
      setBusy(false);
    } finally {
      setBusy(false);
    }
  }, [project, busy, dept, modelLabel, message, activeSolution]);

  const abort = useCallback(() => {
    if (runRef.current) {
      window.api.agent.abort(runRef.current.runId);
      runRef.current.off();
      runRef.current = null;
    }
    setMsgs((m) => m.map((x) => (x.streaming ? { ...x, streaming: false } : x)));
    setBusy(false);
  }, []);

  if (!project && !pureMode) {
    return (
      <aside
        style={{
          width: 560,
          minWidth: 420,
          background: '#fff',
          borderLeft: '1px solid #efe9f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#a09aac'
        }}
      >
        打开工程后开始智能体对话
      </aside>
    );
  }

  return (
    <aside
      style={{
        width: 560,
        minWidth: 420,
        background: '#fff',
        borderLeft: '1px solid #efe9f0',
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          borderBottom: '1px solid #f3eff4'
        }}
      >
        <Tabs
          size="small"
          activeKey={dept}
          onChange={(k) => setDept(k as 'editorial' | 'secretary')}
          items={[
            { key: 'editorial', label: t('agent.editorial', '编辑部') },
            { key: 'secretary', label: secretaryName ? `秘书部 · ${secretaryName}` : t('agent.secretary', '秘书部') }
          ]}
          style={{ marginBottom: 0 }}
        />
        <Space size={14} style={{ color: '#6b5f72' }}>
          {activeSolution && (
            <Tooltip title="已应用方案：对话注入该方案的智能体与技能组合">
              <Tag
                color="magenta"
                closable
                onClose={() => {
                  setActiveSolution(null);
                  localStorage.removeItem('xian-active-solution');
                }}
              >
                方案 · {activeSolution.name}
              </Tag>
            </Tooltip>
          )}
          {dept === 'editorial' && (
            <Select
              size="small"
              style={{ minWidth: 110 }}
              value={agentRole || 'main'}
              onChange={(v) => setAgentRole(v === 'main' ? '' : v)}
              options={[
                { value: 'main', label: t('agent.main', '主智能体') },
                { value: 'outliner', label: t('agent.outliner', '创作总编') },
                { value: 'writer', label: t('agent.writer', '初稿写手') },
                { value: 'polisher', label: t('agent.polisher', '润色') },
                { value: 'reviewer', label: t('agent.reviewer', '审稿') }
              ]}
            />
          )}
          <Tooltip title="历史会话">
            <HistoryOutlined onClick={async () => {
              const list = await window.api.agent.sessions();
              setSessionList(list as never);
              setSessionDrawer(true);
            }} style={{ cursor: 'pointer' }} />
          </Tooltip>
          <Tooltip title="纯净对话（无工程上下文）">
            <Switch size="small" checked={pureMode} disabled={pure} onChange={(v) => setPureSwitch(v)} />
          </Tooltip>
          <Tooltip title="收起">
            <CloseOutlined />
          </Tooltip>
        </Space>
      </div>

      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
        {msgs.length === 0 && (
          <div style={{ textAlign: 'center', color: '#a09aac', marginTop: 60 }}>
            {dept === 'editorial'
              ? '向编辑部的创作智能体描述你的需求：续写、改稿、构建大纲、设计角色…'
              : secretaryName
                ? `向 ${secretaryName} 询问软件使用、版本记录与工程管理问题`
                : '向秘书部询问软件使用、版本记录与工程管理问题'}
          </div>
        )}
        {msgs.map((m) =>
          m.role === 'tool' ? (
            <div key={m.id} style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 8 }}>
              <div
                style={{
                  maxWidth: '92%',
                  background: '#faf0f5',
                  border: '1px solid #f6e3ee',
                  borderRadius: 8,
                  padding: '6px 10px',
                  fontSize: 12,
                  color: '#6b5f72',
                  wordBreak: 'break-word'
                }}
              >
                <span style={{ color: '#d6609c', fontWeight: 600 }}>🛠 {m.toolName}</span>
                <span style={{ margin: '0 6px', color: '#ccbfce' }}>·</span>
                {m.content.length > 120 ? (
                  <details style={{ display: 'inline' }}>
                    <summary style={{ cursor: 'pointer', color: '#9b6bcb', fontSize: 12, display: 'inline' }}>查看结果</summary>
                    <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{m.content.slice(0, 800)}</div>
                  </details>
                ) : (
                  <span style={{ whiteSpace: 'pre-wrap' }}>{m.content.slice(0, 120)}</span>
                )}
              </div>
            </div>
          ) : (
          <div
            key={m.id}
            style={{
              display: 'flex',
              justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start',
              marginBottom: 12
            }}
          >
            <div
              style={{
                maxWidth: '85%',
                background: m.role === 'user' ? '#fce7f0' : '#f7f4f8',
                borderRadius: m.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                padding: '10px 14px',
                fontSize: 14,
                lineHeight: 1.75,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word'
              }}
            >
              {m.reasoning && (
                <Collapse
                  ghost
                  size="small"
                  items={[
                    {
                      key: 'r',
                      label: <span style={{ fontSize: 12, color: '#a09aac' }}>深度思考</span>,
                      children: (
                        <div style={{ fontSize: 12, color: '#8e8296', whiteSpace: 'pre-wrap' }}>
                          {m.reasoning}
                        </div>
                      )
                    }
                  ]}
                  style={{ marginBottom: 4 }}
                />
              )}
              {m.role === 'assistant' ? (
                <>
                  <Markdown>{m.content || (m.streaming ? '' : '')}</Markdown>
                  {m.streaming && <span className="blink-cursor">▍</span>}
                </>
              ) : (
                <span style={{ whiteSpace: 'pre-wrap' }}>{m.content}</span>
              )}
              {m.model && !m.streaming && (
                <div style={{ fontSize: 11, color: '#b7acbd', marginTop: 6 }}>{m.model}</div>
              )}
            </div>
          </div>
          )
        )}
        {pending && (
          <div
            style={{
              border: '1px solid #f0cee0',
              borderRadius: 12,
              padding: 14,
              background: '#fef5fa',
              marginBottom: 12
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>
              ✍️ 智能体请求{pending.diffPreview?.includes('→') ? '写入' : '操作'}：{pending.summary}
            </div>
            {pending.diffPreview && (
              <pre
                style={{
                  maxHeight: 240,
                  overflowY: 'auto',
                  background: '#f9f5fa',
                  border: '1px solid #efe9f0',
                  borderRadius: 8,
                  padding: 10,
                  fontSize: 11.5,
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word'
                }}
              >
                {pending.diffPreview}
              </pre>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
              <Button
                size="small"
                onClick={async () => {
                  const id = pending.approvalId;
                  setPending(null);
                  await window.api.agent.respondApproval(id, false);
                }}
              >
                拒绝
              </Button>
              <Button
                type="primary"
                size="small"
                onClick={async () => {
                  const id = pending.approvalId;
                  setPending(null);
                  await window.api.agent.respondApproval(id, true);
                }}
              >
                批准写入
              </Button>
            </div>
          </div>
        )}
      </div>

      <div style={{ padding: '10px 16px 14px', borderTop: '1px solid #f3eff4' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          {modelLabel ? (
            <Tag color="magenta" style={{ marginInlineEnd: 0 }}>
              {modelLabel}
            </Tag>
          ) : (
            <Tag color="gold" style={{ marginInlineEnd: 0 }}>
              未配置模型
            </Tag>
          )}
          <span style={{ fontSize: 12, color: '#a09aac' }}>
            {modelLabel ? '写作场景路由生效' : '请在设置中接入自定义 API'}
          </span>
        </div>
        <ChatComposer
          disabled={!project && !pureMode}
          busy={busy}
          onSend={(text) => {
            setInput(text);
            void sendText(text);
          }}
          onStop={abort}
          onImageGenerated={(p) => message.success(`插图已保存：${p}`)}
        />
      </div>
    <Drawer title="历史会话" open={sessionDrawer} onClose={() => setSessionDrawer(false)} width={360}>
      {sessionList.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无会话" /> :
        sessionList.map((s) => (
          <Card key={s.id} size="small" hoverable style={{ marginBottom: 8 }}
            onClick={async () => {
              sessionIdRef.current = s.id;
              setSessionDrawer(false);
              const data = await window.api.agent.sessionGet(s.id);
              if (data?.messages) {
                setMsgs((data.messages as never[]).map((m: never) => m as { id: string; role: 'user'|'assistant'; content: string }));
              }
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ fontSize: 13, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</strong>
              <Tooltip title="重命名会话">
                <EditOutlined
                  style={{ color: '#9b6bcb', cursor: 'pointer' }}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setRenamingSession({ id: s.id, title: s.title });
                  }}
                />
              </Tooltip>
              <Tooltip title="删除会话">
                <DeleteOutlined
                  style={{ color: '#cf1322', cursor: 'pointer' }}
                  onClick={async (ev) => {
                    ev.stopPropagation();
                    await window.api.agent.sessionDelete(s.id);
                    setSessionList((l) => l.filter((x) => x.id !== s.id));
                    if (sessionIdRef.current === s.id) sessionIdRef.current = null;
                    message.success('会话已删除');
                  }}
                />
              </Tooltip>
              <span style={{ fontSize: 11, color: '#a09aac' }}>{new Date(s.updatedAt).toLocaleDateString()}</span>
            </div>
          </Card>
        ))
      }
      <Modal
        title="重命名会话"
        open={!!renamingSession}
        onCancel={() => setRenamingSession(null)}
        onOk={async () => {
          if (!renamingSession || !renamingSession.title.trim()) return;
          await window.api.agent.sessionRename(renamingSession.id, renamingSession.title.trim());
          setSessionList((l) => l.map((x) => (x.id === renamingSession.id ? { ...x, title: renamingSession.title.trim() } : x)));
          setRenamingSession(null);
          message.success('已重命名');
        }}
      >
        <Input
          value={renamingSession?.title ?? ''}
          onChange={(e) => setRenamingSession((r) => (r ? { ...r, title: e.target.value } : r))}
          onPressEnter={async () => {
            if (renamingSession && renamingSession.title.trim()) {
              await window.api.agent.sessionRename(renamingSession.id, renamingSession.title.trim());
              setSessionList((l) => l.map((x) => (x.id === renamingSession.id ? { ...x, title: renamingSession.title.trim() } : x)));
              setRenamingSession(null);
              message.success('已重命名');
            }
          }}
          autoFocus
        />
      </Modal>
    </Drawer>
    </aside>
  );
}
