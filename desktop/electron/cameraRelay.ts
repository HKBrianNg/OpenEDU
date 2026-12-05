// desktop/electron/cameraRelay.ts
//
// 手机相机中继（第一期：实时影像）。
//
// 原理：手机浏览器 getUserMedia 拿相机 → WebRTC 推流到桌面端（同一局域网直连）。
// 本模块负责两件事：
//   1) HTTPS 静态服务：给手机提供一个极简连接页（getUserMedia 必须在安全上下文，
//      局域网 http 不行，所以用自签证书的 https；手机浏览器提示不安全时点
//      「高级 → 继续访问」「显示详细信息 → 访问此网站」即可）。
//   2) WebSocket 信令：把手机发来的 WebRTC offer/ICE 原样转给渲染层相机页面，
//      把渲染层的 answer/ICE 转回手机。媒体流本身不走这里（P2P 直连，延迟低）。
//
// 注意：电脑的局域网 IP 可能在 app 启动之后才拿到（刚开机 Wi-Fi 未连、换网络）。
// 每次页面取 relay-info 都会重新检测；首选 IP 变了会按新 IP 重签证书、重绑端口，
// 并通知页面刷新二维码，避免把 https://127.0.0.1:9443 这种手机永远连不上的
// 地址生成到二维码里。页面还会列出全部候选 IP，多网卡时可手动切换。

import { app, dialog, ipcMain, nativeImage, shell, type WebContents } from 'electron'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import https from 'node:https'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import forge from 'node-forge'
import { findBookContent, bookAudioDir, bookImagesDir } from '../src/utils/bookPaths'
import { WebSocketServer, type WebSocket } from 'ws'
import { resolveDataRoot } from './dataRoot'

interface RelayInfo {
  url: string
  port: number
  ip: string
  /** 电脑上全部可用的局域网 IPv4（页面可切换） */
  ips: string[]
  /** 有真实局域网地址；false 表示只有 127.0.0.1，二维码不可用 */
  valid: boolean
}

let server: https.Server | null = null
let wss: WebSocketServer | null = null
/** 当前推流的手机连接（一期只支持一台，后来者顶掉前者） */
let phoneSocket: WebSocket | null = null
/** 已挂载的相机页面渲染进程 */
let attached: WebContents | null = null
let relayInfo: RelayInfo | null = null
let boundPort = 0
let cachedIp = ''
let phoneHtml = ''
let refreshing: Promise<void> | null = null

/** 电脑上全部非回环 IPv4；排除 169.254.*（APIPA，没拿到 DHCP 的无效地址） */
function lanIps(): string[] {
  const nets = os.networkInterfaces()
  const found: string[] = []
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family !== 'IPv4' || net.internal) continue
      const ip = net.address
      if (ip.startsWith('127.') || ip.startsWith('169.254.')) continue
      if (!found.includes(ip)) found.push(ip)
    }
  }
  // 常见家用/校园网段优先，其他（虚拟网卡、公网直通）排后面
  const rank = (ip: string) =>
    /^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 1 : 2
  return found.sort((a, b) => rank(a) - rank(b))
}

/**
 * 自签证书，按「当前局域网 IP」缓存到 userData：IP 变了（换 Wi-Fi）就重新生成，
 * 保证 SAN 里始终有当前地址，手机浏览器「继续访问」后 getUserMedia 可用。
 */
function ensureCert(ip: string): { key: string; cert: string } {
  const dir = path.join(app.getPath('userData'), 'camera-relay')
  const keyFile = path.join(dir, 'relay.key.pem')
  const certFile = path.join(dir, 'relay.cert.pem')
  const ipFile = path.join(dir, 'relay.ip')
  try {
    if (fs.existsSync(certFile) && fs.existsSync(keyFile) && fs.existsSync(ipFile) && fs.readFileSync(ipFile, 'utf-8').trim() === ip) {
      return { key: fs.readFileSync(keyFile, 'utf-8'), cert: fs.readFileSync(certFile, 'utf-8') }
    }
  } catch {
    /* 缓存读不了就重新生成 */
  }

  const keys = forge.pki.rsa.generateKeyPair(2048)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 60 * 1000)
  cert.validity.notAfter = new Date(Date.now() + 10 * 365 * 24 * 3600 * 1000)
  const attrs = [{ name: 'commonName', value: 'OpenEDU Camera Relay' }]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.setExtensions([
    { name: 'basicConstraints', cA: true },
    { name: 'keyUsage', keyCertSign: true, digitalSignature: true, keyEncipherment: true },
    {
      name: 'subjectAltName',
      altNames: [
        { type: 2, value: 'localhost' },
        { type: 7, ip: '127.0.0.1' },
        { type: 7, ip },
      ],
    },
  ])
  cert.sign(keys.privateKey, forge.sha256.create())

  fs.mkdirSync(dir, { recursive: true })
  const key = forge.pki.privateKeyToPem(keys.privateKey)
  const pem = forge.pki.certificateToPem(cert)
  fs.writeFileSync(keyFile, key)
  fs.writeFileSync(certFile, pem)
  fs.writeFileSync(ipFile, ip)
  return { key, cert: pem }
}

