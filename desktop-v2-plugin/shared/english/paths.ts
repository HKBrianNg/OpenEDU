import type { ContentApi } from '../pluginTypes';

export const COURSES = {
  word: 'EnglishWord',
  basic: 'BasicEnglish300',
  video: 'EnglishVideo',
  shorts: 'EnglishShorts',
} as const;

export function isExternalUrl(path: string): boolean {
  return /^(https?:|data:|blob:)/i.test(path || '');
}

export function dataUrl(contentApi: ContentApi, courseId: string): string {
  return contentApi.assetUrl(courseId, 'data.json');
}

export function assetUrl(contentApi: ContentApi, courseId: string, file: string): string {
  if (!file) return '';
  return isExternalUrl(file) ? file : contentApi.assetUrl(courseId, file);
}

/** EnglishWord chapter JSON files live at the course root. */
export function wordChapterUrl(contentApi: ContentApi, contentLink: string): string {
  return contentApi.assetUrl(COURSES.word, contentLink);
}

/** BasicEnglish300 chapter JSON files live under content/. */
export function basicChapterUrl(contentApi: ContentApi, contentLink: string): string {
  return contentApi.assetUrl(COURSES.basic, `content/${contentLink}`);
}

/** EnglishShorts group JSON files live under content/. */
export function shortsChapterUrl(contentApi: ContentApi, contentLink: string): string {
  return contentApi.assetUrl(COURSES.shorts, `content/${contentLink}`);
}

export function videoDir(contentLink: string): string {
  return contentLink.replace(/\.json$/i, '');
}

/** EnglishVideo grades are stored as <dir>/<dir>.json, e.g. Kingdergarten/Kingdergarten.json. */
export function videoChapterUrl(contentApi: ContentApi, contentLink: string): string {
  const dir = videoDir(contentLink);
  return contentApi.assetUrl(COURSES.video, `${dir}/${contentLink}`);
}

export function videoAssetUrl(
  contentApi: ContentApi,
  contentLink: string,
  relativePath: string,
): string {
  return contentApi.assetUrl(COURSES.video, `${videoDir(contentLink)}/${relativePath}`);
}

export function wordImageUrl(contentApi: ContentApi, fileName: string): string {
  return contentApi.assetUrl(COURSES.word, `content/thumb/${fileName}`);
}

export function wordImageFallbackUrl(contentApi: ContentApi, fileName: string): string {
  return contentApi.assetUrl(COURSES.word, `content/${fileName}`);
}
