import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { APP_DICT } from './locales/app-dict';

/**
 * 语言切换（六语言）
 * 界面文案通过 useT() 取用：先查界面文案词典，缺失则回退传入的中文默认值
 */

const LANG_KEY = 'xianyunnong.lang';

export const LANGUAGES = [
  { code: 'zh', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' }
] as const;

export type LangCode = (typeof LANGUAGES)[number]['code'];

interface LangCtx {
  lang: LangCode;
  setLang: (l: LangCode) => void;
  /** 取译文：key 为词典键；fallback 为中文默认文案 */
  t: (key: string, fallback: string) => string;
}

const Ctx = createContext<LangCtx>({
  lang: 'zh',
  setLang: () => {},
  t: (_k, f) => f
});

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<LangCode>(() => {
    const saved = localStorage.getItem(LANG_KEY) as LangCode | null;
    return saved && LANGUAGES.some((l) => l.code === saved) ? saved : 'zh';
  });

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
    document.documentElement.lang = lang;
  }, [lang]);

  const t = (key: string, fallback: string): string => {
    // 查找顺序：界面文案词典 → 传入的中文默认值
    return APP_DICT[lang]?.[key] ?? fallback;
  };

  return <Ctx.Provider value={{ lang, setLang: setLangState, t }}>{children}</Ctx.Provider>;
}

export function useT() {
  return useContext(Ctx);
}