/** 手机连接页：拿相机 → 连 ws → 发 offer。所有文案中英双语写死，页面不依赖 i18n */
function phonePageHtml(): string {
  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>OpenEDU 相机 / Camera</title>
<style>
  body { margin:0; font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;
         background:#0e1526; color:#eaf1ff; text-align:center; }
  #video { width:100vw; max-height:62vh; object-fit:contain; background:#000; display:block; }
  #tip { padding:14px 18px; font-size:15px; line-height:1.6; }
  #state { padding:6px 14px; border-radius:18px; display:inline-block; margin-top:4px;
           background:#223a5e; font-size:14px; }
  #state.ok { background:#1a6b3c; }
  #state.err { background:#8a2b2b; }
  small { color:#9fb3d9; }
</style>
</head>
<body>
<video id="video" autoplay playsinline muted></video>
<div id="tip">
  <div>📱 OpenEDU 手机相机</div>
  <div id="state">允许相机权限… / Allow camera access…</div>
  <small>允许权限后，画面会自动出现在电脑上</small><br>
  <small>Allow camera access and the live video will show up on your computer</small>
</div>
<div style="margin-top:12px">
  <input id="pick" type="file" accept="image/*" multiple style="display:none">
  <input id="filesPick" type="file" multiple style="display:none">
  <button id="pickBtn" style="padding:10px 18px;border-radius:10px;border:1px solid #3a5a8f;background:#1c2f52;color:#eaf1ff;font-size:15px">🖼 从相簿选照片发到电脑 / Send Photos</button>
  <div style="height:8px"></div>
  <button id="filesBtn" style="padding:10px 18px;border-radius:10px;border:1px solid #3a5a8f;background:#1c2f52;color:#eaf1ff;font-size:15px">📂 浏览手机文件发到电脑 / Browse Files</button>
  <div id="pstate" style="margin-top:6px;font-size:13px;color:#9fb3d9;min-height:18px"></div>
  <div id="fstate" style="font-size:13px;color:#9fb3d9;min-height:18px"></div>
</div>
<script>
(function () {
  var video = document.getElementById('video')
  var state = document.getElementById('state')
  var pc = null, ws = null, stream = null

  function setState(text, cls) { state.textContent = text; state.className = cls || '' }

  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)) }

  function start() {
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false
    }).then(function (s) {
      stream = s
      video.srcObject = s
      connect()
    }).catch(function (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        setState('相机权限被拒绝 / Permission denied', 'err')
      } else {
        setState('无法打开相机 / Cannot open camera', 'err')
      }
    })
  }

  function connect() {
    setState('正在连接电脑… / Connecting…')
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')

    ws.onopen = function () {
      pc = new RTCPeerConnection()
      stream.getTracks().forEach(function (t) { pc.addTrack(t, stream) })
      pc.onicecandidate = function (e) {
        if (e.candidate) send({ type: 'candidate', candidate: e.candidate.toJSON() })
      }
      // 只有真正 P2P 连通才算成功；黑屏排查时看这里的状态
      pc.onconnectionstatechange = function () {
        if (!pc) return
        var s = pc.connectionState
        if (s === 'connected') setState('影像已传到电脑 / Streaming', 'ok')
        else if (s === 'failed' || s === 'disconnected' || s === 'closed') setState('影像连接中断 / Connection ' + s, 'err')
        else setState('正在建立影像连接… / ' + s, '')
      }
      pc.createOffer().then(function (offer) {
        return pc.setLocalDescription(offer)
      }).then(function () {
        send({ type: 'offer', sdp: pc.localDescription.toJSON() })
        setState('已发连接请求，等待电脑… / Waiting for computer…', '')
      }).catch(function () { setState('建立连接失败 / Failed to negotiate', 'err') })
    }

    ws.onmessage = function (ev) {
      try { var msg = JSON.parse(ev.data) } catch (e) { return }
      if (msg.type === 'answer' && pc) {
        setState('电脑已回应，正在连通… / Answer received…', '')
        pc.setRemoteDescription(msg.sdp).catch(function () { setState('电脑回应无效 / Bad answer', 'err') })
      } else if (msg.type === 'candidate' && pc) {
        pc.addIceCandidate(msg.candidate).catch(function () {})
      }
    }

    ws.onclose = function () {
      if (pc) { try { pc.close() } catch (e) {} pc = null }
      setState('连接断开，请刷新本页重试 / Disconnected, refresh this page', 'err')
    }
  }

  var pick = document.getElementById('pick')
  var pstate = document.getElementById('pstate')
  document.getElementById('pickBtn').onclick = function () { pick.click() }
  pick.onchange = function () {
    var files = Array.prototype.slice.call(pick.files || [])
    if (!files.length) return
    pick.value = ''
    var sent = 0
    files.forEach(function (f) {
      // 转成 JPEG 再发（限长边 2400）：HEIC 电脑浏览器显示不了，JPEG 全链路都认；
      // Safari 也解不了的格式就原样发，电脑端 WinRT 引擎直接解（JPEG/HEIC/PNG 均可）
      var url = URL.createObjectURL(f)
      var img = new Image()
      img.onload = function () {
        URL.revokeObjectURL(url)
        var max = 2400
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
        var c = document.createElement('canvas')
        c.width = Math.round(img.naturalWidth * s)
        c.height = Math.round(img.naturalHeight * s)
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
        send({ type: 'photo', data: c.toDataURL('image/jpeg', 0.92) })
        sent++
        pstate.textContent = '已发送 ' + sent + '/' + files.length + ' 张 / Sent'
      }
      img.onerror = function () {
        URL.revokeObjectURL(url)
        var r = new FileReader()
        r.onload = function () {
          send({ type: 'photo', data: String(r.result) })
          sent++
          pstate.textContent = '已发送 ' + sent + '/' + files.length + ' 张 / Sent'
        }
        r.readAsDataURL(f)
      }
      img.src = url
    })
  }

  var filesPick = document.getElementById('filesPick')
  var fstate = document.getElementById('fstate')
  document.getElementById('filesBtn').onclick = function () { filesPick.click() }
  filesPick.onchange = async function () {
    var list = Array.prototype.slice.call(filesPick.files || [])
    filesPick.value = ''
    if (!list.length) return
    for (var i = 0; i < list.length; i++) {
      fstate.textContent = '上传中 ' + (i + 1) + '/' + list.length + ' · ' + list[i].name + ' / Uploading'
      try {
        await fetch('/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Filename': encodeURIComponent(list[i].name)
          },
          body: list[i]
        })
      } catch (e) {
        fstate.textContent = '上传失败，请重试 / Upload failed, retry'
        return
      }
    }
    fstate.textContent = '已发送 ' + list.length + ' 个文件 / Sent'
  }

  window.addEventListener('beforeunload', function () {
    if (stream) stream.getTracks().forEach(function (t) { t.stop() })
    if (ws) ws.close()
  })

  start()
})()
</script>
</body>
</html>`
}

/** 转发给相机页面（渲染层） */
function toRenderer(channel: string, payload: unknown) {
  if (attached && !attached.isDestroyed()) {
    attached.send(channel, payload)
  }
}

function makeInfo(ip: string, port: number): RelayInfo {
  const ips = lanIps()
  return {
    url: `https://${ip}:${port}/`,
    port,
    ip,
    ips,
    valid: ips.length > 0,
  }
}

