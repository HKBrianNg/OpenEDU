// desktop/src/pages/admin/VoiceAdmin/components/voiceIpc.ts
//
// VoiceAdmin 主进程 IPC：课程项目解析 + edge-tts（微软语音）批量合成中英文朗读 mp3。
// 移植自 img-library/openEDU/tts_admin/main.py（tkinter + edge-tts + pygame），
// TTS 引擎改用 npm 的 msedge-tts（同一微软 Edge Read Aloud 接口，纯 JS 实现），
// 试听不再用 pygame，而是合成后以 base64 交给渲染层 <audio> 播放。
// 音频与 audio.json 元数据的目录结构、文件名、字段与 Python 版完全兼容。

import fs from 'node:fs'
import { registerAdminHandler } from '../../../../../electron/userProfiles'
import os from 'node:os'
import path from 'node:path'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import OpenCC from 'opencc-js'
import { slugify } from '../../../../utils/voiceAssets'
import { findBookContent, bookAudioDir } from '../../../../utils/bookPaths'

import type {
  CloudVoice,
  GenProgress,
  GenTask,
  IpcResult,
  VoiceChapter,
  VoiceEntry,
  VoiceProject,
} from '../voiceTypes'

let LOCAL_DATA_ROOT = ''

export function configureVoiceIpc(opts: { localDataRoot: string }) {
  LOCAL_DATA_ROOT = opts.localDataRoot
}

// ─── 与 Python tts_admin 保持一致（EnglishWord/Books 为后加入的项目）───
const ALLOWED_PROJECTS = ['EnglishShorts', 'BasicEnglish300', 'KnowledgeBase', 'EnglishWord', 'Books']
/** Books 下每本书作为一个独立项目：Books/<contentLink>，音频仍统一写 Books/audio */
const BOOKS_PREFIX = 'Books/'
const RATE = '-8%'
const AUDIO_FORMAT = OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3

export const DEFAULT_ZH_VOICE = 'zh-CN-XiaoxiaoNeural'
export const DEFAULT_EN_VOICE = 'en-US-JennyNeural'
export const DEFAULT_YUE_VOICE = 'zh-HK-HiuMaanNeural'

// 兜底音色（云端 getVoices 不可用时用）
const FALLBACK_VOICES: CloudVoice[] = [
  { shortName: 'zh-CN-XiaoxiaoNeural', gender: 'Female', locale: 'zh-CN' },
  { shortName: 'zh-CN-XiaoyiNeural', gender: 'Female', locale: 'zh-CN' },
  { shortName: 'zh-CN-YunyangNeural', gender: 'Male', locale: 'zh-CN' },
  { shortName: 'zh-CN-YunxiNeural', gender: 'Male', locale: 'zh-CN' },
  { shortName: 'zh-HK-HiuMaanNeural', gender: 'Female', locale: 'zh-HK' },
  { shortName: 'zh-HK-HiuGaaiNeural', gender: 'Female', locale: 'zh-HK' },
  { shortName: 'zh-HK-WanLungNeural', gender: 'Male', locale: 'zh-HK' },
  { shortName: 'en-US-JennyNeural', gender: 'Female', locale: 'en-US' },
  { shortName: 'en-US-AriaNeural', gender: 'Female', locale: 'en-US' },
  { shortName: 'en-US-AnaNeural', gender: 'Female', locale: 'en-US' },
  { shortName: 'en-US-GuyNeural', gender: 'Male', locale: 'en-US' },
  { shortName: 'en-US-ChristopherNeural', gender: 'Male', locale: 'en-US' },
]

// ─── 工具 ───

// slugify 已抽到 src/utils/voiceAssets.ts（页面侧拼音频 URL 也要用同一规则），
// 这里直接导入共享实现，避免两边规则漂移。

interface EntryMeta {
  ok: boolean
  voice?: string
  rate?: string
  generated_at?: string
  error?: string
}

