import { defineConfig, loadEnv } from 'vite'
import type { Plugin } from 'vite'
import path from 'node:path'
import fs from 'node:fs'
import electron from 'vite-plugin-electron/simple'
import react from '@vitejs/plugin-react'

// VITE_USE_LOCAL_DATA=true 时，把 dev server 的 /data/* 映射到本地课程目录。
// dev 模式固定用项目旁的 img-library 仓库（改动会 push 到 GitHub），
// 其余模式沿用 .env 的 VITE_LOCAL_DATA（打包版 OneDrive 目录）。
const MIME: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.lrc': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
}

/** dev 时的数据根目录：vite.config.ts 在 desktop/，上两级即 C:\Projects */
function devDataRoot(): string {
  return path.resolve(__dirname, '../../img-library/openEDU')
}

function serveLocalData(localRoot: string): Plugin {
  const root = path.resolve(localRoot)
  return {
    name: 'serve-local-data',
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        try {
          const rel = decodeURIComponent((req.url || '').split('?')[0])
          const file = path.join(root, rel)
          // 防目录穿越
          if (!file.startsWith(root + path.sep) && file !== root) return next()
          if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return next()
          res.setHeader(
            'Content-Type',
            MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
          )
          fs.createReadStream(file).pipe(res)
        } catch {
          next()
        }
      })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname)
  const devRoot = devDataRoot()
  const localRoot =
    mode === 'development' && fs.existsSync(path.join(devRoot, 'EnglishWord', 'data.json'))
      ? devRoot
      : env.VITE_LOCAL_DATA
  const useLocalData = env.VITE_USE_LOCAL_DATA === 'true' && !!localRoot

  return {
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: true,
          // rewrite: (path) => path.replace(/^\/api/, ''),
          headers: {
            Host: '127.0.0.1:8787',
            Origin: 'http://127.0.0.1:8787'
          }
        }
      }
    },
    plugins: [
      react(),
      electron({
        main: {
          entry: 'electron/main.ts',
          vite: {
            build: {
              rollupOptions: {
                // msedge-tts（VoiceAdmin 的 TTS 引擎）依赖 ws 等运行时 CJS 包，
                // 被 vite 内联打包后 ws 的帧掩码模块会 broken（"e.mask is not a function"），
                // 因此整体 external，随 node_modules 打进安装包。
                external: ['msedge-tts', 'ws', 'isomorphic-ws', 'axios', 'buffer', 'stream-browserify', 'node-forge'],
              },
            },
          },
        },
        preload: {
          input: path.join(__dirname, 'electron/preload.ts'),
        },
        renderer: mode === 'test'
          ? undefined
          : {},
      }),
      ...(useLocalData ? [serveLocalData(localRoot)] : []),
    ],
  }
})
