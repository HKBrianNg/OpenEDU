// 可选模型清单维护在内容仓库 openEDU/AI/models.json；插件不内置任何模型建议。
// 用户按自己的硬件与语言挑模型，清单可独立更新，不必重打插件。

import type { PluginLocale } from '../../../shared/pluginTypes';

export interface RecommendedModel {
  tag: string;
  size?: string;
  ram?: string;
  langs?: string[];
  caps?: string[];
  label?: Partial<Record<PluginLocale, string>>;
  hint?: Partial<Record<PluginLocale, string>>;
}

export function localizedText(
  value: Partial<Record<PluginLocale, string>> | undefined,
  locale: PluginLocale,
): string {
  return value?.[locale] ?? value?.['zh-CN'] ?? value?.en ?? '';
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function localizedMap(value: unknown): Partial<Record<PluginLocale, string>> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const result: Partial<Record<PluginLocale, string>> = {};
  (['zh-CN', 'zh-TW', 'en'] as const).forEach((key) => {
    if (typeof source[key] === 'string') result[key] = source[key] as string;
  });
  return result;
}

/** 读取 AI/models.json；任何失败都返回空清单，由界面提示检查数据源。 */
export async function fetchRecommendedModels(url: string | null): Promise<RecommendedModel[]> {
  if (!url) return [];
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return [];
    const parsed = JSON.parse(await response.text()) as unknown;
    if (!parsed || typeof parsed !== 'object') return [];
    const raw = (parsed as { models?: unknown }).models;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item): RecommendedModel[] => {
      if (!item || typeof item !== 'object') return [];
      const source = item as Record<string, unknown>;
      if (typeof source.tag !== 'string' || !source.tag.trim()) return [];
      return [
        {
          tag: source.tag.trim(),
          size: typeof source.size === 'string' ? source.size : undefined,
          ram: typeof source.ram === 'string' ? source.ram : undefined,
          langs: stringList(source.langs),
          caps: stringList(source.caps),
          label: localizedMap(source.label),
          hint: localizedMap(source.hint),
        },
      ];
    });
  } catch {
    return [];
  }
}
