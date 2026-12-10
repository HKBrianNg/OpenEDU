// EnglishWord 预生成音频路径（与 VoiceAdmin / 旧 desktop 的 slug 规则逐字符一致）。
// 音频文件位于 <course>/.audio/<stem>/<slug>[_content]_{zh,en,yue}.mp3。
// 开头的 "." 是目录名的一部分，必须原样交给 contentApi.assetUrl 编码，不能自己 encodeURIComponent。

import type { ContentApi } from '../../../../shared/pluginTypes';
import { COURSES } from '../paths';

export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface SlugSourceItem {
  name?: string;
  en?: string;
  zh_sentense?: string;
  en_sentense?: string;
}

/**
 * 按文件数组顺序生成 slug：slugify(en) || slugify(name)，回退 <stem>_序号；
 * 同章节重复词依次加 -2/-3；四个文本字段全空的条目跳过但仍占数组下标。
 */
export function buildEnglishWordSlugs(items: SlugSourceItem[], stem: string): string[] {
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

export function englishWordAudioPath(opts: {
  stem: string;
  slug: string;
  part: 'title' | 'content';
  lang: 'zh' | 'en' | 'yue';
}): string {
  const suffix = opts.part === 'content' ? '_content' : '';
  return `.audio/${opts.stem}/${opts.slug}${suffix}_${opts.lang}.mp3`;
}

/** slug 或 stem 缺失时返回 undefined，由调用方直接走浏览器 TTS。 */
export function wordAudioUrl(
  contentApi: ContentApi,
  stem: string,
  slug: string | undefined,
  part: 'title' | 'content',
  lang: 'zh' | 'en' | 'yue',
): string | undefined {
  if (!stem || !slug) return undefined;
  return contentApi.assetUrl(COURSES.word, englishWordAudioPath({ stem, slug, part, lang }));
}
