export interface ChapterInfo {
  name: string;
  en?: string;
  icon?: string;
  contentLink: string;
}

export interface CourseIndex {
  title?: string;
  titleEn?: string;
  titleZh?: string;
  titleZhTW?: string;
  description?: string;
  descriptionEn?: string;
  chapters?: ChapterInfo[];
  groups?: ChapterInfo[];
}

export interface WordItem {
  name: string;
  en?: string;
  en_sentense?: string;
  zh_sentense?: string;
  group?: string;
  url?: string;
  image?: string;
  audioSlug?: string;
  [key: string]: unknown;
}

export interface BasicSentence {
  title?: { zh?: string; en?: string };
  name?: string;
  en?: string;
  lessonImage?: string;
  [key: string]: unknown;
}

export interface TranscriptLine {
  index?: number;
  start: string;
  en: string;
  zh?: string;
}

export interface TranscriptFile {
  lines?: TranscriptLine[];
}

export interface VideoItem {
  id: number;
  series?: string;
  episode?: string;
  englishName?: string;
  chineseName?: string;
  durationPerEpisode?: string;
  ageRange?: string;
  producer?: string;
  channel?: string;
  platform?: string;
  transcriptFile?: string;
  description?: string;
  descriptionEn?: string;
  url?: string;
  [key: string]: unknown;
}

export interface VideoGradeData {
  items?: VideoItem[];
}

export interface VocabularyWord {
  w: string;
  zh?: string;
  freq?: number;
  ex?: string;
  exZh?: string;
  epId?: number;
  epName?: string;
  epZh?: string;
  eps?: number[];
}

export interface VocabularyData {
  meta?: {
    total?: number;
    glossed?: number;
    episodes?: number;
    updatedAt?: string;
  };
  words?: VocabularyWord[];
}

export interface ShortPhrase {
  en: string;
  name?: string;
  zh?: string;
  group?: string;
  [key: string]: unknown;
}
