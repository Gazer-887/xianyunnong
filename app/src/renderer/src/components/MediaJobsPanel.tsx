import { useEffect, useState } from 'react';
import { Empty, List, Button, Tag, Typography } from 'antd';
import { PictureOutlined, VideoCameraOutlined, ReloadOutlined, RedoOutlined, AudioOutlined } from '@ant-design/icons';

interface MediaJob {
  id: string;
  kind: 'image' | 'video' | 'audio';
  prompt: string;
  status: 'running' | 'done' | 'failed';
  error?: string;
  resultPath?: string;
  createdAt: number;
  updatedAt: number;
}

/** 媒体任务台：图片/视频生成任务列表（状态 + 失败重试） */
export default function MediaJobsPanel() {
  const [jobs, setJobs] = useState<MediaJob[]>([]);

  const load = async () => {
    const list = await window.api.media.jobs();
    setJobs(list);
  };

  useEffect(() => {
    void load();
    const off = window.api.media.onJobsChanged((list) => {
      setJobs(list as MediaJob[]);
    });
    return off;
  }, []);

  const retry = async (id: string) => {
    await window.api.media.retryJob(id);
  };

  const statusTag = (j: MediaJob) => {
    if (j.status === 'running') return <Tag color="processing">进行中</Tag>;
    if (j.status === 'done') return <Tag color="magenta">完成</Tag>;
    return <Tag color="error">失败</Tag>;
  };

  return (
    <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <h3 style={{ margin: 0, flex: 1 }}>媒体任务台</h3>
        <Button size='small' icon={<ReloadOutlined />} onClick={() => void load()}>刷新</Button>
      </div>
      {jobs.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='暂无任务——在对话输入框写描述后点图片/视频按钮发起' style={{ marginTop: 40 }} />
      ) : (
        <List
          dataSource={jobs}
          renderItem={(j) => (
            <List.Item
              actions={
                j.status === 'failed'
                  ? [<Button key='retry' size='small' icon={<RedoOutlined />} onClick={() => void retry(j.id)}>重试</Button>]
                  : undefined
              }
            >
              <List.Item.Meta
                avatar={j.kind === 'image' ? <PictureOutlined style={{ fontSize: 22, color: '#d6609c' }} /> : j.kind === 'video' ? <VideoCameraOutlined style={{ fontSize: 22, color: '#9b6bcb' }} /> : <AudioOutlined style={{ fontSize: 22, color: '#6b5f72' }} />}
                title={
                  <Typography.Text style={{ fontSize: 13 }} ellipsis>
                    {j.prompt}
                  </Typography.Text>
                }
                description={
                  <div style={{ fontSize: 11, color: '#8e8296' }}>
                    {statusTag(j)} · {new Date(j.updatedAt).toLocaleString()}
                    {j.resultPath && <div>产出：{j.resultPath}</div>}
                    {j.error && <div style={{ color: '#cf1322' }}>{j.error}</div>}
                  </div>
                }
              />
            </List.Item>
          )}
        />
      )}
    </div>
  );
}
