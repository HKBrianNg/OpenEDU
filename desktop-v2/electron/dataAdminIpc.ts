// Electron 主进程本地实现 /data-admin/module。
// 生产桌面端是 file:// 页面，相对路径的 fetch('/data-admin/module') 无效，
// 所以由 preload 暴露的 ipcRenderer 转发到主进程，复用 dev 中间件的同一份实现。
// 开发环境也可用 OPENEDU_CONTENT_ROOT 覆盖内容目录。

import { ipcMain } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleModuleRequest,
  isAdminDataNamespace,
  type ModuleRequestContext,
} from '../dev/dataAdminModules';

const mainDir = path.dirname(fileURLToPath(import.meta.url));

function contentRoot(): string {
  const configured = process.env.OPENEDU_CONTENT_ROOT?.trim();
  // mainDir 是 desktop-v2/electron（源码）或 desktop-v2/dist-electron（打包产物）；
  // 内容仓库 img-library 与 OpenEDU 同级，所以都要往上三级。
  return configured ? path.resolve(configured) : path.resolve(mainDir, '../../../img-library/openEDU');
}

function buildContext(): ModuleRequestContext {
  const root = contentRoot();
  return {
    contentRoot: root,
    desktopRoot: path.resolve(mainDir, '../../desktop'),
    safeResolve: (rel: string) => {
      const full = path.resolve(root, rel || '.');
      const check = path.relative(root, full);
      return check.startsWith('..') || path.isAbsolute(check) ? null : full;
    },
    decodeText: (buf: Buffer) => {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch {
        try {
          return new TextDecoder('gbk').decode(buf);
        } catch {
          return buf.toString('utf8');
        }
      }
    },
    encodeRel: (rel: string) => rel.split('/').map(encodeURIComponent).join('/'),
    fetchWithTimeout: (url, init, timeoutMs) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
    },
  };
}

export function registerDataAdminIpc(): void {
  const ctx = buildContext();

  ipcMain.handle('data-admin:module', async (_event, payload: unknown) => {
    const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    const namespace = body.namespace;
    const action = typeof body.action === 'string' ? body.action : '';
    const rawParams = body.params;
    const params =
      rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)
        ? (rawParams as Record<string, unknown>)
        : {};
    if (!isAdminDataNamespace(namespace) || !action) throw new Error('invalidRequest');
    return handleModuleRequest(namespace, action, params, ctx);
  });
}
