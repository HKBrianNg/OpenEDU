// Electron 主进程本地实现的歌曲海检索。
// 浏览器直连会被 CORS + cookie 挑战挡住，所以放在主进程用 Node fetch 完成，
// 不依赖 Cloudflare Worker，也不依赖 Vite dev server 的中间件。
//
// 站点机制（2026-12 实测）：
//   1. 反爬挑战：首次请求返回 403 + 两个 Set-Cookie，带完整 cookie 再请求才返回 200；
//      只带 PHPSESSID 时页面和 LRC 仍正常，但 /api/music 会返回 403「访问异常」
//   2. 音频直链：POST /api/music，body={id: play_id, type: mp3_type}，
//      X-Requested-With 必须是字面量 "Http" 且不能带 Origin；
//      play_id 是一次性 token，每次调用前要重新抓页面
//   3. LRC 内联在页面 <div id="content-lrc2">，<br /> 分隔

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const BASE = 'https://www.gequhai.com';
const TIMEOUT_MS = 15_000;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** 解析 Set-Cookie 为 name → value，兼容 getSetCookie() 与被折叠成单个字符串两种情况 */
function cookiePairs(response: Response): Map<string, string> {
  const items =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : String(response.headers.get('set-cookie') || '').split(/,\s*(?=[A-Za-z0-9_-]+=)/);

  const pairs = new Map<string, string>();
  for (const item of items) {
    const [name, ...value] = String(item).split(';')[0].split('=');
    const key = (name || '').trim();
    if (!/^[A-Za-z0-9_-]+$/.test(key)) continue;
    pairs.set(key, value.join('=').trim());
  }
  return pairs;
}

function cookieHeader(...jars: Map<string, string>[]): string {
  const merged = new Map<string, string>();
  for (const jar of jars) {
    for (const [name, value] of jar) merged.set(name, value);
  }
  return [...merged].map(([name, value]) => `${name}=${value}`).join('; ');
}