/** 在指定端口按指定 IP 重签证书并启动 https 服务 */
async function bind(port: number, ip: string): Promise<boolean> {
  const { key, cert } = ensureCert(ip)
  const html = phoneHtml
  const s = https.createServer({ key, cert }, (req, res) => {
    const url = (req.url || '/').split('?')[0]
    if (url === '/' || url === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(html)
      return
    }
    if (url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end('ok')
      return
    }
    if (req.method === 'POST' && url === '/upload') {
      handlePhoneUpload(req, res)
      return
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' })
    res.end('not found')
  })

  s.on('upgrade', (req, socket, head) => {
    const url = (req.url || '/').split('?')[0]
    if (url === '/ws' && wss) wss.handleUpgrade(req, socket, head, (ws) => wss!.emit('connection', ws, req))
    else socket.destroy()
  })

  const ok = await new Promise<boolean>((resolve) => {
    s.once('error', () => resolve(false))
    s.listen(port, '0.0.0.0', () => {
      s.removeAllListeners('error')
      resolve(true)
    })
  })
  if (!ok) {
    try { s.close() } catch { /* noop */ }
    return false
  }
  server = s
  return true
}

/** 9443 起连续尝试 10 个端口 */
export async function startCameraRelay(): Promise<void> {
  if (server) return
  phoneHtml = phonePageHtml()

  wss = new WebSocketServer({ noServer: true })
  wss.on('connection', (ws: WebSocket) => {
    // 一期只支持一台手机：新连接顶掉旧连接
    if (phoneSocket && phoneSocket !== ws) {
      try { phoneSocket.close(4000, 'replaced') } catch { /* noop */ }
    }
    phoneSocket = ws
    toRenderer('camera:phone-opened', null)

    ws.on('message', (raw) => {
      let msg: { type?: string; sdp?: unknown; candidate?: unknown; data?: string }
      try {
        msg = JSON.parse(String(raw))
      } catch {
        return
      }
      if (msg.type === 'offer') toRenderer('camera:offer', msg.sdp)
      else if (msg.type === 'candidate') toRenderer('camera:ice', msg.candidate)
      else if (msg.type === 'photo' && typeof msg.data === 'string' && msg.data.startsWith('data:image/')) {
        // 手机相簿照片：存档到 captures，再推给相机页面进 OCR 框选区
        try {
          const ext = msg.data.slice(11, msg.data.indexOf(';')) || 'jpeg'
          const file = path.join(ensureCapturesDir(), `phone-${fileStamp()}.${ext === 'jpeg' ? 'jpg' : ext}`)
          fs.writeFileSync(file, Buffer.from(msg.data.slice(msg.data.indexOf(',') + 1), 'base64'))
          toRenderer('camera:phone-photo', { dataUrl: msg.data, file })
        } catch { /* 存档失败也照常转发，识别不受影响 */ }
      }
    })
    ws.on('close', () => {
      if (phoneSocket === ws) {
        phoneSocket = null
        toRenderer('camera:phone-closed', null)
      }
    })
  })

  cachedIp = lanIps()[0] || '127.0.0.1'
  for (let port = 9443; port <= 9452; port += 1) {
    if (await bind(port, cachedIp)) {
      boundPort = port
      relayInfo = makeInfo(cachedIp, port)
      return
    }
  }
  relayInfo = null
  server = null
  wss = null
  throw new Error('camera-relay: no free port in 9443..9452')
}

/**
 * 页面每次取 info 都会走这里：Wi-Fi 后连上、换网段、休眠唤醒后 IP 变化，
 * 都按新 IP 重签证书并重绑同一端口，再通知页面刷新二维码。
 */
async function refreshRelayIp(): Promise<void> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    const ips = lanIps()
    const ip = ips[0] || '127.0.0.1'
    if (!relayInfo || !server) return
    relayInfo = { ...relayInfo, ips, valid: ips.length > 0 }
    if (ip === cachedIp) return

    try {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server?.close(() => resolve()))
    } catch { /* noop */ }
    server = null

    if (!(await bind(boundPort, ip))) return
    cachedIp = ip
    relayInfo = makeInfo(ip, boundPort)
    toRenderer('camera:relay-changed', relayInfo)
  })()
  try {
    await refreshing
  } finally {
    refreshing = null
  }
}