// audio.json 结构宽松，与 Python 写入格式保持兼容
type AudioMeta = { chapter?: string; entries?: Record<string, Record<string, EntryMeta>> }

/** 音频根目录：常规项目 <project>/audio；EnglishWord 用隐藏目录；Books 在课程目录/audio */
function audioRootOf(projectDir: string, project: string): string {
  if (project === 'EnglishWord') return path.join(projectDir, '.audio')
  if (project.startsWith(BOOKS_PREFIX)) {
    const link = project.slice(BOOKS_PREFIX.length)
    return bookAudioDir(projectDir, findBookContent(projectDir, link))
  }
  return path.join(projectDir, 'audio')
}

/** 虚拟项目名（Books/xxx.json）仍指向真实 Books 目录 */
function isBooksProject(name: string): boolean {
  return name === 'Books' || name.startsWith(BOOKS_PREFIX)
}

function isValidProject(name: string): boolean {
  if (ALLOWED_PROJECTS.includes(name)) return true
  return (
    name.startsWith(BOOKS_PREFIX) &&
    /^[^/\\]+\.json$/i.test(name.slice(BOOKS_PREFIX.length))
  )
}

function projectDirOf(name: string): string {
  return path.join(LOCAL_DATA_ROOT, isBooksProject(name) ? 'Books' : name)
}

/**
 * meta 路径：Books 的 audioRoot 已经是课程目录/audio，直接放里面，不再建书名子目录；
 * 其他项目仍是 <project>/audio/<stem>/<stem>.audio.json。
 */
function audioMetaPath(audioRoot: string, stem: string, flat = false): string {
  return flat
    ? path.join(audioRoot, `${stem}.audio.json`)
    : path.join(audioRoot, stem, `${stem}.audio.json`)
}

function readAudioMeta(audioRoot: string, stem: string, flat = false): AudioMeta {
  try {
    return JSON.parse(fs.readFileSync(audioMetaPath(audioRoot, stem, flat), 'utf-8')) as AudioMeta
  } catch {
    return {}
  }
}

function entryStatus(
  audioRoot: string,
  stem: string,
  index: number,
  part: 'title' | 'content',
  flat = false,
): { zhOk: boolean; enOk: boolean; yueOk: boolean } {
  const es = readAudioMeta(audioRoot, stem, flat).entries?.[String(index)] || {}
  if (part === 'content') {
    return {
      zhOk: !!es.zh_content_normal?.ok,
      enOk: !!es.en_content_normal?.ok,
      yueOk: !!es.yue_content_normal?.ok,
    }
  }
  return { zhOk: !!es.zh_normal?.ok, enOk: !!es.en_normal?.ok, yueOk: !!es.yue_normal?.ok }
}

// ─── 简体 → 香港繁体 ───
// zh-HK 音色按香港繁体词典读音，直接喂简体文本会大量读错字；
// 粤语合成（批量生成 + 试听）前统一用 OpenCC 转成香港繁体再送 TTS。
let hkConverter: ((s: string) => string) | null = null
function toHkText(text: string): string {
  if (!hkConverter) hkConverter = OpenCC.Converter({ from: 'cn', to: 'hk' })
  return hkConverter(text)
}

// ─── TTS 引擎：共享实例 + 串行队列 ───

let ttsInstance: MsEdgeTTS | null = null
let ttsVoice = ''
let ttsQueue: Promise<unknown> = Promise.resolve()

async function getTts(voice: string): Promise<MsEdgeTTS> {
  if (!ttsInstance) {
    ttsInstance = new MsEdgeTTS({ enableLogger: false })
    ttsVoice = ''
  }
  if (ttsVoice !== voice) {
    await ttsInstance.setMetadata(voice, AUDIO_FORMAT)
    ttsVoice = voice
  }
  return ttsInstance
}

/** 所有合成操作串行执行：同一 WebSocket 实例不能并发切音色 */
function withTts<T>(fn: () => Promise<T>): Promise<T> {
  const run = ttsQueue.then(fn, fn)
  ttsQueue = run.catch(() => {})
  return run
}

