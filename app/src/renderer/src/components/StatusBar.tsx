import { useEffect, useState } from 'react';
import { Drawer } from 'antd';
import MediaJobsPanel from './MediaJobsPanel';

interface Props {
  project: { rootPath: string; meta: { name: string } } | null;
  activeFile?: string | null;
}

/** 底部状态栏：字数 / MCP / 媒体任务信息条，任务台入口 */
export default function StatusBar({ project, activeFile }: Props) {
  const [wordCount, setWordCount] = useState<number>(0);
  const [mcpInfo, setMcpInfo] = useState<string>('MCP 未配置');
  const [mediaBusy, setMediaBusy] = useState<string>('媒体任务空闲');
  const [jobsOpen, setJobsOpen] = useState(false);
  const [runningCount, setRunningCount] = useState(0);

  useEffect(() => {
    if (!project) {
      setWordCount(0);
      return;
    }
    (async () => {
      const chapters = await window.api.project.entries('chapters');
      let total = 0;
      for (const c of chapters) {
        const text = await window.api.project.readFile(c.relativePath).catch(() => '');
        total += text.replace(/\s/g, '').length;
      }
      setWordCount(total);
    })();
  }, [project, activeFile]);

  useEffect(() => {
    window.api.mcp.status().then((list) => {
      const connected = list.filter((m) => m.connected);
      setMcpInfo(
        list.length === 0
          ? 'MCP 未配置'
          : `MCP ${connected.length}/${list.length} 已连接 · ${connected.reduce((n, m) => n + m.tools, 0)} 工具`
      );
    }).catch(() => setMcpInfo('MCP 未配置'));
  }, []);

  // 媒体任务状态跟踪（点击打开任务台）
  useEffect(() => {
    const refresh = (list: Array<{ status: string }>) => {
      const running = list.filter((j) => j.status === 'running').length;
      const failed = list.filter((j) => j.status === 'failed').length;
      setRunningCount(running);
      setMediaBusy(running > 0 ? `媒体任务：${running} 个进行中` : failed > 0 ? `媒体任务：${failed} 个失败` : '媒体任务空闲');
    };
    window.api.media.jobs().then(refresh).catch(() => {});
    return window.api.media.onJobsChanged(refresh as never);
  }, []);

  return (
    <>
      <footer
        style={{
          height: 26,
          flex: '0 0 26px',
          display: 'flex',
          alignItems: 'center',
          gap: 16,
          padding: '0 14px',
          borderTop: '1px solid #ede8f0',
          background: '#fff',
          fontSize: 11,
          color: '#8e8296',
          userSelect: 'none'
        }}
      >
        <span>v0.1.0</span>
        <span style={{ color: '#d4cad6' }}>|</span>
        <span>{mcpInfo}</span>
        <span style={{ color: '#d4cad6' }}>|</span>
        <span>章节总字数：{wordCount.toLocaleString()} 字</span>
        <span style={{ color: '#d4cad6' }}>|</span>
        <span
          onClick={() => setJobsOpen(true)}
          style={{ cursor: 'pointer', color: runningCount > 0 ? '#d6609c' : undefined }}
          title="点击打开媒体任务台"
        >
          {mediaBusy}
        </span>
        <div style={{ flex: 1 }} />
        {project && <span title={project.rootPath}>{project.meta.name}</span>}
      </footer>
      <Drawer title="媒体任务台" open={jobsOpen} onClose={() => setJobsOpen(false)} width={460}>
        <MediaJobsPanel />
      </Drawer>
    </>
  );
}
