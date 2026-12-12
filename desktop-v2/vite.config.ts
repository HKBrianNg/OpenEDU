import { closeSync, openSync, readSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { extname, isAbsolute, posix, relative, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import electron from 'vite-plugin-electron/simple';
import react from '@vitejs/plugin-react';
import type { DataEntry, ProbeResult, TextResult } from '../desktop-v2-plugin/shared/pluginTypes';
import { handleModuleRequest, isAdminDataNamespace } from './dev/dataAdminModules';
import {
  createProfile,
  ensureBuiltInRoot,
  listProfiles,
  loginWithProfile,
  logoutProfile,
  restoreProfileSession,
} from './electron/profileStore';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const pluginRoot = resolve(projectRoot, '../desktop-v2-plugin/plugins');
const contentRoot = resolve(projectRoot, '../../img-library/openEDU');

const SCAN_SKIP = new Set([
  '.vscode',
  'admin',
  'public',
  'readme.md',
  'tts_admin',
  '.venv',
  '__pycache__',
  '.git',
  '.idea',
  'node_modules',
]);
const MAX_TEXT = 512 * 1024;
const MAX_MODULE_BODY = 40 * 1024 * 1024;
const PROBE_TIMEOUT = 20000;
const TEXT_TIMEOUT = 20000;
const PURGE_TIMEOUT = 15000;
const CDN_PATH_PREFIX = 'openEDU';
const GITHUB_USER = 'HKBrianNg';
const REPO_NAME = 'img-library';
const BRANCH = 'main';
const PURGE_BASE = 'https://purge.jsdelivr.net';
const REQUEST_HEADERS: Record<string, string> = {
  Accept: '*/*',
  'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
};

interface DataAdminEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
}

function sendDataAdminJson<T>(
  res: ServerResponse<IncomingMessage>,
  payload: DataAdminEnvelope<T>,
): void {
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

/** 相对路径 → 绝对路径，禁止越出数据根。 */
function safeResolve(rel: string): string | null {
  const base = resolve(contentRoot);
  const full = resolve(base, rel || '.');
  const check = relative(base, full);
  return check.startsWith('..') || isAbsolute(check) ? null : full;
}

/** 只允许 jsDelivr 系域名。 */
function isJsDelivrUrl(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname === 'jsdelivr.net' || hostname.endsWith('.jsdelivr.net');
  } catch {
    return false;
  }
}

/** UTF-8 优先，失败回退 GBK（与 legacy DataAdmin 一致）。 */
function decodeText(buf: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch {
      return buf.toString('utf8');
    }
  }
}

function encodeRel(rel: string): string {
  return rel.split('/').map(encodeURIComponent).join('/');
}

function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const raw of req as AsyncIterable<Buffer | string>) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    total += chunk.length;
    if (total > maxBytes) throw new Error('requestBodyTooLarge');
    chunks.push(chunk);
  }
  if (total === 0) throw new Error('emptyRequestBody');
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalidRequestBody');
  }
  return parsed as Record<string, unknown>;
}

async function probeOnce(url: string): Promise<ProbeResult> {
  const started = Date.now();
  const r = await fetchWithTimeout(
    url,
    { method: 'GET', headers: { ...REQUEST_HEADERS, Range: 'bytes=0-32767' } },
    PROBE_TIMEOUT,
  );
  const reader = r.body?.getReader();
  let bytes = 0;
  if (reader) {
    try {
      while (bytes < 32768) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value?.byteLength ?? 0;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  const ms = Date.now() - started;
  if (!r.ok) {
    return { ok: false, status: r.status, size: 0, bytes: 0, ms, message: `HTTP ${r.status}` };
  }
  return { ok: true, status: r.status, size: bytes, bytes, ms, message: 'OK (GET + stream)' };
}

function listDataDir(rel: string): DataEntry[] {
  const dir = safeResolve(rel);
  if (!dir) throw new Error('invalidPath');
  const entries: DataEntry[] = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || SCAN_SKIP.has(name.toLowerCase())) continue;
    const full = resolve(dir, name);
    try {
      const st = statSync(full);
      const isDir = st.isDirectory();
      entries.push({
        key: posix.join(rel || '.', name),
        title: name,
        isDir,
        size: st.size,
        mtime: st.mtimeMs,
        ext: isDir ? '' : extname(name).slice(1).toLowerCase(),
      });
    } catch {
      continue;
    }
  }
  entries.sort((a, b) =>
    a.isDir === b.isDir ? a.title.localeCompare(b.title) : a.isDir ? -1 : 1,
  );
  return entries;
}

