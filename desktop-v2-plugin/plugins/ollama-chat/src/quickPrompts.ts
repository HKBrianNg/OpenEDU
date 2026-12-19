// 默认常问词来自内容仓库 openEDU/AI/prompt.json（由 content-core 给出 URL）。
// 用户在插件里的增删改只写本机 localStorage，作为对默认清单的覆盖，不回写内容仓库。

import type { PluginLocale } from '../../../shared/pluginTypes';

export interface QuickPrompt {
  id: string;
  text: string;
}

const STORAGE_KEY = 'openedu-ollama-chat.quick-prompts.v1';

/** 内置清单只用于离线、CDN 不可达或 prompt.json 格式有误时兜底。 */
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

function toTexts(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const texts = value
    .map((item) =>
      typeof item === 'string' ? item : (item as { text?: unknown } | null)?.text,
    )
    .filter((text): text is string => typeof text === 'string' && Boolean(text.trim()))
    .map((text) => text.trim());
  return texts.length ? texts : null;
}

/** 兼容 { prompts: { "zh-CN": [...] } }、{ "zh-CN": [...] } 与顶层字符串数组。 */
function pickLocaleTexts(parsed: unknown, locale: PluginLocale): string[] | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const root = parsed as Record<string, unknown>;
  const source =
    root.prompts && typeof root.prompts === 'object' ? root.prompts : root;
  if (Array.isArray(source)) return toTexts(source);
  const byLocale = source as Record<string, unknown>;
  return toTexts(byLocale[locale]) ?? toTexts(byLocale['zh-CN']) ?? null;
}

/** 读取维护在 AI/prompt.json 的默认清单；任何失败都回落到内置清单，不抛错。 */
export async function fetchPromptDefaults(
  url: string | null,
  locale: PluginLocale,
): Promise<{ texts: string[]; fromFile: boolean }> {
  if (url) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (response.ok) {
        const parsed = JSON.parse(await response.text()) as unknown;
        const texts = pickLocaleTexts(parsed, locale);
        if (texts) return { texts, fromFile: true };
      }
    } catch {
      /* 离线或内容仓库暂不可达 */
    }
  }
  return { texts: DEFAULTS[locale], fromFile: false };
}

export function defaultQuickPrompts(locale: PluginLocale): QuickPrompt[] {
  return DEFAULTS[locale].map((text) => ({ id: makeId(), text }));
}

export function hasSavedQuickPrompts(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearQuickPrompts(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 隐私模式下 localStorage 不可用，本次会话内仍可正常使用 */
  }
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
