// 插件自包含的数据契约（对应旧 desktop 的 VoiceAdmin voiceTypes / book JSON 结构）。

/** 与 legacy VoiceEntry 同形：一行可朗读文本的索引、slug 与 mp3 生成标记 */
export interface VoiceEntry {
  id: string;
  stem: string;
  index: number;
  chapter: string;
  part: 'title' | 'content';
  slug: string;
  zh: string;
  en: string;
  zhOk: boolean;
  enOk: boolean;
  yueOk: boolean;
}

export type GenLang = 'zh' | 'en' | 'yue';

export interface BookInfo {
  name?: string;
  en?: string;
  icon?: string;
  contentLink?: string;
}

export interface BookIndex {
  books?: BookInfo[];
}

export interface LocText {
  zh?: string;
  en?: string;
}

export interface ContentItem {
  title?: LocText;
  content?: { zh?: string; en?: string; imageLink?: string };
}

export interface ContentChapter {
  title?: LocText;
  imageLink?: string;
  description?: string;
  descriptionEn?: string;
  content?: ContentItem[];
}

export interface BookContent {
  title?: string;
  titleEn?: string;
  description?: string;
  descriptionEn?: string;
  imageLink?: string;
  chapters?: ContentChapter[];
}

export interface AudioFlag {
  ok?: boolean;
}

export type AudioPartMeta = Record<string, AudioFlag | boolean | undefined>;

/** audio/<stem>.audio.json：entries[index][part] = { ok: true, voice, rate, ... } */
export interface AudioMeta {
  chapter?: string;
  entries?: Record<string, AudioPartMeta> | AudioPartMeta[];
}

export interface ChapterRowIndexes {
  top: number;
  chapters: { top: number; items: number[] }[];
}
