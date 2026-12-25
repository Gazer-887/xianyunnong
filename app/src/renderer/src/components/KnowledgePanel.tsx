import { useEffect, useState } from 'react';
import { Input, Button, List, Tag, Space, Empty, App as AntApp, Alert, Segmented, Divider, Card } from 'antd';
import { DatabaseOutlined, SearchOutlined, SyncOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useT } from '../language';
import FullTextQAPanel from './FullTextQAPanel';
import Markdown from './Markdown';
import type { ProjectProjection } from '../../../preload/index.d';

interface Hit {
  relativePath: string;
  title: string;
  category: string;
  line: number;
  score: number;
  snippet: string;
}

/** 知识库面板：语义检索 + 全文问答 */
export default function KnowledgePanel({ project }: { project: ProjectProjection | null }) {
  const { message } = AntApp.useApp();
  const { t } = useT();
  const [qaView, setQaView] = useState(false);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'semantic' | 'exact'>('semantic');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [searchMode, setSearchMode] = useState<string>('');
  const [building, setBuilding] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [scContent, setScContent] = useState('');
  const [scBusy, setScBusy] = useState(false);

  useEffect(() => {
    window.api.knowledge.scRead().then(setScContent).catch(() => {});
  }, []);

  const generateSc = async () => {
    setScBusy(true);
    setScContent('');
    const off = window.api.knowledge.scOnDelta((d) => setScContent((c) => c + d));
    try {
      const r = await window.api.knowledge.scGenerate();
      message.success(`智能上下文已生成：${r.chars} 字`);
    } catch (e) {
      message.error(String(e));
    } finally {
      off();
      setScBusy(false);
    }
  };

  const refreshStatus = async () => {
    const s = await window.api.knowledge.status();
    if (!s) return setStatus('未打开工程');
    if (!s.exists) return setStatus('索引未建立');
    setStatus(
      `${s.chunks} 个片段 · ${s.embedded ? '语义向量（' + s.model + '）' : '关键词降级（未配置 embedding 模型）'}`
    );
  };

  const build = async () => {
    setBuilding(true);
    try {
      const r = await window.api.knowledge.buildIndex();
      message.success(`索引完成：${r.chunks} 片段，${r.embedded ? '已向量化' : '关键词模式'}`);
      await refreshStatus();
    } catch (e) {
      message.error(String(e));
    } finally {
      setBuilding(false);
    }
  };

  const search = async () => {
    if (!query.trim()) return;
    if (mode === 'exact') {
      // 精确搜索：直接遍历工程 md（走语义检索的 keyword 降级路径）
      const r = await window.api.knowledge.search(query);
      setHits(r.hits.filter((h) => h.snippet.includes(query) || h.title.includes(query)));
      setSearchMode('exact');
    } else {
      const r = await window.api.knowledge.search(query);
      setHits(r.hits);
      setSearchMode(r.mode);
    }
  };

  const viewSwitch = (
    <Segmented
      value={qaView ? 'qa' : 'search'}
      onChange={(v) => setQaView(v === 'qa')}
      options={[
        { value: 'search', label: t('knowledge.search', '语义检索') },
        { value: 'qa', label: t('knowledge.qa', '全文问答') }
      ]}
    />
  );

  if (qaView) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, background: '#fbf8fb' }}>
        <div style={{ padding: '26px 48px 0' }}>{viewSwitch}</div>
        <FullTextQAPanel project={project} />
      </div>
    );
  }

  return (
    <main style={{ flex: 1, overflowY: 'auto', padding: '32px 48px', background: '#fbf8fb' }}>
      <h2 style={{ marginBottom: 4 }}>{t('knowledge.title', '知识库')}</h2>
      <p style={{ color: '#8e8296', marginBottom: 20 }}>
        对全工程建立索引，用自然语言检索设定、角色与前文细节（语义检索 · 纯本地）
      </p>
      <div style={{ marginBottom: 14 }}>{viewSwitch}</div>

      <Space style={{ marginBottom: 12 }}>
        <Segmented
          value={mode}
          onChange={(v) => setMode(v as 'semantic' | 'exact')}
          options={[
            { value: 'semantic', label: t('knowledge.semantic', '语义搜索') },
            { value: 'exact', label: t('knowledge.exact', '精确搜索') }
          ]}
        />
        <Input
          style={{ width: 420 }}
          placeholder={
            mode === 'semantic'
              ? '用自然语言描述你想查找的内容，如「主角初次登场的场景」'
              : '输入关键词'
          }
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onPressEnter={() => void search()}
          prefix={<SearchOutlined />}
        />
        <Button type="primary" onClick={() => void search()}>
          搜索
        </Button>
        <Button icon={<DatabaseOutlined />} loading={building} onClick={build}>
          {t('knowledge.rebuild', '重建索引')}
        </Button>
        <Button icon={<SyncOutlined />} onClick={refreshStatus}>
          状态
        </Button>
      </Space>

      {status && (
        <Alert
          type="info"
          showIcon
          message={status}
          style={{ marginBottom: 16, maxWidth: 760 }}
          action={
            <a onClick={refreshStatus} style={{ fontSize: 12 }}>
              刷新
            </a>
          }
        />
      )}

      {hits === null ? (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="输入查询开始检索；首次使用请先「重建索引」"
          style={{ marginTop: 60 }}
        />
      ) : hits.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到相关内容" />
      ) : (
        <List
          dataSource={hits}
          style={{ maxWidth: 860 }}
          header={
            <span style={{ fontSize: 12, color: '#8e8296' }}>
              找到 {hits.length} 个相关片段 ·{' '}
              {searchMode === 'vector' ? '语义向量排序' : '关键词匹配'}
            </span>
          }
          renderItem={(h, i) => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    <Tag color="magenta">{h.category}</Tag>
                    <strong>{h.title}</strong>
                    <span style={{ fontSize: 12, color: '#a09aac' }}>
                      {h.relativePath}:{h.line}
                    </span>
                    <span style={{ fontSize: 11, color: '#b7acbd' }}>
                      相关度 #{i + 1} · {h.score.toFixed(3)}
                    </span>
                  </Space>
                }
                description={<span style={{ fontSize: 13, color: '#6b5f72' }}>{h.snippet}</span>}
              />
            </List.Item>
          )}
        />
      )}

      <Divider />
      <Card
        size="small"
        title={
          <Space>
            <ThunderboltOutlined style={{ color: '#d6609c' }} />
            智能上下文（Smart Context）
          </Space>
        }
        extra={
          <Space>
            <Button size="small" loading={scBusy} onClick={generateSc}>
              {scBusy ? '提炼中…' : '提炼生成'}
            </Button>
            <Button size="small" onClick={() => window.api.knowledge.scRead().then(setScContent)}>
              刷新
            </Button>
          </Space>
        }
        style={{ maxWidth: 860 }}
      >
        <p style={{ fontSize: 12, color: '#8e8296', marginTop: 0 }}>
          按提炼要求综合全工程生成全局上下文（风格/人物/世界观/故事脉络），写作时自动注入。
        </p>
        <div
          style={{
            maxHeight: 300,
            overflowY: 'auto',
            background: '#f9f5fa',
            borderRadius: 8,
            padding: 12,
            fontSize: 12,
            lineHeight: 1.7
          }}
        >
          {scContent ? <Markdown size={12}>{scContent}</Markdown> : '（尚未生成——点「提炼生成」）'}
        </div>
      </Card>
    </main>
  );
}
