// desktop/src/utils/bookPaths.ts
//
// Books/content 下课程文件的定位规则：
//   旧：content/<contentLink>.json
//   新：content/<课程目录>/<contentLink>.json   （课程目录里还有 images/ audio/）
// contentLink 来自 data.json，始终是纯文件名，实际可能在任意一层子目录里。
// 这里只做「按文件名找文件」，不依赖目录名拼写（用户可能拼错）。

import fs from 'node:fs'
import path from 'node:path'

export interface BookContentLocation {
  /** 课程文件绝对路径 */
  file: string
  /** 课程文件所在目录绝对路径（新结构下即 content/<课程目录>） */
  dir: string
  /** 相对 dataRoot 的 course 路径，如 Books/content/KindergartenChineseLesson1 */
  courseDir: string
  /** 相对 dataRoot 的 content 文件路径 */
  contentFile: string
}

/** 文件名标准化：去路径、去 .json，统一大小写比较 */
function nameOf(link: string): string {
  return path.basename(String(link || '')).replace(/\.json$/i, '').toLowerCase()
}

/**
 * 在 Books/content 下找 contentLink 对应的 JSON。
 * 先试旧结构 content/<link>.json，再递归子目录；找不到时回退旧路径（便于新建书）。
 */
export function findBookContent(booksRoot: string, link: string): BookContentLocation {
  const contentRoot = path.join(booksRoot, 'content')
  const target = nameOf(link)
  const fallbackFile = path.join(contentRoot, `${path.basename(String(link || '')).replace(/\.json$/i, '')}.json`)

  const walk = (dir: string): string | null => {
    let entries: fs.Dirent[] = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return null
    }
    // 本层先找文件（旧结构优先）
    for (const e of entries) {
      if (e.isFile() && nameOf(e.name) === target) return path.join(dir, e.name)
    }
    for (const e of entries) {
      if (!e.isDirectory()) continue
      const hit = walk(path.join(dir, e.name))
      if (hit) return hit
    }
    return null
  }

  const file = walk(contentRoot) || fallbackFile
  const dir = path.dirname(file)
  const dataRoot = path.dirname(booksRoot)
  return {
    file,
    dir,
    courseDir: path.relative(dataRoot, dir).split(path.sep).join('/'),
    contentFile: path.relative(dataRoot, file).split(path.sep).join('/'),
  }
}

/** 课程图片目录：新结构下是 <课程目录>/images，旧结构回退 <课程目录> 本身 */
export function bookImagesDir(loc: BookContentLocation): string {
  const images = path.join(loc.dir, 'images')
  return fs.existsSync(images) ? images : loc.dir
}

/** 课程音频目录：新结构下是 <课程目录>/audio，旧结构回退 Books/audio/<stem> */
export function bookAudioDir(booksRoot: string, loc: BookContentLocation): string {
  const audio = path.join(loc.dir, 'audio')
  if (fs.existsSync(audio) || !path.relative(booksRoot, loc.dir)) return audio
  return path.join(booksRoot, 'audio', nameOf(loc.file))
}