export function stopCameraRelay(): void {
  try { server?.closeAllConnections?.() } catch { /* noop */ }
  try { server?.close() } catch { /* noop */ }
  try { phoneSocket?.close() } catch { /* noop */ }
  try { wss?.close() } catch { /* noop */ }
  server = null
  wss = null
  phoneSocket = null
  relayInfo = null
}

/**
 * 拍照/录像存档目录：优先 img-library/openEDU/tmp（和课程素材统一管理），
 * 目录建不了或不可写时回退 userData/captures。
 */
const CAPTURES_DIR = 'C:\\Projects\\img-library\\openEDU\\tmp'

function ensureCapturesDir(): string {
  try {
    fs.mkdirSync(CAPTURES_DIR, { recursive: true })
    fs.accessSync(CAPTURES_DIR, fs.constants.W_OK)
    return CAPTURES_DIR
  } catch {
    const fallback = path.join(app.getPath('userData'), 'captures')
    fs.mkdirSync(fallback, { recursive: true })
    return fallback
  }
}

function fileStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/* ---------- 手机文件传输（PhoneAdmin：手机选文件 → 电脑指定目录） ---------- */

export interface PhoneFileEntry {
  file: string
  name: string
  size: number
  at: number
}

const recentPhoneFiles: PhoneFileEntry[] = []
let phoneSaveDirOverride = ''

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'])
const TEXT_EXT = new Set(['txt', 'json', 'csv', 'md', 'log', 'xml', 'html', 'srt', 'vtt'])

/** 保存目录：用户在 PhoneAdmin 指定（持久化），否则用 captures 目录 */
function getPhoneSaveDir(): string {
  if (phoneSaveDirOverride) return phoneSaveDirOverride
  try {
    const cfg = path.join(app.getPath('userData'), 'phone-save-dir.txt')
    const v = fs.readFileSync(cfg, 'utf-8').trim()
    if (v && fs.existsSync(v) && fs.statSync(v).isDirectory()) return v
  } catch { /* noop */ }
  return ensureCapturesDir()
}

function setPhoneSaveDir(dir: string) {
  phoneSaveDirOverride = dir
  try {
    fs.writeFileSync(path.join(app.getPath('userData'), 'phone-save-dir.txt'), dir, 'utf-8')
  } catch { /* noop */ }
}

/** 手机 fetch POST /upload：请求体流式写盘，完成后通知 PhoneAdmin */
function handlePhoneUpload(req: IncomingMessage, res: ServerResponse) {
  let rawName = ''
  try {
    rawName = decodeURIComponent(String(req.headers['x-filename'] || ''))
  } catch { /* noop */ }
  const safe = (rawName || 'file').replace(/[\\/:*?"<>|]/g, '_').slice(-180) || 'file'
  const dest = path.join(getPhoneSaveDir(), `${Date.now()}-${randomUUID()}-${safe}`)
  const out = fs.createWriteStream(dest)
  let size = 0
  let done = false
  req.on('data', (c: Buffer) => { size += c.length })
  req.pipe(out)
  const finish = (err?: string) => {
    if (done) return
    done = true
    if (err) {
      try { out.close(); fs.unlinkSync(dest) } catch { /* noop */ }
      res.writeHead(500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: err }))
      return
    }
    const entry: PhoneFileEntry = { file: dest, name: safe, size, at: Date.now() }
    recentPhoneFiles.unshift(entry)
    if (recentPhoneFiles.length > 100) recentPhoneFiles.length = 100
    toRenderer('camera:phone-file', entry)
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true, file: dest }))
  }
  out.on('finish', () => finish())
  out.on('error', () => finish('write failed'))
  req.on('error', () => finish('upload aborted'))
}

/* ---------- OCR（拍摄画面文字识别：Tesseract 优先，Windows WinRT 备用；简/繁/英） ---------- */

const OCR_LANG_RE = /^(chi_sim|chi_tra|eng)(\+(chi_sim|chi_tra|eng))*$/

/** Windows OCR：把语言档位映射成系统 BCP-47 标签 */
function winOcrLangTag(lang: string): string {
  if (lang.startsWith('chi_tra')) return 'zh-TW'
  if (lang.startsWith('chi_sim')) return 'zh-CN'
  return 'en-US'
}

/** Tesseract 语言包：复杂中文优先用繁体，英文始终一起加载 */
function tessLang(lang: string): string {
  if (lang.startsWith('chi_tra')) return 'chi_tra+eng'
  if (lang.startsWith('chi_sim')) return 'chi_sim+eng'
  return 'eng'
}

/** 找 Tesseract：环境变量 > 常见安装路径 > PATH（找不到时返回 'tesseract' 让 execFile 试） */
function tesseractExe(): string {
  const envPath = String(process.env.TESSERACT_PATH || '').trim()
  if (envPath && fs.existsSync(envPath)) return envPath
  for (const p of [
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe',
  ]) {
    if (fs.existsSync(p)) return p
  }
  return 'tesseract'
}

