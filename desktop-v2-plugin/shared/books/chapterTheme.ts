export const JUNIOR_COURSE_ID = 'JuniorEncyclopedia';
export const KNOWLEDGE_COURSE_ID = 'KnowledgeBase';

export interface ChapterTheme {
  icon: string;
  color: string;
  soft: string;
}

const THEME_BY_SLUG: Record<string, ChapterTheme> = {
  math: { icon: '🔢', color: '#4c6ef5', soft: '#e7ecff' },
  physics: { icon: '🧲', color: '#3a86ff', soft: '#dceaff' },
  chemistry: { icon: '⚗️', color: '#7048e8', soft: '#ece7ff' },
  astronomy: { icon: '🔭', color: '#7b6cf6', soft: '#e9e6ff' },
  earth: { icon: '🌍', color: '#2a9d8f', soft: '#ddf3ef' },
  life: { icon: '🧬', color: '#0ca678', soft: '#dcf5ec' },
  animals: { icon: '🐾', color: '#f4a261', soft: '#fff0dc' },
  plants: { icon: '🌱', color: '#43aa8b', soft: '#dff5ec' },
  'prehistoric-life': { icon: '🦕', color: '#8d6748', soft: '#f0e4d4' },
  medicine: { icon: '🩺', color: '#e63946', soft: '#ffe0e3' },
  ocean: { icon: '🌊', color: '#1098ad', soft: '#d9f2f7' },
  'brain-and-mind': { icon: '🧠', color: '#ef5da8', soft: '#ffe3f1' },
  'energy-and-environment': { icon: '♻️', color: '#2f9e44', soft: '#dff5e3' },
  'architecture-and-transport': { icon: '🏗️', color: '#f76707', soft: '#ffe8d6' },
  'aviation-and-spaceflight': { icon: '🚀', color: '#5c7cfa', soft: '#dbe4ff' },
  culture: { icon: '🏮', color: '#ff9f1c', soft: '#fff2d9' },
};

const FALLBACK_THEMES: ChapterTheme[] = [
  { icon: '📘', color: '#4c6ef5', soft: '#e7ecff' },
  { icon: '🔭', color: '#7048e8', soft: '#ece7ff' },
  { icon: '🎈', color: '#f06595', soft: '#ffe5ee' },
  { icon: '🧩', color: '#0ca678', soft: '#dcf5ec' },
  { icon: '🎨', color: '#f76707', soft: '#ffe8d6' },
  { icon: '🪁', color: '#1098ad', soft: '#d9f2f7' },
];

export function chapterTheme(contentLink: string, index: number): ChapterTheme {
  const slug = contentLink.replace(/\.json$/i, '');
  return THEME_BY_SLUG[slug] ?? FALLBACK_THEMES[index % FALLBACK_THEMES.length];
}