function readLocalText(rel: string): TextResult {
  const file = safeResolve(rel);
  if (!file) throw new Error('invalidPath');
  const st = statSync(file);
  if (!st.isFile()) throw new Error('notAFile');
  const len = Math.min(st.size, MAX_TEXT);
  const buf = Buffer.alloc(len);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, len, 0);
  } finally {
    closeSync(fd);
  }
  return { text: decodeText(buf), size: st.size, truncated: st.size > MAX_TEXT };
}

/** Dev-only registry. In production, serve the same JSON from VITE_PLUGIN_REGISTRY_URL. */
function pluginRegistry(): Plugin {
  return {
    name: 'openedu-plugin-registry',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const requestPath = (req.url ?? '').split('?')[0];
        if (requestPath !== '/plugins/manifest.json') return next();

        const host = req.headers.host ?? 'localhost:5175';
        const forwarded = req.headers['x-forwarded-proto'];
        const protocol = typeof forwarded === 'string' ? forwarded : 'http';
        const plugins = readdirSync(pluginRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => {
            const manifest = JSON.parse(
              readFileSync(resolve(pluginRoot, entry.name, 'manifest.json'), 'utf8'),
            ) as Record<string, unknown>;
            const entryFile = typeof manifest.entry === 'string' ? manifest.entry : 'src/index.tsx';
            const bundlePath = resolve(pluginRoot, entry.name, entryFile).replace(/\\/g, '/');
            return {
              ...manifest,
              bundle: `${protocol}://${host}/@fs/${bundlePath}`,
            };
          });

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ version: 1, plugins }));
      });
    },
  };
}

/** Dev-only bridge to the same local profile store used by Electron IPC. */
function profileApi(): Plugin {
  async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req as AsyncIterable<Buffer | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (!text.trim()) return {};
    return JSON.parse(text) as Record<string, unknown>;
  }

  function sendJson(res: ServerResponse<IncomingMessage>, status: number, payload: unknown): void {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(payload));
  }

  return {
    name: 'openedu-profile-api',
    configureServer(server) {
      ensureBuiltInRoot();
      server.middlewares.use(
        async (req: IncomingMessage, res: ServerResponse<IncomingMessage>, next) => {
          const requestPath = (req.url ?? '').split('?')[0];
          if (!requestPath.startsWith('/api/profile/')) return next();

          if (req.method !== 'POST') {
            sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED' });
            return;
          }

          let payload: Record<string, unknown>;
          try {
            payload = await readJsonBody(req);
          } catch {
            sendJson(res, 400, { ok: false, code: 'INVALID_PAYLOAD' });
            return;
          }

          if (requestPath === '/api/profile/login') {
            sendJson(res, 200, loginWithProfile(payload));
            return;
          }
          if (requestPath === '/api/profile/restore-session') {
            sendJson(res, 200, restoreProfileSession(payload));
            return;
          }
          if (requestPath === '/api/profile/logout') {
            sendJson(res, 200, logoutProfile());
            return;
          }
          if (requestPath === '/api/profile/list') {
            sendJson(res, 200, listProfiles(payload));
            return;
          }
          if (requestPath === '/api/profile/create') {
            sendJson(res, 200, createProfile(payload));
            return;
          }
          next();
        },
      );
    },
  };
}

