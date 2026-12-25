import { useEffect, useRef, useState } from 'react';
import { Input, Button, Space, Tag, Select, Tooltip, App as AntApp } from 'antd';
import { PictureOutlined, AudioOutlined, SendOutlined, StopOutlined, VideoCameraOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useT } from '../language';
import { pushNotification } from './NotificationCenter';

/**
 * 聊天输入区：模型选择器 + 图片生成入口 + 语音输入
 * STT 用浏览器内置 Web Speech API（Electron/Chromium 自带；不可用时给出提示）
 */

interface Props {
  disabled?: boolean;
  busy?: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  onImageGenerated?: (relativePath: string) => void;
}

const SCENARIO_OPTIONS = [
  { value: 'writing', label: '写作' },
  { value: 'modification', label: '修改' },
  { value: 'summary', label: '摘要' },
  { value: 'smartContext', label: '智能上下文' }
];

export default function ChatComposer({ disabled, busy, onSend, onStop, onImageGenerated }: Props) {
  const { message } = AntApp.useApp();
  const { t } = useT();
  const [text, setText] = useState('');
  const [scenario, setScenario] = useState('writing');

  const [modelLabel, setModelLabel] = useState<string>('');

  // 任务台完成通知（生成结果/失败原因经 media:jobs-changed 推送）
  const notifiedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    window.api.media.jobs().then((jobs) => jobs.forEach((j) => notifiedRef.current.add(j.id))).catch(() => {});
    const off = window.api.media.onJobsChanged((list) => {
      for (const j of list as Array<{ id: string; kind: string; status: string; resultPath?: string; error?: string }>) {
        if (notifiedRef.current.has(j.id)) continue;
        notifiedRef.current.add(j.id);
        if (j.status === 'done' && j.resultPath) {
          message.success(`${j.kind === 'image' ? '插图' : j.kind === 'audio' ? '语音转写完成' : '视频'}已生成：${j.resultPath}`);
          pushNotification(`媒体任务完成：${j.kind === 'image' ? '插图' : j.kind === 'audio' ? '语音转写' : '视频'}`);
          if (j.kind === 'image') onImageGenerated?.(j.resultPath);
        } else if (j.status === 'failed') {
          message.error(`媒体生成失败：${j.error ?? '未知原因'}（可在任务台重试）`);
          pushNotification(`媒体任务失败：${(j.error ?? '未知原因').slice(0, 40)}（可在任务台重试）`);
        }
      }
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 场景切换时解析当前模型
  const loadModel = async (sc: string) => {
    const r = await window.api.llm.resolveScenario(sc);
    setModelLabel(r ? `${r.providerConfig.name} / ${r.modelId}` : '未配置');
  };

  const [recording, setRecording] = useState(false);
  const [mediaRecorder, setMediaRecorder] = useState<MediaRecorder | null>(null);

  /** STT：优先自定义 API（录音→转写，纯本地合规）；Web Speech 需联网故仅作备选 */
  const toggleStt = async () => {
    if (recording && mediaRecorder) {
      mediaRecorder.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        if (blob.size < 1000) {
          message.info('录音太短，已取消');
          return;
        }
        message.loading({ content: '正在转写语音…', key: 'stt', duration: 0 });
        try {
          const buf = await blob.arrayBuffer();
          const r = await window.api.media.transcribe(buf, 'audio/webm');
          message.success({ content: `已转写（${r.provider}/${r.model}）`, key: 'stt' });
          setText((prev) => (prev ? prev + r.text : r.text));
        } catch (err) {
          message.error({ content: String(err), key: 'stt' });
        }
      };
      rec.start();
      setMediaRecorder(rec);
      setRecording(true);
      message.info('开始录音，再次点击结束并转写');
    } catch (err) {
      message.error(`无法访问麦克风：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const genVideo = async () => {
    if (!text.trim()) { message.info('先在输入框写视频描述，再点生成视频'); return; }
    await window.api.media.generateVideo(text.trim());
    message.info('已加入媒体任务台：视频生成中（状态见底部任务栏）');
  };

  const genImprove = async () => {
    if (!text.trim()) { message.info('先写提示词再优化'); return; }
    try {
      const { runId } = await window.api.agent.run({ department: 'editorial', pureChat: true, message: '请优化这段提示词，使其更具体、更有画面感。只返回优化后的提示词，不要其他内容。原文：' + text.trim() });
      let improved = '';
      const off = window.api.agent.runOnEvent(runId, (e: Record<string, unknown>) => {
        if (e.type === 'text-delta') improved += e.delta as string;
        if (e.type === 'run-done' || e.type === 'run-error') { off(); setText(improved.trim()); }
      });
    } catch (err) { message.error(String(err)); }
  };

  const genImage = async () => {
    if (!text.trim()) {
      message.info('先在输入框写画面描述，再点生成插图');
      return;
    }
    await window.api.media.generateImage(text.trim());
    message.info('已加入媒体任务台：图片生成中（状态见底部任务栏）');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <Space size={6}>
        <Select
          size="small"
          value={scenario}
          onChange={(v) => {
            setScenario(v);
            void loadModel(v);
          }}
          options={SCENARIO_OPTIONS}
          style={{ width: 110 }}
        />
        <Tooltip title="当前场景路由模型（在设置中配置）">
          <Tag color={modelLabel && modelLabel !== '未配置' ? 'green' : 'orange'} style={{ marginInlineEnd: 0 }}>
            {modelLabel || '点此解析模型'}
          </Tag>
        </Tooltip>
        <Button size="small" type="text" onClick={() => void loadModel(scenario)}>
          刷新
        </Button>
      </Space>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <Input.TextArea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (text.trim() && !busy) {
                onSend(text);
                setText('');
              }
            }
          }}
          placeholder={t('chat.placeholder', '请输入你的需求（Enter 发送，Shift+Enter 换行）')}
          autoSize={{ minRows: 1, maxRows: 6 }}
          variant="borderless"
          disabled={disabled}
          style={{ background: '#f7f4f8', borderRadius: 12, padding: '8px 14px' }}
        />
        <Tooltip title="生成插图（写入 assets/images）">
          <Button icon={<PictureOutlined />} onClick={() => void genImage()} disabled={disabled} />
        </Tooltip>
        <Tooltip title="生成视频（写入 assets/videos，耗时较长）">
          <Button icon={<VideoCameraOutlined />} onClick={() => void genVideo()} disabled={disabled} />
        </Tooltip>
        <Tooltip title={recording ? '录音中，点击结束并转写' : '语音输入（录音→自定义STT API）'}>
          <Button
            icon={<AudioOutlined />}
            danger={recording}
            onClick={() => void toggleStt()}
            disabled={disabled}
          />
        </Tooltip>
        {busy ? (
          <Button danger icon={<StopOutlined />} onClick={onStop} />
        ) : (
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={() => {
              if (text.trim()) {
                onSend(text);
                setText('');
              }
            }}
            disabled={!text.trim() || disabled}
            style={{ borderRadius: 12 }}
          />
        )}
      </div>
    </div>
  );
}