/** 两步 cookie 挑战，并把两次响应的 cookie 合并（/api/music 需要完整会话） */
async function fetchPage(url: string): Promise<{ html: string; cookie: string }> {
  const headers = {
    'User-Agent': UA,
    Accept: 'text/html,application/xhtml+xml',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
  };
  const first = await fetchWithTimeout(url, { headers });
  const firstJar = cookiePairs(first);
  const cookie = cookieHeader(firstJar);
  await first.text().catch(() => '');

  const second = await fetchWithTimeout(url, {
    headers: {
      ...headers,
      ...(cookie ? { Cookie: cookie } : {}),
      Referer: BASE + '/',
    },
  });
  if (!second.ok) throw new Error(`gequhai HTTP ${second.status}`);
  return { html: await second.text(), cookie: cookieHeader(firstJar, cookiePairs(second)) };
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

const stripTags = (s: string) => decodeEntities(s.replace(/<[^>]+>/g, '')).trim();

function pickVar(html: string, name: string): string {
  const m = html.match(new RegExp(`window\\.${name}\\s*=\\s*(?:'([^']*)'|"([^"]*)"|(\\d+))`));
  return m ? m[1] ?? m[2] ?? m[3] ?? '' : '';
}

function extractLrc(html: string): string {
  const m = html.match(/<div[^>]*id="content-lrc2"[^>]*>([\s\S]*?)<\/div>/i);
  if (!m) return '';
  return decodeEntities(m[1].replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter(Boolean)
    .join('\n');
}

function parseSearchTable(html: string): { id: string; name: string; title: string; artist: string }[] {
  const results: { id: string; name: string; title: string; artist: string }[] = [];
  const seen = new Set<string>();
  for (const block of html.split(/<tr[^>]*>/i)) {
    const link = block.match(/<a\s+href="\/play\/(\d+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!link) continue;
    const id = link[1];
    if (seen.has(id)) continue;
    const title = stripTags(link[2]);
    if (!title) continue;
    const after = block.slice(block.indexOf(link[0]) + link[0].length);
    const td = after.match(/<td[^>]*>([\s\S]*?)<\/td>/i);
    seen.add(id);
    results.push({ id, name: title, title, artist: td ? stripTags(td[1]) : '' });
  }
  return results;
}

interface AudioResult {
  url: string;
  code: number | null;
  msg: string;
}

async function fetchAudioUrl(
  playId: string,
  type: string,
  cookie: string,
  referer: string,
): Promise<AudioResult> {
  if (!playId) return { url: '', code: null, msg: 'no play_id' };
  const res = await fetchWithTimeout(`${BASE}/api/music`, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'Http',
      'X-Custom-Header': 'Key',
      Referer: referer,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: new URLSearchParams({ id: playId, type: type || '0' }).toString(),
  });

  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    return { url: '', code: res.status, msg: 'bad json' };
  }
  const data = (payload.data ?? {}) as Record<string, unknown>;
  const url = String(data.url ?? payload.url ?? data.src ?? payload.src ?? '');
  const code = typeof payload.code === 'number' ? payload.code : res.status;
  if (url && payload.code === 200) return { url, code: 200, msg: '' };
  return {
    url: '',
    code,
    msg: String(payload.msg ?? payload.message ?? 'no url'),
  };
}

export interface GequhaiSearchItem {
  id: string;
  name: string;
  title: string;
  artist: string;
}

export interface GequhaiDetail {
  id: string;
  name: string;
  title: string;
  artist: string;
  cover: string;
  audioUrl: string;
  lyrics: string;
  lrc: string;
  plainLyrics: string;
  lyricsSource: 'gequhai' | '';
  duration: number;
  audioMsg: string;
}

export async function searchGequhai(query: string): Promise<GequhaiSearchItem[]> {
  const q = String(query ?? '').trim();
  if (!q) return [];
  const { html } = await fetchPage(`${BASE}/search?s=${encodeURIComponent(q)}`);
  return parseSearchTable(html);
}

export async function getGequhaiDetail(id: string): Promise<GequhaiDetail> {
  const safeId = String(id ?? '').trim();
  if (!/^\d+$/.test(safeId)) throw new Error('invalidSongId');

  const url = `${BASE}/play/${safeId}`;
  const page = await fetchPage(url);
  const lrc = extractLrc(page.html);

  // play_id 一次性：失败时重新抓页面换 token，最多三次
  let audio = await fetchAudioUrl(
    pickVar(page.html, 'play_id'),
    pickVar(page.html, 'mp3_type'),
    page.cookie,
    url,
  );
  for (let attempt = 1; attempt < 3 && audio.code !== 200; attempt++) {
    await sleep(1500);
    try {
      const again = await fetchPage(url);
      audio = await fetchAudioUrl(
        pickVar(again.html, 'play_id'),
        pickVar(again.html, 'mp3_type'),
        again.cookie,
        url,
      );
    } catch {
      /* 重试失败保留上一次的结果 */
    }
  }

  return {
    id: safeId,
    name: pickVar(page.html, 'mp3_title'),
    title: pickVar(page.html, 'mp3_title'),
    artist: pickVar(page.html, 'mp3_author'),
    cover: pickVar(page.html, 'mp3_cover'),
    audioUrl: audio.url,
    lyrics: lrc,
    lrc,
    plainLyrics: lrc
      .split('\n')
      .map((line) => line.replace(/^\[\d{2}:\d{2}(?:\.\d{1,3})?\]\s*/, ''))
      .filter(Boolean)
      .join('\n'),
    lyricsSource: lrc ? 'gequhai' : '',
    duration: Number(pickVar(page.html, 'mp3_duration') || 0) || 0,
    audioMsg: audio.url ? '' : audio.msg || `音频直链获取失败 (code=${audio.code})`,
  };
}
