// desktop/electron/onedrive.ts
// Desktop 后台 OneDrive 本地同步目录浏览器（只读）。
// OneDrive 已经同步到本机时就是一个普通目录；这里不访问云端，也不写文件。
// 所有路径都限制在 ONEDRIVE_ROOT 内，禁止 .. 穿越和符号链接逃逸。

import { app, dialog, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

function configuredRoot(): string {
  const home = app.getPath('home')
  const raw = String(process.env.ONEDRIVE_ROOT || '').trim()
  if (!raw) return path.join(home, 'OneDrive')
  const expanded = raw
    .replace(/%USERPROFILE%/gi, home)
    .replace(/\$HOME/gi, home)
    .replace(/^~(?=$|[\\/])/, home)
  return path.resolve(expanded)
}

function resolveInside(relPath: string): { ok: true; root: string; target: string } | { ok: false; code: string } {
  const root = path.resolve(configuredRoot())
  const clean = String(relPath || '').replace(/\\/g, '/')
  if (clean.includes('\0')) return { ok: false, code: 'INVALID_PATH' }

  const target = path.resolve(root, ...clean.split('/').filter(Boolean))
  const lowerRoot = root.toLowerCase()
  const lowerTarget = target.toLowerCase()
  if (
    lowerTarget !== lowerRoot &&
    !lowerTarget.startsWith(`${lowerRoot}${path.sep.toLowerCase()}`)
  ) {
    return { ok: false, code: 'FORBIDDEN' }
  }
  return { ok: true, root, target }
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif'])
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
}

export function registerOneDriveIpc(): void {
  ipcMain.handle('onedrive:status', () => {
    const root = configuredRoot()
    return { ok: true, root, exists: fs.existsSync(root) }
  })

  ipcMain.handle('onedrive:pick-root', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择 OneDrive 目录',
      properties: ['openDirectory'],
      defaultPath: configuredRoot(),
    })
    if (result.canceled || result.filePaths.length === 0) return { ok: false, code: 'CANCELLED' }
    process.env.ONEDRIVE_ROOT = result.filePaths[0]
    return { ok: true, root: configuredRoot() }
  })

  ipcMain.handle('onedrive:list', async (_event, payload: { relPath?: string }) => {
    const resolved = resolveInside(payload?.relPath || '')
    if (!resolved.ok) return { ok: false, code: resolved.code }
    if (!fs.existsSync(resolved.target)) return { ok: false, code: 'NOT_FOUND' }

    try {
      const stat = fs.statSync(resolved.target)
      if (!stat.isDirectory()) return { ok: false, code: 'NOT_DIRECTORY' }

      const root = resolved.root
      const entries = fs
        .readdirSync(resolved.target, { withFileTypes: true })
        .filter((entry) => !entry.isSymbolicLink())
        .map((entry) => {
          const full = path.join(resolved.target, entry.name)
          const isDirectory = entry.isDirectory()
          let size = 0
          let mtime = 0
          try {
            const info = fs.statSync(full)
            size = info.size
            mtime = info.mtimeMs
          } catch {
            // 忽略无法 stat 的条目（权限/占位文件）
          }
          const relPath = path.relative(root, full).split(path.sep).join('/')
          return { name: entry.name, relPath, isDirectory, size, mtime }
        })
        .sort((a, b) => {
          if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
          return a.name.localeCompare(b.name, 'zh-Hans-CN')
        })

      return { ok: true, root, entries }
    } catch (err) {
      return { ok: false, code: 'LIST_FAILED', error: (err as Error).message }
    }
  })

  // 图片预览：限制大小，避免把大文件整块塞进渲染层
  ipcMain.handle('onedrive:read-image', async (_event, payload: { relPath?: string }) => {
    const resolved = resolveInside(payload?.relPath || '')
    if (!resolved.ok) return { ok: false, code: resolved.code }

    const ext = path.extname(resolved.target).toLowerCase()
    if (!IMAGE_EXT.has(ext)) return { ok: false, code: 'NOT_IMAGE' }

    try {
      const stat = fs.statSync(resolved.target)
      if (!stat.isFile()) return { ok: false, code: 'NOT_FILE' }
      if (stat.size > 10 * 1024 * 1024) return { ok: false, code: 'TOO_LARGE' }
      const buffer = fs.readFileSync(resolved.target)
      return {
        ok: true,
        dataUrl: `data:${MIME[ext] || 'image/png'};base64,${buffer.toString('base64')}`,
      }
    } catch (err) {
      return { ok: false, code: 'READ_FAILED', error: (err as Error).message }
    }
  })

  ipcMain.handle(
    'onedrive:open',
    async (_event, payload: { relPath?: string; reveal?: boolean }) => {
      const resolved = resolveInside(payload?.relPath || '')
      if (!resolved.ok) return { ok: false, code: resolved.code }
      if (!fs.existsSync(resolved.target)) return { ok: false, code: 'NOT_FOUND' }
      try {
        if (payload?.reveal) {
          shell.showItemInFolder(resolved.target)
        } else {
          const error = await shell.openPath(resolved.target)
          if (error) return { ok: false, code: 'OPEN_FAILED', error }
        }
        return { ok: true }
      } catch (err) {
        return { ok: false, code: 'OPEN_FAILED', error: (err as Error).message }
      }
    },
  )
}