/** 候选文本打分：中文/英文/数字/标点越多、乱码符号越少，越可能是正文 */
function ocrScore(text: string): number {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length
  const alnum = (text.match(/[A-Za-z0-9]/g) || []).length
  const punct = (text.match(/[，。！？、：；,.!?;:'"“”‘’]/g) || []).length
  const noise = (text.match(/[|\\\/{}\[\]<>~^_*#@+=]/g) || []).length
  return cjk * 2 + alnum + punct * 2 + Math.min(lines.length, 10) * 2 - noise * 4
}

/** 去掉汉字/中文标点之间的 OCR 多余空格；英文单词、数字和换行保持原样 */
function compactChineseSpaces(text: string): string {
  return text
    .replace(
      /([\u3400-\u9fff\u3000-\u303f\uff00-\uffef\u2018\u2019\u201c\u201d])[ \t\u3000]+(?=[\u3400-\u9fff\u3000-\u303f\uff00-\uffef\u2018\u2019\u201c\u201d])/g,
      '$1',
    )
    .replace(/\r\n/g, '\n')
    .trim()
}

/** 这批课本里反复出现的固定短语误识别；只做整句精确替换，不动单字 */
const OCR_PHRASE_FIXES: Array<[string | RegExp, string]> = [
  ['刃插座', '小插座'],
  ['刁插座', '小插座'],
  ['小座，', '小插座，'],
  ['洞翼藏羞電乖乖', '洞裏藏着電乖乖'],
  ['洞裏藏電乖乖', '洞裏藏着電乖乖'],
  [/藏[ \t]*[-–—][ \t]*看/g, '藏着'],
  ['方月囡衣', '方腦袋'],
  ['女王貝貝', '安全寶寶'],
  ['一人人愛', '安全寶寶人人愛'],
]

/** OCR 输出归一化：先收中文空格，再按固定短语修正已知误识别 */
function normalizeOcrText(text: string): string {
  let out = compactChineseSpaces(text)
  for (const [from, to] of OCR_PHRASE_FIXES) {
    out = typeof from === 'string' ? out.split(from).join(to) : out.replace(from, to)
  }
  return out
}

/** 单次 Tesseract 识别；psm=6 适合整块文字，psm=11 适合分散的对话气泡 */
function runTesseractOnce(
  imgFile: string,
  lang: string,
  psm: string,
): Promise<{ ok: boolean; text?: string; ms?: number; error?: string }> {
  const start = Date.now()
  return new Promise((resolve) => {
    execFile(
      tesseractExe(),
      [
        imgFile,
        'stdout',
        '-l',
        tessLang(lang),
        '--psm',
        psm,
        '--dpi',
        '300',
        '-c',
        'preserve_interword_spaces=1',
      ],
      {
        encoding: 'utf8',
        timeout: 60000,
        windowsHide: true,
        maxBuffer: 12 * 1024 * 1024,
        env: { ...process.env },
      },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: String(stderr || err.message).slice(0, 300) })
        } else {
          resolve({
            ok: true,
            text: String(stdout || '').replace(/\r\n/g, '\n').trim(),
            ms: Date.now() - start,
          })
        }
      },
    )
  })
}

/** 离线 Tesseract OCR：先试整块版面，文字不够完整时再试分散版面，取打分最高者 */
async function runTesseractOcr(
  imgFile: string,
  lang: string,
): Promise<{ ok: boolean; text?: string; ms?: number; error?: string }> {
  const start = Date.now()
  const results: { text: string; psm: string }[] = []
  let lastError = ''
  for (const psm of ['6', '11']) {
    const r = await runTesseractOnce(imgFile, lang, psm)
    if (r.ok && String(r.text || '').trim()) {
      const text = String(r.text || '').replace(/\r\n/g, '\n').trim()
      results.push({ text, psm })
      const lines = text.split('\n').filter((l) => l.trim()).length
      if (lines >= 3 && ocrScore(text) >= 24) break
    } else {
      lastError = r.error || lastError
    }
  }
  if (!results.length) return { ok: false, error: lastError || 'no text' }
  results.sort((a, b) => ocrScore(b.text) - ocrScore(a.text))
  return { ok: true, text: results[0].text, ms: Date.now() - start }
}

/**
 * 用系统 PowerShell + WinRT Media.Ocr 识别图片（零依赖，Windows 10/11 自带）。
 * 结果以 UTF-8 JSON 写入 outFile，避免 stdout 中文编码问题。
 */
function runWindowsOcr(imgFile: string, outFile: string, lang: string): Promise<void> {
  const tag = winOcrLangTag(lang)
  const img = imgFile.replace(/'/g, "''")
  const out = outFile.replace(/'/g, "''")
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    "$null=Add-Type -AssemblyName System.Runtime.WindowsRuntime",
    "$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]",
    "$null=[Windows.Globalization.Language,Windows.Foundation,ContentType=WindowsRuntime]",
    "$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]",
    "$null=[Windows.Graphics.Imaging.BitmapPixelFormat,Windows.Graphics.Imaging,ContentType=WindowsRuntime]",
    "$null=[Windows.Graphics.Imaging.BitmapAlphaMode,Windows.Graphics.Imaging,ContentType=WindowsRuntime]",
    "$null=[Windows.Storage.StorageFile,Windows.Foundation,ContentType=WindowsRuntime]",
    "function Await($op,$t){",
    "  $m=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]",
    "  [void][System.WindowsRuntimeSystemExtensions]",
    "  $task=$m.MakeGenericMethod($t).Invoke($null,@($op))",
    "  $task.Wait(-1)|Out-Null",
    "  $task.Result",
    "}",
    "$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('" + tag + "'))",
    "if(-not $engine){ $en=([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages|Where-Object{$_.LanguageTag -like 'en-*'}|Select-Object -First 1); if($en){ $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($en) } }",
    "if(-not $engine){ $zh=([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages|Where-Object{$_.LanguageTag -like 'zh-*'}|Select-Object -First 1); if($zh){ $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($zh) } }",
    "if(-not $engine){ $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }",
    "if(-not $engine){ [System.IO.File]::WriteAllText('" + out + "','{\"ok\":false,\"error\":\"no ocr engine for language\"}',[System.Text.Encoding]::UTF8); exit }",
    "$file=Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('" + img + "')) ([Windows.Storage.StorageFile])",
    "$stream=Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])",
    "$decoder=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])",
    "$bmp=Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])",
    "$res=Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])",
    "$lines=@($res.Lines | ForEach-Object { $_.Text })",
    "$outObj=@{ ok=$true; text=($lines -join \"`r`n\") } | ConvertTo-Json -Compress",
    "[System.IO.File]::WriteAllText('" + out + "',$outObj,[System.Text.Encoding]::UTF8)",
  ].join('\n')
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: 60000, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          reject(new Error(String(stderr || err.message).slice(0, 300)))
        } else {
          resolve()
        }
      },
    )
  })
}

