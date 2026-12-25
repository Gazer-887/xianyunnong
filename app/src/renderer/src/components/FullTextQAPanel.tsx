import { useState } from 'react';
import { Input, Button, Empty, App as AntApp, Typography, Card, Spin, Space, Select, Switch } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import Markdown from './Markdown';

const RANGE_OPTIONS = [
  { value: 'chapters', label: '章节' },
  { value: 'outline', label: '大纲' },
  { value: 'roles', label: '角色' },
  { value: 'objects', label: '设定' },
  { value: 'rules', label: '规则' },
  { value: 'inspirations', label: '灵感' },
  { value: 'materials', label: '素材' },
  { value: 'records', label: '记录' }
];

export default function FullTextQAPanel({ project }: { project: { rootPath: string; meta: { name: string } } | null }) {
  const { message } = AntApp.useApp();
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);
  const [stats, setStats] = useState('');
  // 范围选择：空 = 全部分类；选定后仅检索该范围
  const [range, setRange] = useState<string[]>([]);
  // 压缩长上下文：片段过多时截断保关键信息
  const [compress, setCompress] = useState(true);

  const ask = async () => {
    if (!question.trim() || !project) return;
    setLoading(true);
    setAnswer('');
    try {
      const search = await window.api.knowledge.search(question);
      const filtered = range.length > 0 ? search.hits.filter((h) => range.includes(h.category)) : search.hits;
      // 压缩：上下文超阈值时逐片段截断（保标题与开头关键句）
      const LIMIT = 12000;
      let context = filtered.map((h, i) => `[${i + 1}] ${h.title}: ${h.snippet}`).join('\n');
      let compressed = false;
      if (compress && context.length > LIMIT) {
        const budget = Math.max(200, Math.floor(LIMIT / Math.max(1, filtered.length)) - 10);
        context = filtered
          .map((h, i) => `[${i + 1}] ${h.title}: ${h.snippet.slice(0, budget)}…`)
          .join('\n');
        compressed = true;
      }
      const tokens = Math.max(1, Math.round(context.length / 4));
      const rangeLabel = range.length > 0 ? range.map((r) => RANGE_OPTIONS.find((o) => o.value === r)?.label ?? r).join('+') : '全部';
      setStats(
        `检索到 ${filtered.length} 个相关片段（${search.mode === 'vector' ? '语义' : '关键词'}）· 范围：${rangeLabel}` +
        ` · 上下文约 ${tokens} tokens${compressed ? '（已压缩）' : ''}`
      );
      const { runId } = await window.api.agent.run({
        department: 'editorial',
        message: `基于以下上下文回答问题${rangeLabel !== '全部' ? `（仅使用范围「${rangeLabel}」内的内容）` : ''}：\n${context}\n\n问题：${question}`
      });
      const off = window.api.agent.runOnEvent(runId, (e: Record<string, unknown>) => {
        if (e.type === 'text-delta') setAnswer((a) => a + (e.delta as string));
        if (e.type === 'run-done' || e.type === 'run-error') { off(); setLoading(false); }
      });
    } catch (e) {
      message.error(String(e));
      setLoading(false);
    }
  };

  if (!project) {
    return <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a09aac' }}>打开工程后使用全文问答</main>;
  }

  return (
    <main style={{ flex: 1, overflowY: 'auto', padding: '32px 48px', background: '#fbf8fb' }}>
      <h2 style={{ marginBottom: 4 }}>全文问答</h2>
      <p style={{ color: '#8e8296', marginBottom: 20 }}>对工程全文提问，AI 基于检索到的相关内容回答；可选范围限定回答依据。</p>
      <Space direction='vertical' style={{ width: '100%', maxWidth: 720, marginBottom: 12 }}>
        <Select
          mode='multiple'
          allowClear
          placeholder='回答范围（不选 = 全部内容）'
          value={range}
          onChange={setRange}
          options={RANGE_OPTIONS}
          style={{ width: '100%' }}
          maxTagCount={4}
        />
        <div>
          <Switch size='small' checked={compress} onChange={setCompress} />{' '}
          <Typography.Text type='secondary' style={{ fontSize: 12 }}>压缩长上下文（片段过多时自动截断保关键信息）</Typography.Text>
        </div>
        <Space.Compact style={{ width: '100%' }}>
          <Input placeholder='对工程内容提问…' value={question} onChange={(e) => setQuestion(e.target.value)} onPressEnter={() => void ask()} prefix={<SearchOutlined />} />
          <Button type='primary' loading={loading} onClick={() => void ask()}>提问</Button>
        </Space.Compact>
      </Space>
      {stats && <Typography.Text type='secondary' style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>{stats}</Typography.Text>}
      {answer ? (
        <Card size='small' style={{ maxWidth: 760, background: '#fef8fb', borderColor: '#f0cee0' }}>
          <Markdown size={14}>{answer}</Markdown>
        </Card>
      ) : loading ? (
        <Spin />
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='输入问题开始全文问答' style={{ marginTop: 40 }} />
      )}
    </main>
  );
}
