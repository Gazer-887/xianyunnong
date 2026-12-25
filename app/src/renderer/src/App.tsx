import { useEffect, useState } from 'react';
import { Modal, Button } from 'antd';
import IconNav from './components/IconNav';
import FileTreePanel from './components/FileTreePanel';
import WorkArea from './components/WorkArea';
import AgentPanel from './components/AgentPanel';
import LLMSettingsPanel from './components/LLMSettingsPanel';
import KnowledgePanel from './components/KnowledgePanel';
import MaterialsPanel from './components/MaterialsPanel';
import StatusBar from './components/StatusBar';
import SkillsPanel from './components/SkillsPanel';
import AgentsPanel from './components/AgentsPanel';
import AssistantPanel from './components/AssistantPanel';
import type { ProjectProjection } from '../../preload/index.d';

/** 关闭确认弹窗内容（close 拦截后由主进程触发） */
function CloseConfirmModal() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const off = window.api.app.onCloseRequested(() => setOpen(true));
    return off;
  }, []);
  return (
    <Modal
      title='有未保存的修改'
      open={open}
      onCancel={() => setOpen(false)}
      footer={[
        <Button key='cancel' onClick={() => setOpen(false)}>取消</Button>,
        <Button key='discard' onClick={() => { setOpen(false); window.api.app.confirmClose(); }}>放弃修改</Button>,
        <Button key='save' type='primary' onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent('app:save-before-close')); }}>保存并关闭</Button>
      ]}
    >
      <div style={{ fontSize: 14 }}>当前章节有未保存的修改，关闭应用前要保存吗？</div>
    </Modal>
  );
}

function useKeyboardShortcuts(handlers: Record<string, () => void>) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const key = [e.ctrlKey && 'ctrl', e.shiftKey && 'shift', e.key.toLowerCase()].filter(Boolean).join('+');
      const h = handlers[key];
      if (h) { e.preventDefault(); h(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handlers]);
}

export default function App() {
  const [project, setProject] = useState<ProjectProjection | null>(null);
  const [pureMode] = useState(
    () =>
      (window as unknown as { __PURE_CHAT__?: boolean }).__PURE_CHAT__ === true ||
      window.location.hash.includes('pure')
  );
  const [activeNav, setActiveNav] = useState<string>('files');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assistOpen, setAssistOpen] = useState(false);
  useKeyboardShortcuts({
    'ctrl+s': () => window.dispatchEvent(new CustomEvent('app:save')),
    // 辅助创作面板（Ctrl+K 唤起）
    'ctrl+k': () => setAssistOpen(true)
  });

  useEffect(() => {
    // 启动时自动打开最近工程（若有）
    (async () => {
      const recent = await window.api.project.recent();
      if (recent.length > 0) {
        try {
          const proj = await window.api.project.openPath(recent[0].path);
          setProject(proj);
        } catch {
          /* 最近工程目录失效则停留欢迎页 */
        }
      }
    })();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden', background: '#faf7fa' }}>
      <CloseConfirmModal />
      {pureMode ? (
        <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <AgentPanel project={null} pure />
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
            <IconNav active={activeNav} onSelect={setActiveNav} onOpenSettings={() => setSettingsOpen(true)} />
            {activeNav === 'skills' ? (
              <SkillsPanel project={project} />
            ) : activeNav === 'agents' ? (
              <AgentsPanel project={project} />
            ) : activeNav === 'knowledge' ? (
              <KnowledgePanel project={project} />
            ) : activeNav === 'toolbox' ? (
              <MaterialsPanel project={project} onProjectChange={setProject} />
            ) : (
              <>
                <FileTreePanel project={project} onProjectChange={setProject} activeNav={activeNav} />
                <WorkArea project={project} onProjectChange={setProject} />
                <AgentPanel project={project} />
              </>
            )}
            <LLMSettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
          </div>
          <StatusBar project={project} />
          <AssistantPanel open={assistOpen} onClose={() => setAssistOpen(false)} />
        </>
      )}
    </div>
  );
}
