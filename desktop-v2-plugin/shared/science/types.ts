export interface JuniorItem {
  name: string;
  en: string;
  contentLink: string;
}

export interface JuniorSection {
  name: string;
  en: string;
  descriptionCn?: string;
  descriptionEn?: string;
  items: JuniorItem[];
}

export interface JuniorChapter {
  name: string;
  en: string;
  descriptionCn?: string;
  descriptionEn?: string;
  sections: JuniorSection[];
}

export interface JuniorEncyclopediaData {
  title: string;
  titleEn: string;
  chapters: JuniorChapter[];
}

export interface JuniorItemContent {
  contentCn?: string;
  contentEn?: string;
  imageLink?: string;
}

export interface KnowledgeChapter {
  name: string;
  en: string;
  contentLink: string;
}

export interface KnowledgeItem {
  title: { zh: string; en: string };
  content: { zh: string; en: string };
  imageUrl?: string;
}

export interface KnowledgeIndex {
  title: string;
  titleEn: string;
  chapters: KnowledgeChapter[];
}
