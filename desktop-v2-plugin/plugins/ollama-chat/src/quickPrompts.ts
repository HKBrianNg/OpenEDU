// 常问词（快捷提问）只影响本插件的展示，存在 localStorage，不写进度档案也不发到服务端。

import type { PluginLocale } from '../../../shared/pluginTypes';

export interface QuickPrompt {
  id: string;
  text: string;
}

const STORAGE_KEY = 'openedu-ollama-chat.quick-prompts.v1';

const DEFAULTS: Record<PluginLocale, string[]> = {
  'zh-CN': [
    '用一句话解释什么是大语言模型',
    '把这段话改写得简洁清楚',
    '给我三个学习英文短句的方法',
    '总结下面这段文字的要点',
  ],
  'zh-TW': [
    '用一句話解釋什麼是大型語言模型',
    '把這段話改寫得簡潔清楚',
    '給我三個學習英文短句的方法',
    '總結下面這段文字的重點',
  ],
  en: [
    'Explain what a large language model is in one sentence',
    'Rewrite this paragraph to be concise and clear',
    'Give me three ways to practise everyday English phrases',
    'Summarise the key points of the text below',
  ],
};

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function defaultQuickPrompts(locale: PluginLocale): QuickPrompt[] {
  return DEFAULTS[locale].map((text) => ({ id: makeId(), text }));
}

export function loadQuickPrompts(locale: PluginLocale): QuickPrompt[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultQuickPrompts(locale);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaultQuickPrompts(locale);
    return parsed
      .filter((item): item is QuickPrompt => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' && item.id ? item.id : makeId(),
        text: typeof item.text === 'string' ? item.text : '',
      }))
      .filter((item) => item.text.trim());
  } catch {
    return defaultQuickPrompts(locale);
  }
}

export function saveQuickPrompts(items: QuickPrompt[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* 隐私模式下 localStorage 不可用，本次会话内仍可正常使用 */
  }
}