/** 合成一段文本 → 写出 mp3 文件，返回字节数 */
async function synthToFile(text: string, voice: string, outFile: string): Promise<number> {
  const tts = await getTts(voice)
  const { audioStream } = tts.toStream(text, { rate: RATE })
  const chunks: Buffer[] = []
  for await (const chunk of audioStream) chunks.push(chunk as Buffer)
  const buf = Buffer.concat(chunks)
  if (buf.length === 0) throw new Error('empty audio')
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, buf)
  return buf.length
}

// ─── 生成状态 ───

let generating = false
let cancelRequested = false

function sendProgress(sender: Electron.WebContents, p: GenProgress) {
  if (!sender.isDestroyed()) sender.send('voice:progress', p)
}

export function registerVoiceIpc() {
  // ─── 项目发现 ───
  registerAdminHandler('voice:projects', async (): Promise<IpcResult<VoiceProject[]>> => {
    const projects: VoiceProject[] = []
    for (const name of ALLOWED_PROJECTS) {
      const dataFile = path.join(projectDirOf(name), 'data.json')
      if (!fs.existsSync(dataFile)) continue
      if (name !== 'Books') {
        projects.push({ name })
        continue
      }
      // Books 以书为单位：data.json 的 books[].contentLink 决定每本书的 content JSON
      try {
        const data = JSON.parse(fs.readFileSync(dataFile, 'utf-8')) as {
          books?: { name?: string; en?: string; contentLink?: string }[]
        }
        for (const b of Array.isArray(data.books) ? data.books : []) {
          const link = String(b?.contentLink || '')
          if (!link) continue
          projects.push({
            name: `${BOOKS_PREFIX}${link}`,
            label: `${b.name || path.basename(link, path.extname(link))}${b.en ? ` / ${b.en}` : ''}`,
          })
        }
      } catch {
        // data.json 暂时不可读时不暴露 Books 项目，不影响其他课程
      }
    }
    return { ok: true, data: projects }
  })

  // ─── 云端音色列表 ───
  registerAdminHandler('voice:voices', async (): Promise<IpcResult<CloudVoice[]>> => {
    try {
      const t = new MsEdgeTTS({ enableLogger: false })
      try {
        const voices = await t.getVoices()
        return {
          ok: true,
          data: voices
            .filter((v) => v.ShortName.startsWith('zh-CN') || v.ShortName.startsWith('zh-HK') || v.ShortName.startsWith('en-'))
            .map((v) => ({ shortName: v.ShortName, gender: v.Gender, locale: v.Locale })),
        }
      } finally {
        t.close()
      }
    } catch {
      return { ok: true, data: FALLBACK_VOICES }
    }
  })

  // ─── 加载项目条目（data.json → content/*.json，chapters / groups 两种结构）───
  registerAdminHandler(
    'voice:load',
    async (
      _e,
      projectName: string,
    ): Promise<IpcResult<{ chapters: VoiceChapter[]; entries: VoiceEntry[] }>> => {
      if (!isValidProject(projectName)) return { ok: false, error: 'invalidProject' }
      const projectDir = projectDirOf(projectName)
      const audioRoot = audioRootOf(projectDir, projectName)
      const flatAudio = isBooksProject(projectName)
      const dataFile = path.join(projectDir, 'data.json')
      if (!fs.existsSync(dataFile)) return { ok: false, error: 'noDataJson' }
      try {
        const data = JSON.parse(fs.readFileSync(dataFile, 'utf-8'))
        const chapters: VoiceChapter[] = []
        const entries: VoiceEntry[] = []

        // 同章节内 slug 必须唯一（EnglishWord 有重复单词，如「橙子/橙黄色」都是 orange），
        // 重复时追加 -2、-3 序号；按 stem 分别跟踪。
        const usedSlugs = new Map<string, Set<string>>()
        const uniqueSlug = (stem: string, base: string): string => {
          let set = usedSlugs.get(stem)
          if (!set) {
            set = new Set()
            usedSlugs.set(stem, set)
          }
          if (!set.has(base)) {
            set.add(base)
            return base
          }
          for (let n = 2; ; n += 1) {
            const candidate = `${base}-${n}`
            if (!set.has(candidate)) {
              set.add(candidate)
              return candidate
            }
          }
        }

        // 一个条目最多拆成两行音频单元：标题读音 + 正文读音。
        // KnowledgeBase 用 content.zh/en；EnglishWord 词条用 name/en + zh_sentense/en_sentense（例句）。
        // 正文文件名 <slug>_content_{zh,en}.mp3，meta 键 {zh,en}_content_normal，与标题行共存于同一 index。
        const pushEntry = (
          stem: string,
          index: number,
          chapter: string,
          it: Record<string, unknown>,
          slugOverride?: string,
        ) => {
          const title = it.title as Record<string, string> | undefined
          const content = it.content as Record<string, string> | undefined
          const titleZh = String((title?.zh ?? it.zh ?? it.name) || '').trim()
          const titleEn = String((title?.en ?? it.en) || '').trim()
          const contentZh = String(content?.zh ?? it.zh_sentense ?? '').trim()
          const contentEn = String(content?.en ?? it.en_sentense ?? '').trim()
          if (!titleZh && !titleEn && !contentZh && !contentEn) return
          let slug = slugOverride?.trim() || slugify(titleEn) || slugify(titleZh)
          if (!slug) slug = `${stem}_${String(index + 1).padStart(3, '0')}`
          slug = uniqueSlug(stem, slug)

          if (titleZh || titleEn) {
            const st = entryStatus(audioRoot, stem, index, 'title', flatAudio)
            entries.push({
              id: `${stem}_${index}`,
              stem,
              index,
              chapter,
              part: 'title',
              slug,
              zh: titleZh,
              en: titleEn,
              zhOk: st.zhOk,
              enOk: st.enOk,
              yueOk: st.yueOk,
            })
          }
          if (contentZh || contentEn) {
            const st = entryStatus(audioRoot, stem, index, 'content', flatAudio)
            entries.push({
              id: `${stem}_${index}_content`,
              stem,
              index,
              chapter,
              part: 'content',
              slug: `${slug}_content`,
              zh: contentZh,
              en: contentEn,
              zhOk: st.zhOk,
              enOk: st.enOk,
              yueOk: st.yueOk,
            })
          }
        }

        const readItems = (link: string, _chapter: string): Record<string, unknown>[] => {
          if (!link) return []
          // Books 的内容文件可能在 content/<课程目录>/ 下，其他项目仍在 content/ 或项目根目录
          const file = isBooksProject(projectName)
            ? findBookContent(projectDir, link).file
            : [path.join(projectDir, 'content', link), path.join(projectDir, link)].find((f) =>
                fs.existsSync(f),
              )
          if (!file || !fs.existsSync(file)) return []
          try {
            const items = JSON.parse(fs.readFileSync(file, 'utf-8'))
            return Array.isArray(items) ? items : [items]
          } catch {
            return []
          }
        }

        if (projectName.startsWith(BOOKS_PREFIX)) {
          // Books 的一本书：顶层目录 + chapters[].标题/说明 + chapters[].content[] 条目
          // 新结构：{title,titleEn,description,descriptionEn,chapters:[{title,description,content:[...]}]}
          const link = projectName.slice(BOOKS_PREFIX.length)
          const book = (Array.isArray(data?.books) ? data.books : []).find(
            (b: { contentLink?: string }) => String(b?.contentLink || '') === link,
          ) as { name?: string; en?: string; contentLink?: string } | undefined
          const stem = path.basename(link, path.extname(link))
          const bookName = String(book?.name || stem)
          const bookEn = String(book?.en || '')
          chapters.push({ name: bookName, en: bookEn })

          const doc = (readItems(link, bookName)[0] || {}) as Record<string, unknown>
          let idx = 0
          const pushDocEntry = (
            chapter: string,
            titleZh: string,
            titleEn: string,
            descZh: string,
            descEn: string,
          ) => {
            pushEntry(
              stem,
              idx++,
              chapter,
              {
                title: { zh: titleZh, en: titleEn },
                content: { zh: descZh, en: descEn },
              },
              slugify(titleEn) || slugify(titleZh) || undefined,
            )
          }

          // 书名 + 目录页文字
          pushDocEntry(
            bookName,
            String(doc.title || ''),
            String(doc.titleEn || ''),
            String(doc.description || ''),
            String(doc.descriptionEn || ''),
          )

          const docChapters = Array.isArray(doc.chapters)
            ? (doc.chapters as Record<string, unknown>[])
            : []
          docChapters.forEach((ch, ci) => {
            const chTitle = ch.title as Record<string, string> | undefined
            const chZh = String(chTitle?.zh || '')
            const chEn = String(chTitle?.en || '')
            const chName = chZh || chEn || `Chapter ${ci + 1}`
            chapters.push({ name: chName, en: chEn })
            pushDocEntry(
              chName,
              chZh,
              chEn,
              String(ch.description || ''),
              String(ch.descriptionEn || ''),
            )
            const items = Array.isArray(ch.content) ? (ch.content as Record<string, unknown>[]) : []
            for (const it of items) pushEntry(stem, idx++, chName, it)
          })
        } else if (Array.isArray(data?.chapters) && data.chapters.length > 0) {
          for (const ch of data.chapters) {
            const name = String(ch.name || '')
            const en = String(ch.en || '')
            const link = String(ch.contentLink || '')
            if (!link) continue
            chapters.push({ name, en })
            const stem = path.basename(link, path.extname(link))
            readItems(link, name).forEach((it, i) => pushEntry(stem, i, name, it))
          }
        } else if (Array.isArray(data?.groups) && data.groups.length > 0) {
          for (const g of data.groups) {
            const name = String(g.name || g.title?.zh || '')
            const en = String(g.en || g.title?.en || '')
            const gStem = slugify(en) || slugify(name)
            chapters.push({ name, en })
            const items = Array.isArray(g.items) ? g.items : []
            items.forEach((it: Record<string, unknown>, i: number) => pushEntry(gStem, i, name, it))
          }
        }

        return { ok: true, data: { chapters, entries } }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    },
  )

  // ─── 试听：合成 → base64（渲染层用 <audio src="data:audio/mpeg;base64,...">）───
  registerAdminHandler('voice:preview', async (_e, text: string, voice: string): Promise<IpcResult<string>> => {
    if (!text?.trim()) return { ok: false, error: 'emptyText' }
    try {
      // 粤语试听（zh-HK 音色）同样先简转繁，否则读出来的音不准
      const finalText = voice.startsWith('zh-HK') ? toHkText(text) : text
      const tmp = path.join(os.tmpdir(), `voice_preview_${Date.now()}_${Math.floor(Math.random() * 1e6)}.mp3`)
      await withTts(() => synthToFile(finalText, voice, tmp))
      const buf = fs.readFileSync(tmp)
      try {
        fs.unlinkSync(tmp)
      } catch {
        /* 临时文件删除失败无碍 */
      }
      return { ok: true, data: buf.toString('base64') }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  })

  // ─── 批量生成（写 mp3 + 回写 audio.json，进度经 voice:progress 推送）───
  registerAdminHandler(
    'voice:generate',
    async (
      e,
      args: {
        project: string
        tasks: GenTask[]
        zhVoice: string
        enVoice: string
        yueVoice: string
        force: boolean
      },
    ): Promise<IpcResult<{ generated: number; skipped: number }>> => {
      if (!isValidProject(args?.project || '')) return { ok: false, error: 'invalidProject' }
      if (generating) return { ok: false, error: 'alreadyGenerating' }
      const tasks = (args.tasks || []).filter((t) => t && (t.genZh || t.genEn || t.genYue))
      if (tasks.length === 0) return { ok: false, error: 'noTasks' }

      generating = true
      cancelRequested = false
      const sender = e.sender
      const projectDir = projectDirOf(args.project)
      const audioRoot = audioRootOf(projectDir, args.project)
      const flatAudio = isBooksProject(args.project)
      let generated = 0
      let skipped = 0
      let done = 0
      const total = tasks.length

      sendProgress(sender, { stage: 'start', done: 0, total, slug: '', lang: '', ok: true })

      try {
        for (const task of tasks) {
          if (cancelRequested) break
          const meta = readAudioMeta(audioRoot, task.stem, flatAudio)
          meta.chapter = meta.chapter ?? task.stem
          meta.entries = meta.entries ?? {}
          const es = (meta.entries[String(task.index)] = meta.entries[String(task.index)] || {})

          const genOne = async (lang: 'zh' | 'en' | 'yue') => {
            // 粤语用 zh-HK 声音读中文文本，先转香港繁体（zh-HK 音色按繁体词典读音，
            // 喂简体会大量读错字）
            const text = lang === 'en' ? task.en : lang === 'yue' ? toHkText(task.zh) : task.zh
            const voice = lang === 'zh' ? args.zhVoice : lang === 'en' ? args.enVoice : args.yueVoice
            const key =
              task.part === 'content'
                ? lang === 'zh'
                  ? 'zh_content_normal'
                  : lang === 'en'
                    ? 'en_content_normal'
                    : 'yue_content_normal'
                : lang === 'zh'
                  ? 'zh_normal'
                  : lang === 'en'
                    ? 'en_normal'
                    : 'yue_normal'
            const file = flatAudio
              ? path.join(audioRoot, `${task.slug}_${lang}.mp3`)
              : path.join(audioRoot, task.stem, `${task.slug}_${lang}.mp3`)
            const prev = es[key] as EntryMeta | undefined
            const need = args.force || !fs.existsSync(file) || !prev?.ok
            if (!need) {
              skipped += 1
              return
            }
            try {
              await synthToFile(text, voice, file)
              es[key] = { ok: true, voice, rate: RATE, generated_at: new Date().toISOString() }
              generated += 1
              sendProgress(sender, {
                stage: 'item',
                done: done + 1,
                total,
                slug: task.slug,
                lang,
                ok: true,
              })
            } catch (err) {
              es[key] = { ok: false, error: String((err as Error).message).slice(0, 200) }
              sendProgress(sender, {
                stage: 'item',
                done: done + 1,
                total,
                slug: task.slug,
                lang,
                ok: false,
                error: (err as Error).message,
              })
            }
          }

          if (task.genZh && task.zh) await genOne('zh')
          if (!cancelRequested && task.genEn && task.en) await genOne('en')
          if (!cancelRequested && task.genYue && task.zh) await genOne('yue')

          // 每条处理完立即回写 audio.json，中断也不丢已完成部分
          fs.mkdirSync(path.dirname(audioMetaPath(audioRoot, task.stem, flatAudio)), { recursive: true })
          fs.writeFileSync(
            audioMetaPath(audioRoot, task.stem, flatAudio),
            JSON.stringify(meta, null, 2),
            'utf-8',
          )

          done += 1
        }

        return { ok: true, data: { generated, skipped } }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      } finally {
        generating = false
        sendProgress(sender, {
          stage: 'done',
          done,
          total,
          slug: cancelRequested ? 'cancelled' : '',
          lang: '',
          ok: !cancelRequested,
        })
      }
    },
  )

  // ─── 取消生成 ───
  registerAdminHandler('voice:cancel', async (): Promise<IpcResult<null>> => {
    if (generating) cancelRequested = true
    return { ok: true, data: null }
  })
}
