// 数据源：EnglishWord/data.json 定义级别（章），每个 contentLink 指向课程根目录下的章节 JSON。
// 章节 JSON 是数组，条目含 name(中文)、en(英文)、group(分类)、例句中英文。

import { safeJsonFetch } from '../../../shared/english/fetchJson';
import type { ContentApi } from '../../../shared/pluginTypes';
import { buildSlugs, COURSE, wordAudioUrl, type SlugSourceItem } from './audio';

export interface VocabularyLevel {
  id: string;
  name: string;
  en: string;
  contentLink: string;
}

export interface VocabularyWord {
  key: string;
  en: string;
  zh: string;
  group: string;
  audioUrlEn?: string;
  audioUrlZh?: string;
  audioUrlYue?: string;
  thumb?: string;
  image?: string;
}

export interface LevelData {
  level: VocabularyLevel;
  words: VocabularyWord[];
  groups: string[];
}

function asText(value: unknown): string {
  if (value == null) return '';
  return (typeof value === 'string' ? value : String(value)).trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stemOf(contentLink: string): string {
  return contentLink.replace(/\.json$/i, '').replace(/^.*\//, '');
}

export async function loadLevels(contentApi: ContentApi): Promise<VocabularyLevel[]> {
  const index = await safeJsonFetch<{ chapters?: unknown }>(
    contentApi.assetUrl(COURSE, 'data.json'),
  );
  const chapters = Array.isArray(index?.chapters) ? index.chapters : [];
  return chapters
    .filter(isRecord)
    .map((chapter) => {
      const contentLink = asText(chapter.contentLink);
      const id = stemOf(contentLink);
      return {
        id,
        name: asText(chapter.name) || id,
        en: asText(chapter.en) || id,
        contentLink,
      };
    })
    .filter((level) => level.id && level.contentLink);
}

export async function loadLevel(
  contentApi: ContentApi,
  level: VocabularyLevel,
): Promise<LevelData> {
  const raw = await safeJsonFetch<unknown>(contentApi.assetUrl(COURSE, level.contentLink));
  const items: SlugSourceItem[] = Array.isArray(raw)
    ? raw.filter(isRecord).map((item) => ({
        name: asText(item.name),
        en: asText(item.en),
        zh_sentense: asText(item.zh_sentense),
        en_sentense: asText(item.en_sentense),
      }))
    : [];
  const slugs = buildSlugs(items, level.id);
  const words: VocabularyWord[] = [];

  (Array.isArray(raw) ? raw : []).forEach((entry, index) => {
    const item = items[index];
    const slug = slugs[index];
    if (!item || !slug) return;
    const en = item.en ?? '';
    const zh = item.name ?? '';
    if (!en && !zh) return;
    const audioUrlEn = wordAudioUrl(contentApi, level.id, slug, 'en');
    const audioUrlZh = wordAudioUrl(contentApi, level.id, slug, 'zh');
    const audioUrlYue = wordAudioUrl(contentApi, level.id, slug, 'yue');
    // 图片按去重前的 slug 命名（同章节重复词共用一张图），缩略图优先、原图兜底。
    const imageFile = `${slug.replace(/-\d+$/, '')}.jpg`;
    const thumb = contentApi.assetUrl(COURSE, `content/thumb/${imageFile}`);
    const image = contentApi.assetUrl(COURSE, `content/${imageFile}`);
    words.push({
      key: `${level.id}:${index}`,
      en,
      zh,
      group: isRecord(entry) ? asText(entry.group) : '',
      ...(audioUrlEn ? { audioUrlEn } : {}),
      ...(audioUrlZh ? { audioUrlZh } : {}),
      ...(audioUrlYue ? { audioUrlYue } : {}),
      thumb,
      image,
    });
  });

  const groups = Array.from(new Set(words.map((word) => word.group).filter(Boolean)));
  return { level, words, groups };
}
