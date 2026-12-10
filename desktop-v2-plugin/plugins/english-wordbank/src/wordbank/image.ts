// 单词配图：优先 content/thumb/<name>.jpg，缩略图不存在时回退 content/<name>.jpg。

import type { SyntheticEvent } from 'react';
import type { ContentApi } from '../../../../shared/pluginTypes';
import { wordImageFallbackUrl, wordImageUrl } from '../paths';
import type { WordItem } from '../types';

export function getImageFileName(item: WordItem): string | undefined {
  const url = item.url?.trim();
  if (url) return url;
  const en = item.en?.trim();
  if (!en) return undefined;
  return `${en.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')}.jpg`;
}

export interface WordImageSources {
  thumb?: string;
  full?: string;
}

export function getWordImageSources(contentApi: ContentApi, item: WordItem): WordImageSources {
  const file = getImageFileName(item);
  if (!file) return {};
  return {
    thumb: wordImageUrl(contentApi, file),
    full: wordImageFallbackUrl(contentApi, file),
  };
}

/** img.onError：只回退一次原图，再失败就隐藏图片区域。 */
export function handleWordImageError(
  event: SyntheticEvent<HTMLImageElement>,
  fullSrc: string | undefined,
): void {
  const element = event.currentTarget;
  if (fullSrc && !element.dataset.fellBack) {
    element.dataset.fellBack = '1';
    element.src = fullSrc;
    return;
  }
  element.style.display = 'none';
}