/** Dev-only transparent proxy for /api/* requests used by the web-admin plugin. */
function webApiProxy(): Plugin {
  const upstreamBase = (
    process.env.VITE_DEV_API_TARGET || 'https://openedu-client.pages.dev'
  ).replace(/\/$/, '');
  const stripHeaders = new Set([
    'accept-encoding',
    'connection',
    'content-length',
    'host',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
  ]);
  const timeoutMs = 20_000;

  function setCorsHeaders(res: ServerResponse<IncomingMessage>): void {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
    res.setHeader('Cache-Control', 'no-store');
  }

  function sendProxyError(res: ServerResponse<IncomingMessage>, message: string): void {
    setCorsHeaders(res);
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ message }));
  }

  function forwardHeaders(headers: IncomingHttpHeaders): Record<string, string> {
    const forwarded: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
      if (!value || stripHeaders.has(name.toLowerCase())) continue;
      forwarded[name] = Array.isArray(value) ? value.join(', ') : value;
    }
    return forwarded;
  }

  async function readRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
    const chunks: Buffer[] = [];
    for await (const chunk of req as AsyncIterable<Buffer | string>) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);
    return body.length > 0 ? body : undefined;
  }

  function toUpstreamBody(body: Buffer | undefined): ArrayBuffer | undefined {
    if (!body) return undefined;
    const bytes = new Uint8Array(body.byteLength);
    bytes.set(body);
    return bytes.buffer;
  }

  return {
    name: 'openedu-web-api-proxy',
    configureServer(server) {
      server.middlewares.use(
        async (req: IncomingMessage, res: ServerResponse<IncomingMessage>, next) => {
          let requestUrl: URL;
          try {
            requestUrl = new URL(req.url ?? '/', 'http://localhost');
          } catch {
            return next();
          }
          const requestPath = requestUrl.pathname;
          if (requestPath !== '/api' && !requestPath.startsWith('/api/')) return next();

          setCorsHeaders(res);
          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.end();
            return;
          }

          let controller: AbortController | undefined;
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            const body = await readRequestBody(req);
            const requestBody = toUpstreamBody(body);
            const upstreamUrl = new URL(`${upstreamBase}${requestPath}${requestUrl.search}`);
            controller = new AbortController();
            const activeController = controller;
            timer = setTimeout(() => activeController.abort(), timeoutMs);

            const upstream = await fetch(upstreamUrl, {
              method: req.method ?? 'GET',
              headers: forwardHeaders(req.headers),
              ...(requestBody ? { body: requestBody } : {}),
              signal: activeController.signal,
            });
            const raw = Buffer.from(await upstream.arrayBuffer());
            const upstreamType = upstream.headers.get('content-type') ?? '';
            let payload: string;
            let responseType: string;
            if (upstreamType.toLowerCase().includes('json')) {
              try {
                const parsed: unknown = JSON.parse(raw.toString('utf8'));
                payload = JSON.stringify(parsed) ?? 'null';
                responseType = 'application/json; charset=utf-8';
              } catch {
                payload = raw.toString('utf8');
                responseType = 'text/plain; charset=utf-8';
              }
            } else {
              payload = raw.toString('utf8');
              responseType = upstreamType
                ? upstreamType.toLowerCase().includes('charset')
                  ? upstreamType
                  : `${upstreamType}; charset=utf-8`
                : 'text/plain; charset=utf-8';
            }

            res.statusCode = upstream.status;
            res.setHeader('Content-Type', responseType);
            res.end(payload);
          } catch (error) {
            const err = error instanceof Error ? error : new Error('unknown error');
            const timedOut = err.name === 'AbortError' || err.name === 'TimeoutError';
            sendProxyError(
              res,
              timedOut ? 'Web API upstream timed out' : `Web API proxy failed: ${err.message}`,
            );
          } finally {
            if (timer) clearTimeout(timer);
          }
        },
      );
    },
  };
}

/** Dev-only /data endpoint backed by the shared img-library/openEDU content repo. */
function contentData(): Plugin {
  return {
    name: 'openedu-content-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const requestPath = (req.url ?? '').split('?')[0];
        if (!requestPath.startsWith('/data/')) return next();

        let relativePath: string;
        try {
          relativePath = decodeURIComponent(requestPath.slice('/data/'.length));
        } catch {
          res.statusCode = 400;
          res.end('Invalid content path');
          return;
        }

        const target = resolve(contentRoot, relativePath);
        const check = relative(contentRoot, target);
        const ext = extname(target).toLowerCase();
        const contentTypes: Record<string, string> = {
          '.json': 'application/json; charset=utf-8',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.png': 'image/png',
          '.mp3': 'audio/mpeg',
          '.m4a': 'audio/mp4',
          '.aac': 'audio/aac',
          '.wav': 'audio/wav',
          '.lrc': 'text/plain; charset=utf-8',
        };
        if (check.startsWith('..') || isAbsolute(check) || !contentTypes[ext]) {
          res.statusCode = 404;
          res.end('Content not found');
          return;
        }

        try {
          const data = readFileSync(target);
          res.statusCode = 200;
          res.setHeader('Content-Type', contentTypes[ext]);
          res.setHeader('Cache-Control', 'no-store');
          res.end(data);
        } catch {
          res.statusCode = 404;
          res.end('Content not found');
        }
      });
    },
  };
}

