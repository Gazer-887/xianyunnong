import {
  PlusOutlined,
  FileTextOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  RobotOutlined,
  BookOutlined,
  AppstoreOutlined,
  BulbOutlined,
  SettingOutlined,
  GlobalOutlined
} from '@ant-design/icons';
import { Tooltip, Dropdown } from 'antd';
import { LANGUAGES, useT } from '../language';
import NotificationCenter from './NotificationCenter';

interface Props {
  active: string;
  onSelect: (key: string) => void;
  onOpenSettings: () => void;
}

/** 最左图标导航栏（64px 窄栏） */
export default function IconNav({ active, onSelect, onOpenSettings }: Props) {
  const { lang, setLang, t } = useT();
  const navItems = [
    { key: 'files', icon: <FileTextOutlined />, label: t('nav.files', '文件') },
    { key: 'search', icon: <SearchOutlined />, label: t('nav.search', '搜索') },
    { key: 'skills', icon: <ThunderboltOutlined />, label: t('nav.skills', '技能') },
    { key: 'agents', icon: <RobotOutlined />, label: t('nav.agents', '智能') },
    { key: 'knowledge', icon: <BookOutlined />, label: t('nav.knowledge', '知识') },
    { key: 'toolbox', icon: <AppstoreOutlined />, label: t('nav.toolbox', '百宝箱') }
  ];
  return (
    <nav
      style={{
        width: 64,
        background: '#fff',
        borderRight: '1px solid #efe9f0',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        padding: '10px 0',
        gap: 2
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 10,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#9b6bcb',
          background: '#f3ecfa',
          fontSize: 18,
          marginBottom: 6
        }}
      >
        <PlusOutlined />
      </div>
      {navItems.map((item) => (
        <Tooltip key={item.key} title={item.label} placement="right">
          <div
            onClick={() => onSelect(item.key)}
            style={{
              width: 44,
              height: 48,
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              cursor: 'pointer',
              color: active === item.key ? '#d6609c' : '#6b5f72',
              background: active === item.key ? '#fce7f0' : 'transparent',
              fontSize: 12
            }}
          >
            <span style={{ fontSize: 17 }}>{item.icon}</span>
            {item.label}
          </div>
        </Tooltip>
      ))}
      <div style={{ flex: 1 }} />
      {/* 通知中心 */}
      <div style={{ marginBottom: 4 }}>
        <NotificationCenter />
      </div>
      <Dropdown
        menu={{
          selectable: true,
          selectedKeys: [lang],
          items: LANGUAGES.map((l) => ({ key: l.code, label: l.label })),
          onClick: ({ key }) => setLang(key as never)
        }}
      >
        <Tooltip title={t('settings.language', '界面语言')} placement="right">
          <div style={{ padding: 10, cursor: 'pointer', color: lang === 'zh' ? '#6b5f72' : '#d6609c' }}>
            <GlobalOutlined />
          </div>
        </Tooltip>
      </Dropdown>
      <Tooltip title="灵感" placement="right">
        <div style={{ padding: 10, cursor: 'pointer', color: '#6b5f72' }}>
          <BulbOutlined />
        </div>
      </Tooltip>
      <Tooltip title={t('settings.title', '设置')} placement="right">
        <div onClick={onOpenSettings} style={{ padding: 10, cursor: 'pointer', color: '#6b5f72' }}>
          <SettingOutlined />
        </div>
      </Tooltip>
    </nav>
  );
}
