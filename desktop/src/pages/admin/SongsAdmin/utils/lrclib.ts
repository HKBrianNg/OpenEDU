// 在线导入歌词兜底：gequhai 没有 lrc 时，用 LRCLIB 公开 API 找同步歌词。
// 文档：https://lrclib.net/docs
// 不自动翻译；只返回 syncedLyrics，随后由 lrcZh.ts 整理 :zh 空行。

export interface LrclibTrack {
  id: number
  trackName: string
  artistName: string
  albumName: string
  duration: number
  instrumental: boolean
  plainLyrics: string | null
  syncedLyrics: string | null
}

const BASE = 'https://lrclib.net'
const UA = 'OpenEDU-Desktop/1.0.0 (https://github.com/HKBrianNg/OpenEDU)'

async function fetchJson<T>(url: string): Promise<T | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok) return null
    const type = res.headers.get('content-type') || ''
    if (!type.includes('application/json')) return null
    return (await res.json()) as T
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function normalizeName(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[（(].*?[）)]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 按歌名/歌手找同步歌词；优先精确 /api/get，失败再搜索后取 id。 */
export async function findSyncedLyrics(
  trackName: string,
  artistName: string,
  duration = 0
): Promise<LrclibTrack | null> {
  const title = String(trackName || '').trim()
  if (!title) return null

  const directParams = new URLSearchParams({ track_name: title })
  if (artistName) directParams.set('artist_name', String(artistName).trim())
  if (duration >= 1 && duration <= 3600) {
    directParams.set('duration', String(Math.round(duration)))
  }

  const direct = await fetchJson<LrclibTrack>(`${BASE}/api/get?${directParams}`)
  if (direct?.syncedLyrics) return direct

  const searchParams = new URLSearchParams({ track_name: title })
  if (artistName) searchParams.set('artist_name', String(artistName).trim())
  const results = await fetchJson<LrclibTrack[]>(`${BASE}/api/search?${searchParams}`)
  if (!Array.isArray(results)) return null

  const wantedTitle = normalizeName(title)
  const wantedArtist = normalizeName(artistName)
  const candidates = results
    .filter((item) => !item.instrumental && !!item.syncedLyrics)
    .map((item) => {
      const titleMatch = normalizeName(item.trackName) === wantedTitle ? 0 : 1
      const artistMatch = wantedArtist && normalizeName(item.artistName) === wantedArtist ? 0 : 1
      const durationDiff = duration > 0 ? Math.abs(Number(item.duration || 0) - duration) : 0
      return { item, score: titleMatch * 100 + artistMatch * 10 + durationDiff }
    })
    .sort((a, b) => a.score - b.score)

  const best = candidates[0]?.item
  if (!best) return null

  const full = await fetchJson<LrclibTrack>(`${BASE}/api/get/${best.id}`)
  return full?.syncedLyrics ? full : best
}
