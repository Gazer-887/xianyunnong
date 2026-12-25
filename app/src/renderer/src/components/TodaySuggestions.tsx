import { useEffect, useState } from 'react';
import { Card, Button, Modal, Radio, Input, App as AntApp, Space } from 'antd';
import { BulbOutlined, PlusOutlined } from '@ant-design/icons';

/**
 * 今日创作建议卡
 * 本地生成：基于工程状态给可执行建议，无需联网/模型
 */

interface Props {
  project: { rootPath: string; meta: Record<string, unknown> } | null;
  onAction: (action: string) => void;
}

export default function TodaySuggestions({ project, onAction }: Props) {
  const [stats, setStats] = useState<{ chapters: number; roles: number; objects: number; outline: number } | null>(null);

  useEffect(() => {
    if (!project) return;
    (async () => {
      const [chapters, roles, objects, outline] = await Promise.all([
        window.api.project.entries('chapters'),
        window.api.project.entries('roles'),
        window.api.project.entries('objects'),
        window.api.project.entries('outline')
      ]);
      setStats({
        chapters: chapters.length,
        roles: roles.length,
        objects: objects.length,
        outline: outline.length
      });
    })();
  }, [project]);

  if (!project || !stats) return null;

  const tips: Array<{ text: string; action: string; cta: string }> = [];
  if (stats.outline === 0) {
    tips.push({ text: '还没有大纲——先让智能体帮你搭总纲，创作方向会更稳。', action: 'outline', cta: '生成大纲' });
  }
  if (stats.roles === 0) {
    tips.push({ text: '角色库是空的——设定主角与关键人物，AI 写作时才能保持人物一致。', action: 'roles', cta: '设计角色' });
  }
  if (stats.objects === 0) {
    tips.push({ text: '世界观设定缺失——补充时代、地点与规则，能显著提升长篇一致性。', action: 'objects', cta: '建立设定' });
  }
  if (stats.chapters === 0) {
    tips.push({ text: '还没有章节——从第一章开始，AI 可以按你的梗概扩写正文。', action: 'chapter', cta: '写第一章' });
  }
  if (tips.length === 0) {
    tips.push({ text: '工程结构完整——继续推进当前章节，或让我帮你检查前后伏笔一致性。', action: 'continue', cta: '继续创作' });
  }

  return (
    <Card
      size="small"
      style={{ maxWidth: 560, marginBottom: 20, background: '#fef8fb', borderColor: '#f0cee0' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <BulbOutlined style={{ color: '#d6609c', fontSize: 16 }} />
        <strong style={{ fontSize: 14 }}>今日创作建议</strong>
        <span style={{ fontSize: 11, color: '#a09aac' }}>
          {stats.chapters} 章 · {stats.roles} 角色 · {stats.objects} 设定
        </span>
      </div>
      {tips.map((t) => (
        <div
          key={t.action}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '6px 0',
            fontSize: 13,
            color: '#6b5f72'
          }}
        >
          <span style={{ flex: 1 }}>{t.text}</span>
          <Button size="small" type="link" onClick={() => onAction(t.action)}>
            {t.cta}
          </Button>
        </div>
      ))}
    </Card>
  );
}
