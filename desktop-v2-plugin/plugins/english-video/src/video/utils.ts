// Local helpers for the video page: embed URL conversion, transcript timing
// and the fill-in-the-blank logic used by the quiz modal.

import type { TranscriptLine } from '../types';

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** "00:05" → 5, "01:30" → 90, "1:02:03" → 3723. Unparseable values become 0. */
export function parseStart(value?: string | number): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (!value) return 0;
  const parts = String(value)
    .split(':')
    .map((part) => Number(part.trim()));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/** Seconds → "mm:ss" for transcript timestamps. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** Read the shared-link start time (t=64s, t=1m4s or start=64) from a URL. */
function startQuery(url: URL): string {
  const raw = url.searchParams.get('t') || url.searchParams.get('start') || '';
  if (!raw) return '';
  if (/^\d+$/.test(raw)) return `?start=${raw}`;
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!match) return '';
  const seconds =
    Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
  return seconds > 0 ? `?start=${seconds}` : '';
}

/**
 * Convert a data-provided watch URL into an iframe-friendly player URL.
 * Only real 11-character YouTube IDs and bilibili BV IDs are accepted;
 * search pages and placeholder IDs return null so the caller can fall back
 * to an "open original link" button.
 */
export function toEmbedUrl(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);

    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.split('/')[1] || '';
      return YT_ID.test(id) ? `https://www.youtube.com/embed/${id}${startQuery(parsed)}` : null;
    }

    if (/(^|\.)youtube\.com$/.test(parsed.hostname)) {
      if (parsed.pathname.startsWith('/embed/')) {
        const id = parsed.pathname.split('/')[2] || '';
        return YT_ID.test(id) ? url : null;
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        const id = parsed.pathname.split('/')[2] || '';
        return YT_ID.test(id)
          ? `https://www.youtube.com/embed/${id}${startQuery(parsed)}`
          : null;
      }
      const videoId = parsed.searchParams.get('v');
      return videoId && YT_ID.test(videoId)
        ? `https://www.youtube.com/embed/${videoId}${startQuery(parsed)}`
        : null;
    }

    if (/(^|\.)bilibili\.com$/.test(parsed.hostname)) {
      const match = parsed.pathname.match(/\/video\/(BV[A-Za-z0-9]+)/);
      return match
        ? `https://player.bilibili.com/player.html?bvid=${match[1]}&autoplay=0&danmaku=0&high_quality=1`
        : null;
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Apply a jump position to an embed URL. Existing start/t parameters are
 * replaced so clicking a later line never leaves an older start behind.
 * Changing this value via the iframe `src` (and key) is all the seeking we
 * need — no YouTube IFrame API script injection.
 */
export function withStart(embedUrl: string, seconds: number): string {
  const start = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  try {
    const url = new URL(embedUrl);
    url.searchParams.delete('start');
    url.searchParams.delete('t');
    if (/(^|\.)bilibili\.com$/.test(url.hostname)) {
      url.searchParams.set('t', String(start));
    }
    url.searchParams.set('start', String(start));
    return url.toString();
  } catch {
    return embedUrl;
  }
}

/** Lines that actually have English text are the only usable transcript rows. */
export function usableLines(lines: TranscriptLine[]): TranscriptLine[] {
  return lines.filter((line) => Boolean(line.en));
}

// ── Fill-in-the-blank quiz ──────────────────────────────────────────────

export const BLANK = '____';

/** Function words are poor quiz targets; skip them when auto-picking a blank. */
const STOPWORDS = new Set([
  'a', 'an', 'the',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'or', 'but', 'so', 'as', 'by',
  'from', 'up', 'down', 'out', 'off', 'over', 'into', 'than', 'too', 'very', 'just',
  'also', 'not', 'no', 'yes',
  'i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'its', 'our', 'their',
  'this', 'that', 'these', 'those', 'here', 'there', 'now', 'then',
  'do', 'does', 'did', 'can', 'will', 'would', 'could', 'should', 'shall', 'may',
  'might', 'must', 'have', 'has', 'had',
  'oh', 'hey', 'hi', 'hello', 'yeah', 'ok', 'okay',
]);

function pickBlank(en: string): string {
  const words = en.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
  if (words.length === 0) return '';
  const candidates = words
    .slice(1)
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word.toLowerCase()));
  if (candidates.length > 0) {
    return candidates.reduce((best, word) => (word.length > best.length ? word : best));
  }
  return words[words.length - 1];
}

/** A transcript may name the blank explicitly; otherwise pick a content word. */
export function resolveBlank(en: string, manual?: string): string {
  if (manual && en.toLowerCase().includes(manual.toLowerCase())) return manual;
  return pickBlank(en);
}

export function buildCloze(en: string, blank: string): string {
  if (!blank) return en;
  const index = en.toLowerCase().indexOf(blank.toLowerCase());
  if (index < 0) return en;
  return `${en.slice(0, index)}${BLANK}${en.slice(index + blank.length)}`;
}

/** Ignore case, apostrophes, punctuation and extra spaces when checking. */
function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isAnswerCorrect(typed: string, answer: string): boolean {
  return normalizeAnswer(typed) === normalizeAnswer(answer);
}
