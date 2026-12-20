// 可选模型清单维护在内容仓库 openEDU/AI/image-models.json；插件不内置任何模型建议。
// 用户按自己的机器配置与用途挑模型，清单可独立更新，不必重打插件。

import type { PluginLocale } from '../../../shared/pluginTypes';

export interface ImageModel {
  tag: string;
  checkpoint?: string;
  mode: 'checkpoint' | 'workflow';
  license?: string;
  vram?: string;
  steps?: number;
  cfg?: number;
  width?: number;
  height?: number;
  label?: Partial<Record<PluginLocale, string>>;
  hint?: Partial<Record<PluginLocale, string>>;
}

export function localizedText(
  value: Partial<Record<PluginLocale, string>> | undefined,
  locale: PluginLocale,
): string {
  return value?.[locale] ?? value?.['zh-CN'] ?? value?.en ?? '';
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

/** 读取 AI/image-models.json；任何失败都返回空清单，由界面提示检查数据源。 */
export async function fetchImageModels(url: string | null): Promise<ImageModel[]> {
  if (!url) return [];
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return [];
    const parsed = JSON.parse(await response.text()) as unknown;
    const raw = (parsed as { models?: unknown })?.models;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((item): ImageModel[] => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
      const source = item as Record<string, unknown>;
      if (typeof source.tag !== 'string' || !source.tag.trim()) return [];
      const num = (key: string): number | undefined =>
        typeof source[key] === 'number' && Number.isFinite(source[key]) ? (source[key] as number) : undefined;
      return [{
        tag: source.tag.trim(),
        checkpoint: typeof source.checkpoint === 'string' ? source.checkpoint : undefined,
        mode: source.mode === 'workflow' ? 'workflow' : 'checkpoint',
        license: typeof source.license === 'string' ? source.license : undefined,
        vram: typeof source.vram === 'string' ? source.vram : undefined,
        steps: num('steps'),
        cfg: num('cfg'),
        width: num('width'),
        height: num('height'),
        label: localizedMap(source.label),
        hint: localizedMap(source.hint),
      }];
    });
  } catch {
    return [];
  }
}
