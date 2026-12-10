/** Plugin-local data contracts for the six migrated admin pages. */
import type { DataAdminApi } from '../../../shared/pluginTypes';
import type { Translate } from './i18n';

export interface AdminPageProps {
  dataApi: DataAdminApi;
  t: Translate;
}

export type AdminNamespace = 'songs' | 'videos' | 'images' | 'voice' | 'phone' | 'onedrive';

export interface SongRow {
  name: string;
  english: string;
  artist: string;
  category: string;
  audio: boolean;
  lyrics: boolean;
  audioName: string;
  lyricName: string;
}

export interface SongSearchItem {
  id: string;
  name: string;
  artist: string;
}

export interface SongDetail {
  name?: string;
  artist?: string;
  audioUrl: string;
  lyrics: string;
  lrc?: string;
  plainLyrics?: string;
  lyricsSource?: 'gequhai' | 'lrclib' | '';
  audioMsg?: string;
}

export interface GradeOption {
  value: string;
  label: string;
}

export interface VideoRow {
  key: string;
  grade: string;
  gradeName: string;
  id: number;
  series: string;
  episode: string;
  titleEn: string;
  titleZh: string;
  duration: string;
  channel: string;
  url: string;
  transcriptFile: string;
  hasTranscript: boolean;
  lineCount: number;
}

export interface VideoSearchItem {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  url: string;
}

export interface VideoTranscriptResult {
  ok: boolean;
  file?: string;
  lines?: number;
  error?: string;
}

export interface WordImageRow {
  key: string;
  contentLink: string;
  chapter: string;
  chapterEn: string;
  index: number;
  name: string;
  en: string;
  file: string;
  hasImage: boolean;
  imageBytes: number;
  hasThumb: boolean;
  thumbBytes: number;
}

export interface WordImageCounts {
  total: number;
  withImage: number;
  withThumb: number;
  missingThumb: number;
  uniqueImages: number;
  uniqueThumbs: number;
}

export type VoiceLang = 'zh' | 'en' | 'yue';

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

export interface VoiceChapter {
  name: string;
  en: string;
}

export interface VoiceProject {
  name: string;
  label?: string;
}

export interface CloudVoice {
  shortName: string;
  gender: string;
  locale: string;
}

export interface VoiceTask {
  stem: string;
  index: number;
  part: 'title' | 'content';
  slug: string;
  zh: string;
  en: string;
  genZh: boolean;
  genEn: boolean;
  genYue: boolean;
}

export interface PhoneFileEntry {
  file: string;
  name: string;
  size: number;
  mtime: number;
}

export interface PhoneState {
  dir?: string;
  saveDir?: string;
  url?: string;
  connected?: boolean;
  [key: string]: unknown;
}

export interface RelayInfo {
  url: string;
  port: number;
  ip: string;
  ips: string[];
  valid: boolean;
}

export interface LibraryChapter {
  name?: string;
  en?: string;
  contentLink?: string;
}

export interface DriveEntry {
  name: string;
  relPath: string;
  isDirectory: boolean;
  size: number;
  mtime: number;
}

export interface DriveStatus {
  ok?: boolean;
  root?: string;
  exists?: boolean;
  code?: string;
  error?: string;
}
