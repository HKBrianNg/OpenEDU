// EnglishWord 预生成音频位于 <course>/audio/<stem>/<slug>_{en,zh}.mp3。
// slug 规则与生成音频时一致：slugify(en) || slugify(name)，同章节重复词依次 -2/-3。
// 旧 english-wordbank 用的是 .audio/ 目录，这里必须用 data.json 配套的 audio/ 目录。

import type { ContentApi } from '../../../shared/pluginTypes';

export const COURSE = 'EnglishWord';

export interface SlugSourceItem {
  name?: string;
  en?: string;
  zh_sentense?: string;
  en_sentense?: string;
}

export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** 返回与章节数组下标一一对齐的 slug；四个文本字段全空的条目返回空串但仍占下标。 */
export function buildSlugs(items: SlugSourceItem[], stem: string): string[] {
  const used = new Set<string>();
  const pick = (base: string): string => {
    if (!used.has(base)) {
      used.add(base);
      return base;
    }
    for (let n = 2; ; n += 1) {
      const candidate = `${base}-${n}`;
      if (!used.has(candidate)) {
        used.add(candidate);
        return candidate;
      }
    }
  };

  return items.map((item, index) => {
    const zh = String(item.name ?? '').trim();
    const en = String(item.en ?? '').trim();
    const sentenceZh = String(item.zh_sentense ?? '').trim();
    const sentenceEn = String(item.en_sentense ?? '').trim();
    if (!zh && !en && !sentenceZh && !sentenceEn) return '';
    let slug = slugify(en) || slugify(zh);
    if (!slug) slug = `${stem}_${String(index + 1).padStart(3, '0')}`;
    return pick(slug);
  });
}

/** 没有 slug 时返回 undefined，由 playMp3OrSpeak 直接走浏览器 TTS。 */
export function wordAudioUrl(
  contentApi: ContentApi,
  stem: string,
  slug: string | undefined,
  lang: 'en' | 'zh' | 'yue',
): string | undefined {
  if (!stem || !slug) return undefined;
  return contentApi.assetUrl(COURSE, `audio/${stem}/${slug}_${lang}.mp3`);
}
