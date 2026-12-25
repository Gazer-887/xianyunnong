import React from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, theme, App as AntApp } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import enUS from 'antd/locale/en_US';
import jaJP from 'antd/locale/ja_JP';
import deDE from 'antd/locale/de_DE';
import esES from 'antd/locale/es_ES';
import zhTW from 'antd/locale/zh_TW';
import App from './App';
import { LangProvider, useT } from './language';

const ANTD_LOCALES: Record<string, typeof zhCN> = {
  zh: zhCN,
  'zh-TW': zhTW,
  en: enUS,
  ja: jaJP,
  de: deDE,
  es: esES
};

function Shell() {
  const { lang } = useT();
  return (
    <ConfigProvider
      locale={ANTD_LOCALES[lang] ?? zhCN}
      theme={{
        algorithm: theme.defaultAlgorithm,
        token: {
          colorPrimary: '#d6609c',
          colorInfo: '#9b6bcb',
          colorLink: '#c75b9a',
          colorBgLayout: '#faf7fb',
          colorBgContainer: '#ffffff',
          borderRadius: 10,
          fontFamily:
            "'Alibaba Sans', 'PingFang SC', 'Microsoft YaHei', system-ui, sans-serif"
        },
        components: {
          Button: { borderRadius: 10 },
          Card: { borderRadius: 12 },
          Input: { borderRadius: 8 }
        }
      }}
    >
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <LangProvider>
      <Shell />
    </LangProvider>
  </React.StrictMode>
);
