export function slugify(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function knowledgeItemSlug(
  titleZh: string,
  titleEn: string,
  stem: string,
  index: number,
): string {
  const slug = slugify(titleEn) || slugify(titleZh);
  return slug || `${stem}_${String(index + 1).padStart(3, '0')}`;
}

export interface KnowledgeAudioOpts {
  stem: string;
  index: number;
  titleZh: string;
  titleEn: string;
  part: 'title' | 'content';
  lang: 'zh' | 'en' | 'yue';
}

export function knowledgeAudioPath({
  stem,
  index,
  titleZh,
  titleEn,
  part,
  lang,
}: KnowledgeAudioOpts): string {
  const slug = knowledgeItemSlug(titleZh, titleEn, stem, index);
  const suffix = part === 'content' ? '_content' : '';
  return `audio/${stem}/${slug}${suffix}_${lang}.mp3`;
}