/** 相机页面的 IPC：info / attach / answer / candidate 转发 + 拍照录像存档 */
export function registerCameraIpc(): void {
  ipcMain.handle('camera:relay-info', async () => {
    await refreshRelayIp()
    return relayInfo
  })

  ipcMain.handle('camera:save-photo', (_e, dataUrl: string) => {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return { error: 'bad image data' }
    }
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
    const file = path.join(ensureCapturesDir(), `photo-${fileStamp()}.jpg`)
    fs.writeFileSync(file, Buffer.from(base64, 'base64'))
    return { ok: true, file }
  })

  ipcMain.handle('camera:save-video', (_e, buf: ArrayBuffer) => {
    if (!(buf instanceof ArrayBuffer) || buf.byteLength === 0) {
      return { error: 'bad video data' }
    }
    const file = path.join(ensureCapturesDir(), `video-${fileStamp()}.webm`)
    fs.writeFileSync(file, Buffer.from(new Uint8Array(buf)))
    return { ok: true, file }
  })

  ipcMain.handle('camera:open-captures', () => {
    return shell.openPath(ensureCapturesDir())
  })

  ipcMain.handle('camera:save-text', (_e, text: string) => {
    if (typeof text !== 'string' || !text.trim()) return { error: 'empty text' }
    const file = path.join(ensureCapturesDir(), `ocr-${fileStamp()}.txt`)
    fs.writeFileSync(file, text, 'utf-8')
    return { ok: true, file }
  })

  /* ---------- OCR（Tesseract 优先，失败或未安装时退回 Windows WinRT） ---------- */

  ipcMain.handle('camera:ocr-win', async (_e, dataUrl: string, lang: string) => {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      return { error: 'bad image data' }
    }
    if (typeof lang !== 'string' || !OCR_LANG_RE.test(lang)) {
      return { error: 'bad lang' }
    }
    const tmpDir = path.join(app.getPath('userData'), 'ocr-tmp')
    try {
      fs.mkdirSync(tmpDir, { recursive: true })
      const imgFile = path.join(tmpDir, `ocr-${Date.now()}.png`)
      const outFile = `${imgFile}.json`
      fs.writeFileSync(imgFile, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'))
      try {
        const tess = await runTesseractOcr(imgFile, lang)
        if (tess.ok && String(tess.text || '').trim()) {
          return {
            ok: true,
            text: normalizeOcrText(String(tess.text || '')),
            ms: tess.ms || 0,
          }
        }
        await runWindowsOcr(imgFile, outFile, lang)
        const raw = fs.readFileSync(outFile, 'utf-8').replace(/^\uFEFF/, '')
        const parsed = JSON.parse(raw) as { ok: boolean; text?: string; error?: string }
        if (!parsed.ok) return { error: parsed.error || 'windows ocr failed' }
        return { ok: true, text: normalizeOcrText(parsed.text || ''), ms: 0 }
      } finally {
        try { fs.unlinkSync(imgFile) } catch { /* noop */ }
        try { fs.unlinkSync(outFile) } catch { /* noop */ }
      }
    } catch (err) {
      return { error: String((err as Error)?.message || err) }
    }
  })

  /* ---------- PhoneAdmin（手机文件传输） ---------- */

  ipcMain.handle('phone:get-state', () => ({
    saveDir: getPhoneSaveDir(),
    url: relayInfo?.url || '',
    connected: !!phoneSocket,
    recent: recentPhoneFiles.slice(0, 100),
  }))

  ipcMain.handle('phone:pick-dir', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择手机文件的保存目录 / Choose save directory',
      defaultPath: getPhoneSaveDir(),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true }
    const dir = res.filePaths[0]
    try {
      fs.accessSync(dir, fs.constants.W_OK)
    } catch {
      return { ok: false, error: '目录不可写 / not writable' }
    }
    setPhoneSaveDir(dir)
    return { ok: true, dir }
  })

  ipcMain.handle('phone:open-dir', (_e, dir?: string) => {
    // shell.openPath 对目录和文件都有效：传文件路径即用系统默认程序打开
    return shell.openPath(dir || getPhoneSaveDir())
  })

  /** PhoneAdmin 列表内预览：图片/文本返回内容，其余格式交给系统程序打开 */
  ipcMain.handle('phone:preview', async (_e, file: string) => {
    if (typeof file !== 'string' || !file) return { error: 'bad path' }
    let st: fs.Stats
    try {
      st = fs.statSync(file)
    } catch {
      return { error: 'file missing' }
    }
    if (!st.isFile()) return { error: 'not a file' }
    const ext = path.extname(file).slice(1).toLowerCase()
    if (IMAGE_EXT.has(ext)) {
      const buf = fs.readFileSync(file)
      const mime = ext === 'jpg' ? 'jpeg' : ext
      return { ok: true, kind: 'image', dataUrl: `data:image/${mime};base64,${buf.toString('base64')}` }
    }
    if (TEXT_EXT.has(ext) && st.size <= 2 * 1024 * 1024) {
      return { ok: true, kind: 'text', text: fs.readFileSync(file, 'utf-8').slice(0, 200000) }
    }
    return { ok: true, kind: 'other' }
  })

  /** 读 JPEG 的 EXIF Orientation；浏览器会自动应用，nativeImage 不会，需要手动转正 */
  function jpegOrientation(file: string): number {
    try {
      const b = fs.readFileSync(file)
      if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return 1
      let off = 2
      while (off + 4 < b.length) {
        if (b[off] !== 0xff) {
          off++
          continue
        }
        const marker = b[off + 1]
        if (marker === 0xda || marker === 0xd9) break
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          off += 2
          continue
        }
        const len = b.readUInt16BE(off + 2)
        if (len < 2) break
        if (marker === 0xe1 && b.toString('ascii', off + 4, off + 8) === 'Exif') {
          const tiff = off + 10
          const endian = b.toString('ascii', tiff, tiff + 2)
          if (endian !== 'II' && endian !== 'MM') return 1
          const le = endian === 'II'
          const u16 = (p: number) => (le ? b.readUInt16LE(p) : b.readUInt16BE(p))
          const u32 = (p: number) => (le ? b.readUInt32LE(p) : b.readUInt32BE(p))
          const ifd = u32(tiff + 4)
          const count = u16(tiff + ifd)
          for (let i = 0; i < count; i++) {
            const entry = tiff + ifd + 2 + i * 12
            if (u16(entry) === 0x0112) return u16(entry + 8)
          }
        }
        off += 2 + len
      }
    } catch { /* noop */ }
    return 1
  }

  /** 按 EXIF 角度重排 BGRA 位图；nativeImage 没有 rotate()，只能自己转 */
  function rotateBitmap(
    buf: Buffer,
    w: number,
    h: number,
    orientation: number,
  ): { buf: Buffer; w: number; h: number } {
    if (orientation !== 3 && orientation !== 6 && orientation !== 8) return { buf, w, h }
    const out = Buffer.allocUnsafe(buf.length)
    const nw = orientation === 6 || orientation === 8 ? h : w
    const nh = orientation === 6 || orientation === 8 ? w : h
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let sx: number;
        let sy: number;
        if (orientation === 6) {
          sx = y;
          sy = h - 1 - x;
        } else if (orientation === 8) {
          sx = w - 1 - y;
          sy = x;
        } else {
          sx = w - 1 - x;
          sy = h - 1 - y;
        }
        const src = (sy * w + sx) * 4;
        const dst = (y * nw + x) * 4;
        out[dst] = buf[src];
        out[dst + 1] = buf[src + 1];
        out[dst + 2] = buf[src + 2];
        out[dst + 3] = buf[src + 3];
      }
    }
    return { buf: out, w: nw, h: nh }
  }

  /** 列表缩略图：图片按长边 320px 生成并应用 EXIF 方向（dataUrl，带缓存），非图片返回 null */
  const thumbCache = new Map<string, string>()
  ipcMain.handle('phone:get-thumb', (_e, file: string) => {
    if (typeof file !== 'string' || !file) return null
    const ext = path.extname(file).slice(1).toLowerCase()
    if (!IMAGE_EXT.has(ext)) return null
    const cached = thumbCache.get(file)
    if (cached !== undefined) return cached
    try {
      const img = nativeImage.createFromPath(file)
      if (img.isEmpty()) {
        thumbCache.set(file, '')
        return null
      }
      const size = img.getSize()
      const small =
        size.width >= size.height
          ? img.resize({ width: 320, quality: 'good' })
          : img.resize({ height: 320, quality: 'good' })
      const ss = small.getSize()
      const rotated = rotateBitmap(small.toBitmap(), ss.width, ss.height, jpegOrientation(file))
      const finalImg =
        rotated.w === ss.width && rotated.h === ss.height
          ? small
          : nativeImage.createFromBitmap(rotated.buf, { width: rotated.w, height: rotated.h })
      const dataUrl = finalImg.toDataURL()
      thumbCache.set(file, dataUrl)
      return dataUrl
    } catch {
      thumbCache.set(file, '')
      return null
    }
  })

  /** 档案传输：列出保存目录里的文件（选目录后展示，供勾选做 OCR 文字攫取） */
  ipcMain.handle('phone:list-dir', (_e, dir?: string) => {
    const target = dir || getPhoneSaveDir()
    try {
      const entries = fs.readdirSync(target, { withFileTypes: true })
      const files = entries
        .filter((en) => en.isFile())
        .map((en) => {
          const full = path.join(target, en.name)
          try {
            const st = fs.statSync(full)
            return { file: full, name: en.name, size: st.size, at: st.mtimeMs }
          } catch {
            return null
          }
        })
        .filter((f): f is { file: string; name: string; size: number; at: number } => !!f)
        .sort((a, b) => b.at - a.at)
      return { ok: true, dir: target, files }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  /** 档案传输：把文字攫取结果写成 JSON 文件。
   *  payload.book 存在时直接写入课程库 <dataRoot>/Books/content/<book>.json
   *  （用户已在 img-library/openEDU/Books/data.json 定义好章节，contentLink 对应这个文件名）；
   *  否则写到所选目录（payload.dir）。 */
  ipcMain.handle(
    'phone:save-json',
    (_e, payload: { dir?: string; json: string; filename?: string; book?: string }) => {
      if (!payload?.json) return { ok: false, error: 'empty json' }
      try {
        const safeName = payload.filename && /^[\w\u4e00-\u9fa5.-]+\.json$/i.test(payload.filename)
          ? payload.filename
          : `ocr-${new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)}.json`
        let target: string
        let inLibrary = false
        if (payload.book && /^[\w\u4e00-\u9fa5-]+$/.test(payload.book)) {
          const root = resolveDataRoot()
          target = path.join(root, 'Books', 'content')
          fs.mkdirSync(target, { recursive: true })
          inLibrary = true
        } else {
          target = payload.dir || getPhoneSaveDir()
        }
        const file = path.join(target, safeName)
        fs.writeFileSync(file, payload.json, 'utf-8')
        return { ok: true, file, inLibrary }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  /** 课程库 Books 文件路径（data.json / content/<课程目录>/<link>.json），校验防止路径越界 */
  function bookFilePath(kind: 'data' | 'content', link?: string): string {
    const root = resolveDataRoot()
    const base = path.join(root, 'Books')
    if (kind === 'data') return path.join(base, 'data.json')
    const safeLink = String(link || '')
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.json$/i, '')
    if (!safeLink || !/^[\w\u4e00-\u9fa5.-]+$/.test(safeLink)) throw new Error('bad link')
    return findBookContent(base, safeLink).file
  }

  /** 给渲染层解析 contentLink 的实际路径（新目录结构：content/<课程目录>/…） */
  ipcMain.handle('books:resolve-content', (_e, link?: string) => {
    try {
      const dataRoot = resolveDataRoot()
      const base = path.join(dataRoot, 'Books')
      const loc = findBookContent(base, String(link || ''))
      const imagesDir = bookImagesDir(loc)
      const audioDir = bookAudioDir(base, loc)
      return {
        ok: true,
        contentFile: loc.contentFile,
        courseDir: loc.courseDir,
        imagesDir: path.relative(dataRoot, imagesDir).split(path.sep).join('/'),
        audioDir: path.relative(dataRoot, audioDir).split(path.sep).join('/'),
      }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  /** 读取课程库文件：data.json（书目录）或 content/<link>.json（书内容），供右侧编辑 */
  ipcMain.handle('phone:read-book-file', (_e, kind: 'data' | 'content', link?: string) => {
    try {
      const file = bookFilePath(kind, link)
      if (!fs.existsSync(file)) return { ok: false, error: 'not found' }
      return { ok: true, json: fs.readFileSync(file, 'utf-8'), file }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  /** 写回课程库文件：data.json / content/<link>.json（在编辑框里改完直接落盘） */
  ipcMain.handle(
    'phone:write-book-file',
    (_e, kind: 'data' | 'content', link: string | undefined, json: string) => {
      try {
        if (!json) return { ok: false, error: 'empty json' }
        const file = bookFilePath(kind, link)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, json, 'utf-8')
        return { ok: true, file }
      } catch (err) {
        return { ok: false, error: String(err) }
      }
    },
  )

  /** 档案传输：课程库信息（<dataRoot>/Books + data.json 里定义好的 chapters，供保存时选择） */
  ipcMain.handle('phone:check-library', () => {
    try {
      const root = resolveDataRoot()
      const books = path.join(root, 'Books')
      const hasDir = fs.existsSync(books)
      let chapters: { name?: string; en?: string; icon?: string; contentLink?: string }[] = []
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(books, 'data.json'), 'utf-8')) as {
          books?: unknown
          chapters?: unknown
        }
        // Books 课程实际用的 key 是 books（chapters 是早期设计，兼容保留）
        const list = Array.isArray(raw?.books) ? raw.books : Array.isArray(raw?.chapters) ? raw.chapters : []
        chapters = list as typeof chapters
      } catch { /* data.json 还没定义，书列表为空 */ }
      return {
        ok: hasDir,
        root,
        dir: path.join(books, 'content'),
        chapters: chapters.filter((c) => c?.contentLink),
      }
    } catch {
      return { ok: false, root: '', dir: '', chapters: [] }
    }
  })

  /** 免费在线翻译（Google gtx 端点，无需密钥）：把 OCR 中文翻成英文填 content.en。
   *  网络不通时返回 ok:false，渲染进程保留空 en，不影响主流程。 */
  ipcMain.handle('phone:translate', async (_e, text: string) => {
    if (typeof text !== 'string' || !text.trim()) return { ok: true, text: '' }
    try {
      const url =
        'https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=' +
        encodeURIComponent(text)
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 8000)
      let resp: Response
      try {
        resp = await fetch(url, { signal: ctrl.signal })
      } finally {
        clearTimeout(timer)
      }
      if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` }
      const data = (await resp.json()) as unknown
      const parts = Array.isArray(data) && Array.isArray(data[0]) ? (data[0] as unknown[]) : []
      const out = parts
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('')
      return { ok: true, text: out }
    } catch (err) {
      return { ok: false, error: String(err) }
    }
  })

  /** 在资源管理器里高亮显示保存的 JSON 文件 */
  ipcMain.handle('phone:show-file', (_e, file: string) => {
    if (typeof file === 'string' && file) shell.showItemInFolder(file)
  })

  ipcMain.handle('camera:attach', (e) => {
    attached = e.sender
    e.sender.once('destroyed', () => {
      if (attached === e.sender) attached = null
    })
    return { attached: true, phoneConnected: !!phoneSocket }
  })

  ipcMain.handle('camera:detach', (e) => {
    if (attached === e.sender) attached = null
  })

  ipcMain.on('camera:answer', (_e, sdp: unknown) => {
    if (phoneSocket) phoneSocket.send(JSON.stringify({ type: 'answer', sdp }))
  })

  ipcMain.on('camera:candidate', (_e, candidate: unknown) => {
    if (phoneSocket) phoneSocket.send(JSON.stringify({ type: 'candidate', candidate }))
  })
}
