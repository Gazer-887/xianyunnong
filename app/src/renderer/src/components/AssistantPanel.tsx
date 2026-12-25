import { useEffect, useState, type ReactElement } from 'react';
import { Modal, Button, Input, Space, Tag, Typography, App as AntApp } from 'antd';
import { SendOutlined, EditOutlined, HighlightOutlined, FileTextOutlined, ThunderboltOutlined } from '@ant-design/icons';

/**
 * 辅助创作面板（Ctrl+K 唤起）
 * 快捷动作 + 自由指令 → 预填到右侧编辑部对话（prefill-agent），用户确认后发送
 */
export default function AssistantPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const [instruction, setInstruction] = useState('');
  const [chapter, setChapter] = useState<{ title: string; relativePath: string } | null>(null);
  const [selected, setSelected] = useState('');

  useEffect(() => {
    const onEntry = (e: Event) => {
      lastEntryRef.current = (e as CustomEvent).detail as { title: string; relativePath: string };
      setChapter(lastEntryRef.current);
    };
    const onSelect = (e: Event) => setSelected(String((e as CustomEvent).detail ?? ''));
    window.addEventListener('open-entry', onEntry);
    window.addEventListener('selection-changed', onSelect);
    return () => {
      window.removeEventListener('open-entry', onEntry);
      window.removeEventListener('selection-changed', onSelect);
    };
  }, []);

  const dispatch = (prompt: string, tag: string) => {
    window.dispatchEvent(new CustomEvent('prefill-agent', { detail: { text: prompt, tag } }));
    message.success(`已预填到编辑部：${tag}`);
    onClose();
  };

  const ctx = chapter ? `（当前章节：${chapter.title}）` : '';

  const actions: Array<{ key: string; icon: ReactElement; label: string; prompt: string }> = [
    {
      key: 'continue',
      icon: <EditOutlined />,
      label: '续写本章',
      prompt: `请基于当前章节内容继续向下写一段自然的正文${ctx}。保持语气与节奏一致，不要重复已有内容。`
    },
    {
      key: 'polish',
      icon: <HighlightOutlined />,
      label: '润色选中',
      prompt: selected
        ? `请润色以下选中文本，提升表现力但保持剧情与语义不变：\n\n${selected}`
        : `请润色当前章节最近一段正文${ctx}，提升表现力但保持剧情不变。`
    },
    {
      key: 'summary',
      icon: <FileTextOutlined />,
      label: '本章摘要',
      prompt: `请为当前章节生成一段简明摘要（100 字内）${ctx}，供后续章节参考。`
    },
    {
      key: 'ideas',
      icon: <ThunderboltOutlined />,
      label: '灵感补充',
      prompt: `围绕当前章节${ctx || '当前工程'}给出 3 个剧情推进灵感，每个一句话。`
    }
  ];

  return (
    <Modal
      title={
        <Space>
          <span>辅助创作</span>
          <Tag color="magenta">Ctrl+K</Tag>
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={null}
      width={520}
    >
      <Typography.Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>
        {chapter ? `上下文：${chapter.title}` : '未打开章节——动作将以工程全局为上下文'}
        {selected && ' · 已捕获选中文本'}
      </Typography.Text>
      <Space wrap style={{ marginBottom: 16 }}>
        {actions.map((a) => (
          <Button key={a.key} icon={a.icon} onClick={() => dispatch(a.prompt, a.label)}>
            {a.label}
          </Button>
        ))}
      </Space>
      <Space.Compact style={{ width: '100%' }}>
        <Input
          placeholder="描述你的指令，直接发送到编辑部对话…"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onPressEnter={() => {
            if (instruction.trim()) {
              dispatch(instruction.trim(), '自由指令');
              setInstruction('');
            }
          }}
        />
        <Button
          type="primary"
          icon={<SendOutlined />}
          onClick={() => {
            if (instruction.trim()) {
              dispatch(instruction.trim(), '自由指令');
              setInstruction('');
            }
          }}
        />
      </Space.Compact>
    </Modal>
  );
}

/** 模块级缓存：最近打开的章节（供面板打开时读取） */
const lastEntryRef: { current: { title: string; relativePath: string } | null } = { current: null };