/** Dev-only DataAdmin API backed by img-library/openEDU and jsDelivr. */
function dataAdminApi(): Plugin {
  return {
    name: 'openedu-data-admin-api',
    configureServer(server) {
      server.middlewares.use(
        async (req: IncomingMessage, res: ServerResponse<IncomingMessage>, next) => {
          let requestUrl: URL;
          try {
            requestUrl = new URL(req.url ?? '', 'http://localhost');
          } catch {
            sendDataAdminJson(res, { ok: false, error: 'invalidUrl' });
            return;
          }
          const requestPath = requestUrl.pathname;
          if (!requestPath.startsWith('/data-admin/')) return next();

          try {
            switch (requestPath) {
              case '/data-admin/module': {
                if (req.method !== 'POST') {
                  sendDataAdminJson(res, { ok: false, error: 'methodNotAllowed' });
                  return;
                }
                const body = await readJsonBody(req, MAX_MODULE_BODY);
                const namespace: unknown = body.namespace;
                const action = typeof body.action === 'string' ? body.action : '';
                const rawParams: unknown = body.params;
                const params: Record<string, unknown> =
                  rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)
                    ? (rawParams as Record<string, unknown>)
                    : {};
                if (!isAdminDataNamespace(namespace) || !action) {
                  sendDataAdminJson(res, { ok: false, error: 'invalidRequest' });
                  return;
                }
                const data = await handleModuleRequest(namespace, action, params, {
                  contentRoot,
                  desktopRoot: resolve(projectRoot, '../desktop'),
                  safeResolve,
                  decodeText,
                  encodeRel,
                  fetchWithTimeout,
                });
                sendDataAdminJson(res, { ok: true, data: data ?? null });
                return;
              }
              case '/data-admin/list': {
                sendDataAdminJson(res, {
                  ok: true,
                  data: listDataDir(requestUrl.searchParams.get('rel') ?? ''),
                });
                return;
              }
              case '/data-admin/text': {
                sendDataAdminJson(res, {
                  ok: true,
                  data: readLocalText(requestUrl.searchParams.get('rel') ?? ''),
                });
                return;
              }
              case '/data-admin/probe': {
                const url = requestUrl.searchParams.get('url') ?? '';
                if (!isJsDelivrUrl(url)) {
                  sendDataAdminJson(res, { ok: false, error: 'invalidUrl' });
                  return;
                }
                let last: ProbeResult = {
                  ok: false,
                  status: 0,
                  size: 0,
                  bytes: 0,
                  ms: 0,
                  message: 'unknownError',
                };
                for (let i = 0; i < 3; i += 1) {
                  const started = Date.now();
                  try {
                    sendDataAdminJson(res, { ok: true, data: await probeOnce(url) });
                    return;
                  } catch (err) {
                    const e = err instanceof Error ? err : new Error('unknownError');
                    const ms = Date.now() - started;
                    const timedOut = e.name === 'AbortError' || e.name === 'TimeoutError';
                    last = {
                      ok: false,
                      status: 0,
                      size: 0,
                      bytes: 0,
                      ms,
                      message: timedOut
                        ? `timeout (${(ms / 1000).toFixed(1)}s)`
                        : `${e.name}: ${e.message.slice(0, 100)}`,
                    };
                  }
                }
                sendDataAdminJson(res, { ok: true, data: last });
                return;
              }
              case '/data-admin/cdn-text': {
                const url = requestUrl.searchParams.get('url') ?? '';
                if (!isJsDelivrUrl(url)) {
                  sendDataAdminJson(res, { ok: false, error: 'invalidUrl' });
                  return;
                }
                const r = await fetchWithTimeout(url, { headers: REQUEST_HEADERS }, TEXT_TIMEOUT);
                if (!r.ok) {
                  sendDataAdminJson(res, { ok: false, status: r.status, error: `HTTP ${r.status}` });
                  return;
                }
                const buf = Buffer.from(await r.arrayBuffer());
                sendDataAdminJson(res, {
                  ok: true,
                  data: {
                    text: decodeText(buf.subarray(0, MAX_TEXT)),
                    size: buf.length,
                    truncated: buf.length > MAX_TEXT,
                  },
                });
                return;
              }
              case '/data-admin/purge': {
                const rel = requestUrl.searchParams.get('rel') ?? '';
                const cdnBase = requestUrl.searchParams.get('cdnBase') ?? '';
                const cdnUrl = `${cdnBase}/${CDN_PATH_PREFIX}/${encodeRel(rel)}`;
                const candidates = [
                  `${PURGE_BASE}/gh/${GITHUB_USER}/${REPO_NAME}@${BRANCH}/${CDN_PATH_PREFIX}/${encodeRel(rel)}`,
                  `${PURGE_BASE}/${cdnUrl}`,
                ];
                let status = 0;
                for (const candidate of candidates) {
                  try {
                    const r = await fetchWithTimeout(
                      candidate,
                      { headers: REQUEST_HEADERS },
                      PURGE_TIMEOUT,
                    );
                    status = r.status;
                    if (r.status === 200 || r.status === 204) {
                      sendDataAdminJson(res, {
                        ok: true,
                        data: { status: r.status, url: candidate },
                      });
                      return;
                    }
                  } catch {
                    /* try next candidate */
                  }
                }
                sendDataAdminJson(res, { ok: false, error: 'purgeFailed', status });
                return;
              }
              default:
                sendDataAdminJson(res, { ok: false, error: 'notFound' });
            }
          } catch (err) {
            sendDataAdminJson(res, {
              ok: false,
              error: err instanceof Error && err.message ? err.message : 'data-admin request failed',
            });
          }
        },
      );
    },
  };
}

export default defineConfig({
  server: {
    fs: {
      allow: ['..', '../img-library'],
    },
  },
  plugins: [
    profileApi(),
    webApiProxy(),
    contentData(),
    dataAdminApi(),
    pluginRegistry(),
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
      },
      preload: {
        input: 'electron/preload.ts',
      },
    }),
  ],
});
